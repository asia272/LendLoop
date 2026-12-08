import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

/**
 * Role-based access control lives HERE, on the server. Every public query and
 * mutation that touches private data calls one of these helpers first, so the
 * rules hold even if someone bypasses the UI and calls Convex directly.
 */

export async function getUserOrNull(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
}

/** Requires a signed-in user that already has a row in `users`. */
export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("You must be signed in.");
  const user = await getUserOrNull(ctx);
  if (!user) {
    throw new ConvexError("Your account is still being set up. Please try again.");
  }
  return user;
}

/** Requires the `admin` role. The role is read from the database, never from the client. */
export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError("Admin access required.");
  return user;
}
