export interface RateLimiterOptions {
  readonly maxRequests: number;
  readonly windowMs: number;
  readonly maxTrackedKeys?: number;
  readonly now?: () => number;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly resetAtMs: number;
  readonly retryAfterSeconds: number;
}

/**
 * Memory-bounded sliding-window rate limiter safe for per-IP and per-user
 * enforcement across auth, ticket issuance, file transfer, and assistant APIs.
 */
export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxTrackedKeys: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options: RateLimiterOptions) {
    if (!Number.isInteger(options.maxRequests) || options.maxRequests < 1) {
      throw new Error("maxRequests must be a positive integer");
    }
    if (!Number.isInteger(options.windowMs) || options.windowMs < 100) {
      throw new Error("windowMs must be at least 100ms");
    }

    this.maxRequests = options.maxRequests;
    this.windowMs = options.windowMs;
    this.maxTrackedKeys = options.maxTrackedKeys ?? 10_000;
    this.now = options.now ?? (() => Date.now());
  }

  consume(key: string): RateLimitDecision {
    const currentMs = this.now();
    const windowStart = currentMs - this.windowMs;

    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((timestamp) => timestamp > windowStart);

    if (active.length >= this.maxRequests) {
      const oldest = active[0] ?? currentMs;
      const resetAtMs = oldest + this.windowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetAtMs - currentMs) / 1000),
      );
      this.buckets.set(key, active);
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        resetAtMs,
        retryAfterSeconds,
      };
    }

    if (!this.buckets.has(key) && this.buckets.size >= this.maxTrackedKeys) {
      this.evictStaleOrOldest(windowStart);
    }

    active.push(currentMs);
    this.buckets.set(key, active);

    const oldest = active[0] ?? currentMs;
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - active.length),
      resetAtMs: oldest + this.windowMs,
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key === undefined) {
      this.buckets.clear();
      return;
    }
    this.buckets.delete(key);
  }

  private evictStaleOrOldest(windowStart: number): void {
    for (const [bucketKey, timestamps] of this.buckets) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || latest <= windowStart) {
        this.buckets.delete(bucketKey);
      }
      if (this.buckets.size < this.maxTrackedKeys) {
        return;
      }
    }

    const firstKey = this.buckets.keys().next().value;
    if (firstKey !== undefined) {
      this.buckets.delete(firstKey);
    }
  }
}

export function buildRateLimitHeaders(
  decision: RateLimitDecision,
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(decision.limit),
    "X-RateLimit-Remaining": String(decision.remaining),
    "X-RateLimit-Reset": String(Math.ceil(decision.resetAtMs / 1000)),
  };
  if (!decision.allowed) {
    headers["Retry-After"] = String(decision.retryAfterSeconds);
  }
  return headers;
}
