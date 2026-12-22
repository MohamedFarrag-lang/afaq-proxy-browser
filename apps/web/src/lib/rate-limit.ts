import {
  SlidingWindowRateLimiter,
  buildRateLimitHeaders,
  type RateLimitDecision,
} from "@afaq/shared";

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

let authLimiterInstance: SlidingWindowRateLimiter | null = null;
let ticketLimiterInstance: SlidingWindowRateLimiter | null = null;

export function getAuthRateLimiter(): SlidingWindowRateLimiter {
  if (!authLimiterInstance) {
    authLimiterInstance = new SlidingWindowRateLimiter({
      maxRequests: parsePositiveInt(process.env.AUTH_RATE_LIMIT_MAX, 5),
      windowMs: parsePositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 60_000),
    });
  }
  return authLimiterInstance;
}

export function getTicketRateLimiter(): SlidingWindowRateLimiter {
  if (!ticketLimiterInstance) {
    ticketLimiterInstance = new SlidingWindowRateLimiter({
      maxRequests: parsePositiveInt(process.env.TICKET_RATE_LIMIT_MAX, 20),
      windowMs: parsePositiveInt(
        process.env.TICKET_RATE_LIMIT_WINDOW_MS,
        60_000,
      ),
    });
  }
  return ticketLimiterInstance;
}

export function resetRateLimitersForTesting(): void {
  authLimiterInstance = null;
  ticketLimiterInstance = null;
}

export function extractClientIdentifier(headers: Headers): string {
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const firstHop = forwarded.split(",")[0]?.trim();
    if (firstHop) return firstHop;
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "local";
}

export function createRateLimitExceededResponse(
  decision: RateLimitDecision,
): Response {
  return new Response(
    JSON.stringify({
      error: "rate_limit_exceeded",
      message: "Too many requests. Please wait before trying again.",
      retryAfterSeconds: decision.retryAfterSeconds,
    }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...buildRateLimitHeaders(decision),
      },
    },
  );
}
