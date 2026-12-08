import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import { SIGNATURE_TOLERANCE_MS } from "./lib/constants";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifySignature,
} from "./lib/hmac";

/**
 * Inbound: n8n -> Convex.
 * Every request must carry a valid HMAC signature (secret: CONVEX_INBOUND_SECRET).
 * The secret differs from the outbound one, so leaking one direction does not
 * expose the other.
 */
const http = httpRouter();

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function authorize(request: Request, signedBody: string): Promise<Response | null> {
  const result = await verifySignature({
    secret: process.env.CONVEX_INBOUND_SECRET,
    timestampHeader: request.headers.get(TIMESTAMP_HEADER),
    signatureHeader: request.headers.get(SIGNATURE_HEADER),
    body: signedBody,
    toleranceMs: SIGNATURE_TOLERANCE_MS,
  });
  if (result.ok) return null;

  console.warn(`[http] rejected request to ${new URL(request.url).pathname}: ${result.reason}`);
  if (result.reason === "no_secret") {
    return json({ error: "server_misconfigured" }, 500);
  }
  // Same generic answer for every other failure: do not help an attacker.
  return json({ error: "unauthorized" }, 401);
}

/**
 * GET /api/overdue-loans
 * Signed message: `GET ${pathname}`  (there is no body).
 */
http.route({
  path: "/api/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const pathname = new URL(request.url).pathname;
    const denied = await authorize(request, `GET ${pathname}`);
    if (denied) return denied;

    const loans = await ctx.runQuery(internal.loans.listOverdueForAutomation, {});
    return json({ loans });
  }),
});

/**
 * POST /api/reminder-status
 * n8n reports whether a reminder was sent. Safe to retry: the idempotency key
 * guarantees one stored record per loan per day.
 * Signed message: the exact raw request body.
 */
http.route({
  path: "/api/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text();
    if (raw.length > 4_000) return json({ error: "payload_too_large" }, 413);

    const denied = await authorize(request, raw);
    if (denied) return denied;

    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
    if (typeof data !== "object" || data === null) {
      return json({ error: "invalid_body" }, 400);
    }

    const { loanId, idempotencyKey, status, detail } = data as Record<string, unknown>;
    const keyPattern = /^overdue_reminder:[A-Za-z0-9_-]+:\d{4}-\d{2}-\d{2}$/;

    if (
      typeof loanId !== "string" ||
      typeof idempotencyKey !== "string" ||
      !keyPattern.test(idempotencyKey) ||
      !idempotencyKey.startsWith(`overdue_reminder:${loanId}:`) ||
      (status !== "sent" && status !== "failed") ||
      (detail !== undefined && (typeof detail !== "string" || detail.length > 300))
    ) {
      return json({ error: "invalid_body" }, 400);
    }

    try {
      const result = await ctx.runMutation(internal.automation.recordEvent, {
        loanId: loanId as Id<"loans">,
        kind: "overdue_reminder",
        idempotencyKey,
        status,
        detail: typeof detail === "string" ? detail : undefined,
      });
      return json({ ok: true, duplicate: result.duplicate });
    } catch (error) {
      // An id that does not belong to the loans table is rejected by Convex validation.
      console.warn("[http] reminder-status rejected:", error);
      return json({ error: "invalid_loan" }, 400);
    }
  }),
});

export default http;
