import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  signMessage,
} from "./lib/hmac";
import { loanEventValidator } from "./lib/events";
import {
  WEBHOOK_BASE_BACKOFF_MS,
  WEBHOOK_MAX_ATTEMPTS,
} from "./lib/constants";

/**
 * Idempotent write of an automation event.
 *  - Same idempotencyKey + already "sent"  -> no-op, reported as duplicate.
 *  - Same idempotencyKey + previously "failed" -> updated in place (a retry succeeded).
 * Retries from n8n or from our own scheduler therefore never create duplicate rows.
 */
export const recordEvent = internalMutation({
  args: {
    loanId: v.id("loans"),
    kind: v.union(v.literal("request_notification"), v.literal("overdue_reminder")),
    idempotencyKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ duplicate: boolean }> => {
    // Reject events for loans that do not exist (e.g. a forged but correctly signed id).
    if (!(await ctx.db.get(args.loanId))) {
      throw new ConvexError("Loan not found.");
    }

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();

    if (existing) {
      if (existing.status === "sent") {
        return { duplicate: true };
      }
      await ctx.db.patch(existing._id, {
        status: args.status,
        detail: args.detail,
        updatedAt: Date.now(),
      });
      return { duplicate: false };
    }

    await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      kind: args.kind,
      idempotencyKey: args.idempotencyKey,
      status: args.status,
      detail: args.detail,
      updatedAt: Date.now(),
    });
    return { duplicate: false };
  },
});

/**
 * Outbound: Convex -> n8n webhook.
 *  - Payload is signed with HMAC-SHA256 (shared secret from an env variable).
 *  - Failures are retried with exponential backoff (5s, 10s, 20s, 40s).
 *  - Every outcome is stored, so a failure is visible and never silent.
 */
export const sendLoanEvent = internalAction({
  args: {
    loanId: v.id("loans"),
    event: loanEventValidator,
    attempt: v.number(),
  },
  // Explicit return type: breaks the type cycle between loans.ts and automation.ts.
  handler: async (ctx, args): Promise<void> => {
    const payload = await ctx.runQuery(internal.loans.getNotificationPayload, {
      loanId: args.loanId,
      event: args.event,
    });
    if (!payload) return; // loan or user was deleted meanwhile; nothing to notify.

    const record = (status: "sent" | "failed", detail?: string) =>
      ctx.runMutation(internal.automation.recordEvent, {
        loanId: args.loanId,
        kind: "request_notification",
        idempotencyKey: payload.eventId,
        status,
        detail,
      });

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!url || !secret) {
      console.error("[automation] N8N_WEBHOOK_URL / N8N_WEBHOOK_SECRET are not set.");
      await record("failed", "Webhook is not configured (missing env variables).");
      return;
    }

    let failure: string | null = null;
    try {
      const body = JSON.stringify(payload);
      const timestamp = Date.now();
      const signature = await signMessage(secret, timestamp, body);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [TIMESTAMP_HEADER]: String(timestamp),
            [SIGNATURE_HEADER]: signature,
            "x-lendloop-event-id": payload.eventId,
          },
          body,
          signal: controller.signal,
        });
        if (!response.ok) failure = `n8n answered HTTP ${response.status}`;
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : "Unknown network error";
    }

    if (failure === null) {
      await record("sent");
      return;
    }

    console.error(
      `[automation] ${args.event} for loan ${args.loanId} failed (attempt ${args.attempt}): ${failure}`,
    );

    if (args.attempt < WEBHOOK_MAX_ATTEMPTS) {
      await record("failed", `Attempt ${args.attempt} failed: ${failure}. Retrying.`);
      const delay = WEBHOOK_BASE_BACKOFF_MS * 2 ** (args.attempt - 1);
      await ctx.scheduler.runAfter(delay, internal.automation.sendLoanEvent, {
        loanId: args.loanId,
        event: args.event,
        attempt: args.attempt + 1,
      });
    } else {
      await record(
        "failed",
        `Gave up after ${WEBHOOK_MAX_ATTEMPTS} attempts. Last error: ${failure}`,
      );
    }
  },
});
