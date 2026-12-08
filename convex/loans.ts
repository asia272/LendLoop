import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { loanEventValidator, type LoanEvent } from "./lib/events";
import {
  daysBetween,
  rangesOverlap,
  todayUtc,
  validateLoanDates,
} from "./lib/validation";

/** Hand the notification to the outbound-webhook action. Runs after the mutation commits. */
async function scheduleNotification(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  event: LoanEvent,
) {
  await ctx.scheduler.runAfter(0, internal.automation.sendLoanEvent, {
    loanId,
    event,
    attempt: 1,
  });
}

/** Shape returned to the UI. Contains names only: no emails, no internal ids of other people. */
async function toLoanView(ctx: QueryCtx, loan: Doc<"loans">, today: string) {
  const [tool, owner, borrower, events] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.ownerId),
    ctx.db.get(loan.borrowerId),
    ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .take(50),
  ]);

  // Bonus: show recent automation activity ("Reminder sent 2 days ago").
  const sentReminders = events.filter(
    (e) => e.kind === "overdue_reminder" && e.status === "sent",
  );
  const lastReminderAt = sentReminders.length
    ? Math.max(...sentReminders.map((e) => e.updatedAt))
    : undefined;

  const overdue = loan.status === "approved" && loan.endDate < today;
  return {
    _id: loan._id,
    toolName: tool?.name ?? "(removed listing)",
    ownerName: owner?.name ?? "Unknown",
    borrowerName: borrower?.name ?? "Unknown",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    returnedAt: loan.returnedAt,
    overdue,
    daysOverdue: overdue ? daysBetween(loan.endDate, today) : 0,
    lastReminderAt,
  };
}

/** Is there an approved loan for this tool that overlaps the range? */
async function hasApprovedOverlap(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  ignoreLoanId?: Id<"loans">,
): Promise<boolean> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .take(200);
  return loans.some(
    (l) =>
      l._id !== ignoreLoanId &&
      l.status === "approved" &&
      rangesOverlap(l.startDate, l.endDate, startDate, endDate),
  );
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/** A signed-in user asks to borrow someone else's tool for a date range. */
export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const today = todayUtc();
    validateLoanDates(args.startDate, args.endDate, today);

    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new ConvexError("Tool not found.");
    if (tool.ownerId === me._id) {
      throw new ConvexError("You cannot borrow your own tool.");
    }

    if (await hasApprovedOverlap(ctx, tool._id, args.startDate, args.endDate)) {
      throw new ConvexError("This tool is not available for those dates.");
    }

    // Abuse protection: cap open requests per user and block duplicate requests.
    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(200);
    const open = mine.filter((l) => l.status === "requested");
    if (open.length >= LIMITS.maxActiveRequestsPerUser) {
      throw new ConvexError("You have too many open requests. Wait for answers first.");
    }
    if (
      open.some(
        (l) =>
          l.toolId === tool._id &&
          rangesOverlap(l.startDate, l.endDate, args.startDate, args.endDate),
      )
    ) {
      throw new ConvexError("You already requested this tool for overlapping dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "requested",
    });
    await scheduleNotification(ctx, loanId, "request_created");
    return loanId;
  },
});

/** The tool's owner (and nobody else) approves or declines a request. */
export const respond = mutation({
  args: {
    loanId: v.id("loans"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new ConvexError("Request not found.");
    if (loan.ownerId !== me._id) {
      throw new ConvexError("Only the tool owner can answer this request.");
    }
    if (loan.status !== "requested") {
      throw new ConvexError("This request was already answered.");
    }

    if (args.decision === "approved") {
      const clash = await hasApprovedOverlap(
        ctx,
        loan.toolId,
        loan.startDate,
        loan.endDate,
        loan._id,
      );
      if (clash) {
        throw new ConvexError("You already approved another loan for those dates.");
      }
    }

    await ctx.db.patch(loan._id, { status: args.decision });
    await scheduleNotification(
      ctx,
      loan._id,
      args.decision === "approved" ? "request_approved" : "request_declined",
    );
  },
});

/** The lender marks an approved loan as returned. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new ConvexError("Loan not found.");
    if (loan.ownerId !== me._id) {
      throw new ConvexError("Only the lender can mark a loan as returned.");
    }
    if (loan.status !== "approved") {
      throw new ConvexError("Only approved loans can be marked as returned.");
    }
    await ctx.db.patch(loan._id, { status: "returned", returnedAt: Date.now() });
    await scheduleNotification(ctx, loan._id, "loan_returned");
  },
});

// ---------------------------------------------------------------------------
// Queries (all require sign-in; scope is enforced here, not in the UI)
// ---------------------------------------------------------------------------

/** Loans where I am the borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const today = todayUtc();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => toLoanView(ctx, l, today)));
  },
});

/** Requests and loans for tools I own. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const today = todayUtc();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => toLoanView(ctx, l, today)));
  },
});

/** Admin only: every loan in the system. */
export const listAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const today = todayUtc();
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(loans.map((l) => toLoanView(ctx, l, today)));
  },
});

// ---------------------------------------------------------------------------
// Internal queries (not callable from the browser). Used by the automation layer.
// Data minimisation: they return only the fields n8n needs to do its job.
// ---------------------------------------------------------------------------

export const getNotificationPayload = internalQuery({
  args: { loanId: v.id("loans"), event: loanEventValidator },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) return null;
    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.ownerId),
      ctx.db.get(loan.borrowerId),
    ]);
    if (!tool || !owner || !borrower) return null;

    // New requests notify the owner. Every other event notifies the borrower.
    const recipientIsOwner = args.event === "request_created";
    const recipient = recipientIsOwner ? owner : borrower;
    const otherParty = recipientIsOwner ? borrower : owner;

    return {
      // Stable id: the receiver can use it to ignore duplicates from retries.
      eventId: `${args.event}:${loan._id}`,
      event: args.event,
      loanId: loan._id as string,
      recipientName: recipient.name,
      recipientEmail: recipient.email ?? "",
      otherPartyName: otherParty.name,
      toolName: tool.name,
      status: loan.status as string,
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

/** Overdue = approved, not returned, end date before today (UTC). */
export const listOverdueForAutomation = internalQuery({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc();
    const overdue = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "approved").lt("endDate", today),
      )
      .take(200);

    const result: {
      loanId: string;
      idempotencyKey: string;
      borrowerName: string;
      borrowerEmail: string;
      toolName: string;
      endDate: string;
      daysOverdue: number;
    }[] = [];

    for (const loan of overdue) {
      // One reminder per loan per day. The key is computed here, on the server,
      // so every retry of the same run uses the same key.
      const idempotencyKey = `overdue_reminder:${loan._id}:${today}`;
      const already = await ctx.db
        .query("automationEvents")
        .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", idempotencyKey))
        .first();
      if (already?.status === "sent") continue;

      const [tool, borrower] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
      ]);
      if (!tool || !borrower) continue;

      result.push({
        loanId: loan._id as string,
        idempotencyKey,
        borrowerName: borrower.name,
        borrowerEmail: borrower.email ?? "",
        toolName: tool.name,
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
      });
    }
    return result;
  },
});
