import { describe, expect, it } from "vitest";
import {
  cleanText,
  daysBetween,
  isValidDateString,
  rangesOverlap,
  validateLoanDates,
  validateToolInput,
} from "./validation";

describe("dates", () => {
  it("validates calendar dates", () => {
    expect(isValidDateString("2026-12-06")).toBe(true);
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("06-12-2026")).toBe(false);
  });

  it("counts days between dates", () => {
    expect(daysBetween("2026-12-01", "2026-12-06")).toBe(5);
  });

  it("detects overlapping inclusive ranges", () => {
    expect(rangesOverlap("2026-12-01", "2026-12-05", "2026-12-05", "2026-12-08")).toBe(true);
    expect(rangesOverlap("2026-12-01", "2026-12-04", "2026-12-05", "2026-12-08")).toBe(false);
  });

  it("rejects bad loan ranges", () => {
    const today = "2026-12-06";
    expect(() => validateLoanDates("2026-12-05", "2026-12-07", today)).toThrow(); // past
    expect(() => validateLoanDates("2026-12-08", "2026-12-07", today)).toThrow(); // end < start
    expect(() => validateLoanDates("2026-12-07", "2027-02-01", today)).toThrow(); // too long
    expect(() => validateLoanDates("2026-12-07", "2026-12-10", today)).not.toThrow();
  });
});

describe("tool input", () => {
  it("cleans text and enforces limits", () => {
    expect(cleanText("  Cordless   drill \n", "Name", 80)).toBe("Cordless drill");
    expect(() => cleanText("   ", "Name", 80)).toThrow();
    expect(() => cleanText("x".repeat(81), "Name", 80)).toThrow();
  });

  it("rejects unknown categories", () => {
    expect(() =>
      validateToolInput({ name: "Drill", category: "weapons", condition: "good", description: "" }),
    ).toThrow();
    expect(
      validateToolInput({ name: "Drill", category: "power tools", condition: "good", description: "" }).name,
    ).toBe("Drill");
  });
});
