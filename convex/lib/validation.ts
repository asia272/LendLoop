import { ConvexError } from "convex/values";
import { CATEGORIES, CONDITIONS, LIMITS } from "./constants";

/** Server-side validation. The UI also validates, but this is the source of truth. */

export function cleanText(
  value: string,
  field: string,
  max: number,
  { required = true }: { required?: boolean } = {},
): string {
  // Collapse whitespace and strip control characters.
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  if (required && cleaned.length === 0) {
    throw new ConvexError(`${field} is required.`);
  }
  if (cleaned.length > max) {
    throw new ConvexError(`${field} must be at most ${max} characters.`);
  }
  return cleaned;
}

export function validateToolInput(input: {
  name: string;
  category: string;
  condition: string;
  description: string;
}) {
  const name = cleanText(input.name, "Name", LIMITS.nameMax);
  const description = cleanText(
    input.description,
    "Description",
    LIMITS.descriptionMax,
    { required: false },
  );
  if (!(CATEGORIES as readonly string[]).includes(input.category)) {
    throw new ConvexError("Unknown category.");
  }
  if (!(CONDITIONS as readonly string[]).includes(input.condition)) {
    throw new ConvexError("Unknown condition.");
  }
  return {
    name,
    description,
    category: input.category as (typeof CATEGORIES)[number],
    condition: input.condition as (typeof CONDITIONS)[number],
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayUtc(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function isValidDateString(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function daysBetween(start: string, end: string): number {
  const ms =
    new Date(`${end}T00:00:00.000Z`).getTime() -
    new Date(`${start}T00:00:00.000Z`).getTime();
  return Math.round(ms / 86_400_000);
}

export function validateLoanDates(startDate: string, endDate: string, today: string) {
  if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
    throw new ConvexError("Dates must be valid and use the YYYY-MM-DD format.");
  }
  if (startDate < today) throw new ConvexError("Start date cannot be in the past.");
  if (endDate < startDate) throw new ConvexError("End date cannot be before the start date.");
  if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
    throw new ConvexError(`A loan can be at most ${LIMITS.maxLoanDays} days.`);
  }
}

/** True when the two inclusive date ranges overlap. ISO dates compare correctly as strings. */
export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}
