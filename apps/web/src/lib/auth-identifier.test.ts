import { describe, expect, it } from "vitest";
import {
  formatDisplayIdentifier,
  normalizeAuthIdentifier,
  normalizeAuthPassword,
  toAsciiDigits,
} from "./auth-identifier";

describe("5-digit numeric and email auth identifier normalization", () => {
  it("converts Arabic-Indic and Persian digits cleanly", () => {
    expect(toAsciiDigits("١٠٠٠١")).toBe("10001");
    expect(toAsciiDigits("۵۵۰۰۲")).toBe("55002");
  });

  it("accepts 5-digit numeric codes (ASCII or Arabic digits) and standard emails", () => {
    expect(normalizeAuthIdentifier("10001")).toBe("10001@afaq.local");
    expect(normalizeAuthIdentifier("  ٢٠٠٠٢  ")).toBe("20002@afaq.local");
    expect(normalizeAuthIdentifier("Student@Example.COM")).toBe(
      "student@example.com",
    );
    expect(normalizeAuthIdentifier("1234")).toBeNull();
    expect(normalizeAuthIdentifier("123456")).toBeNull();
    expect(normalizeAuthIdentifier("not-an-email")).toBeNull();
  });

  it("normalizes all-digit Arabic passwords while preserving mixed passwords", () => {
    expect(normalizeAuthPassword("٥٥٠٠١")).toBe("55001");
    expect(normalizeAuthPassword("55001")).toBe("55001");
    expect(normalizeAuthPassword("StrongPass!2026")).toBe("StrongPass!2026");
  });

  it("displays 5-digit @afaq.local accounts cleanly as 5 digits", () => {
    expect(formatDisplayIdentifier("10001@afaq.local")).toBe("10001");
    expect(formatDisplayIdentifier("student@example.com")).toBe(
      "student@example.com",
    );
  });
});
