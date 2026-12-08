import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getUserOrNull, requireAdmin } from "./lib/auth";

/**
 * Called by the client right after sign-in. Creates the user row on first login
 * and keeps name/email in sync afterwards.
 * It never accepts a role from the client: new users are always "user".
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("You must be signed in.");

    const name =
      identity.name?.trim() ||
      identity.nickname?.trim() ||
      identity.email?.split("@")[0] ||
      "Neighbor";
    const email = identity.email ?? undefined;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (existing) {
      if (existing.name !== name || existing.email !== email) {
        await ctx.db.patch(existing._id, { name, email });
      }
      return existing._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      name,
      email,
      role: "user",
      trustedLender: false,
    });
  },
});

/** The current user's own profile. Email is intentionally not returned. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUserOrNull(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});

/** Admin only: list people so a lender can be marked as "Trusted Lender". */
export const adminList = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(200);
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) throw new ConvexError("User not found.");
    await ctx.db.patch(args.userId, { trustedLender: args.trusted });
  },
});

/**
 * Internal: cannot be called from the browser. Promote someone to admin from the CLI:
 *   npx convex run users:setRole '{"clerkId":"user_xxx","role":"admin"}'
 */
export const setRole = internalMutation({
  args: {
    clerkId: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", args.clerkId))
      .unique();
    if (!user) throw new ConvexError("No user with that Clerk id. Sign in once first.");
    await ctx.db.patch(user._id, { role: args.role });
  },
});
