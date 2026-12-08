import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { validateToolInput } from "./lib/validation";

const categoryValidator = v.union(
  v.literal("power tools"),
  v.literal("hand tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("cleaning"),
  v.literal("other"),
);

const conditionValidator = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

/** A tool is "on loan" while an approved loan has not been marked returned. */
async function isOnLoan(ctx: QueryCtx, toolId: Id<"tools">): Promise<boolean> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .take(100);
  return loans.some((loan) => loan.status === "approved");
}

/**
 * PUBLIC (no sign-in): available tools, name and category ONLY.
 * No owner details, no ids of people, no descriptions.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").take(100);
    const result: { _id: Id<"tools">; name: string; category: string }[] = [];
    for (const tool of tools) {
      if (!(await isOnLoan(ctx, tool._id))) {
        result.push({ _id: tool._id, name: tool.name, category: tool.category });
      }
    }
    return result;
  },
});

/** Signed-in users: all tools with availability, optionally filtered by category. */
export const list = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const category = args.category;
    const tools: Doc<"tools">[] = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", category))
          .order("desc")
          .take(100)
      : await ctx.db.query("tools").order("desc").take(100);

    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          available: !(await isOnLoan(ctx, tool._id)),
          ownerName: owner?.name ?? "Unknown",
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: tool.ownerId === me._id,
        };
      }),
    );
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(100);
    return await Promise.all(
      tools.map(async (tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        available: !(await isOnLoan(ctx, tool._id)),
      })),
    );
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const input = validateToolInput(args);
    return await ctx.db.insert("tools", { ownerId: me._id, ...input });
  },
});

/** Owners can edit ONLY their own listings (admins can delete, not edit). */
export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new ConvexError("Tool not found.");
    if (tool.ownerId !== me._id) {
      throw new ConvexError("You can only edit your own listings.");
    }
    const { toolId, ...rest } = args;
    await ctx.db.patch(toolId, validateToolInput(rest));
  },
});

/**
 * Owners can delete their own listings. Admins can remove any listing.
 * A tool that is currently on loan can only be removed by an admin; its open
 * requests are cancelled so nobody is left waiting on a listing that is gone.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new ConvexError("Tool not found.");

    const isOwner = tool.ownerId === me._id;
    const isAdmin = me.role === "admin";
    if (!isOwner && !isAdmin) {
      throw new ConvexError("You can only delete your own listings.");
    }

    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
      .take(200);

    if (!isAdmin && loans.some((l) => l.status === "approved")) {
      throw new ConvexError("This tool is on loan. Mark it as returned first.");
    }

    for (const loan of loans) {
      if (loan.status === "requested" || loan.status === "approved") {
        await ctx.db.patch(loan._id, { status: "cancelled" });
      }
    }
    await ctx.db.delete(tool._id);
  },
});
