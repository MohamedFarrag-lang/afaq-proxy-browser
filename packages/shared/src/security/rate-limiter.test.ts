import { describe, expect, it } from "vitest";
import {
  SlidingWindowRateLimiter,
  buildRateLimitHeaders,
} from "./rate-limiter.js";

describe("SlidingWindowRateLimiter", () => {
  it("enforces request limits and recovers once the sliding window advances", () => {
    let clock = 10_000;
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 3,
      windowMs: 60_000,
      now: () => clock,
    });

    expect(limiter.consume("ip:1.2.3.4")).toMatchObject({
      allowed: true,
      remaining: 2,
    });
    clock += 1_000;
    expect(limiter.consume("ip:1.2.3.4")).toMatchObject({
      allowed: true,
      remaining: 1,
    });
    clock += 1_000;
    expect(limiter.consume("ip:1.2.3.4")).toMatchObject({
      allowed: true,
      remaining: 0,
    });

    const blocked = limiter.consume("ip:1.2.3.4");
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    const headers = buildRateLimitHeaders(blocked);
    expect(headers["Retry-After"]).toBe(String(blocked.retryAfterSeconds));
    expect(headers["X-RateLimit-Remaining"]).toBe("0");

    // Advance past the first request's window
    clock = 70_001;
    expect(limiter.consume("ip:1.2.3.4").allowed).toBe(true);
  });
});
