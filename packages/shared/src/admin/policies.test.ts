import { describe, expect, it } from "vitest";
import {
  DEFAULT_GLOBAL_LIMITS,
  GlobalLimitsSchema,
  normalizeBlockedDomainList,
  sanitizeErrorMessage,
} from "./policies.js";

describe("admin policy validation & error sanitization", () => {
  it("normalizes, validates, and deduplicates blocked domains", () => {
    const normalized = normalizeBlockedDomainList([
      "https://Bad.Example.com/path?x=1",
      "*.sub.malware.org:443",
      "  bad.example.com  ",
      "not-a-domain",
      "127.0.0.1",
      "tracker.example.net/",
    ]);

    expect(normalized).toEqual([
      "bad.example.com",
      "sub.malware.org",
      "tracker.example.net",
    ]);
  });

  it("validates global limits boundaries cleanly", () => {
    expect(GlobalLimitsSchema.safeParse(DEFAULT_GLOBAL_LIMITS).success).toBe(
      true,
    );
    expect(
      GlobalLimitsSchema.safeParse({
        ...DEFAULT_GLOBAL_LIMITS,
        maxTransferMb: 0,
      }).success,
    ).toBe(false);
    expect(
      GlobalLimitsSchema.safeParse({
        ...DEFAULT_GLOBAL_LIMITS,
        dailyQureoRequests: 0,
      }).success,
    ).toBe(true);
  });

  it("strips URLs, tokens, emails, and query secrets from error messages", () => {
    const raw =
      "Proxy fetch failed for https://private.school.edu/grades?token=abc123 user student@example.com Authorization: Bearer supersecretvalue123456";
    const clean = sanitizeErrorMessage(raw);

    expect(clean).not.toContain("private.school.edu");
    expect(clean).not.toContain("abc123");
    expect(clean).not.toContain("student@example.com");
    expect(clean).not.toContain("supersecretvalue123456");
    expect(clean).toContain("[REDACTED_URL]");
    expect(clean).toContain("[REDACTED_EMAIL]");
    expect(clean).toContain("Bearer [REDACTED]");
  });
});
