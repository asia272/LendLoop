import { v } from "convex/values";

// Events that trigger an outbound notification workflow in n8n.
export const loanEventValidator = v.union(
  v.literal("request_created"),
  v.literal("request_approved"),
  v.literal("request_declined"),
  v.literal("loan_returned"),
);

export type LoanEvent =
  | "request_created"
  | "request_approved"
  | "request_declined"
  | "loan_returned";
