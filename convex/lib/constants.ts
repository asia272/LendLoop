// Shared constants. Imported by Convex functions AND by the Next.js app,
// so there is one source of truth for allowed values and limits.

export const CATEGORIES = [
  "power tools",
  "hand tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const ROLES = ["admin", "user"] as const;
export type Role = (typeof ROLES)[number];

export const LOAN_STATUSES = [
  "requested",
  "approved",
  "declined",
  "returned",
  "cancelled",
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const LIMITS = {
  nameMax: 80,
  descriptionMax: 500,
  maxLoanDays: 30,
  maxActiveRequestsPerUser: 20,
} as const;

// Automation (Convex <-> n8n)
export const SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000; // reject older/newer signatures
export const WEBHOOK_MAX_ATTEMPTS = 5;
export const WEBHOOK_BASE_BACKOFF_MS = 5_000; // 5s, 10s, 20s, 40s ...
