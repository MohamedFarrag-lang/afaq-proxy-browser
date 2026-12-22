import { buildRateLimitHeaders } from "@afaq/shared";
import { getAuth, isAuthRuntimeConfigured } from "@/lib/auth";
import {
  createRateLimitExceededResponse,
  extractClientIdentifier,
  getAuthRateLimiter,
} from "@/lib/rate-limit";

const RATE_LIMITED_AUTH_PATHS = [
  "/api/auth/sign-in",
  "/api/auth/sign-up",
  "/api/auth/request-password-reset",
  "/api/auth/forget-password",
] as const;

function shouldRateLimitAuthPost(pathname: string): boolean {
  return RATE_LIMITED_AUTH_PATHS.some((prefix) => pathname.startsWith(prefix));
}

function createAuthUnavailableResponse(): Response {
  return new Response(
    JSON.stringify({
      error: "auth_service_unconfigured",
      message: "Authentication database or secret is not configured.",
    }),
    {
      status: 503,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function GET(request: Request): Promise<Response> {
  if (!isAuthRuntimeConfigured()) {
    return createAuthUnavailableResponse();
  }
  return getAuth().handler(request);
}

export async function POST(request: Request): Promise<Response> {
  if (!isAuthRuntimeConfigured()) {
    return createAuthUnavailableResponse();
  }

  const url = new URL(request.url);

  if (shouldRateLimitAuthPost(url.pathname)) {
    const clientIp = extractClientIdentifier(request.headers);
    const decision = getAuthRateLimiter().consume(
      `auth:${clientIp}:${url.pathname}`,
    );

    if (!decision.allowed) {
      return createRateLimitExceededResponse(decision);
    }

    const authResponse = await getAuth().handler(request);
    const headers = new Headers(authResponse.headers);
    for (const [key, value] of Object.entries(buildRateLimitHeaders(decision))) {
      headers.set(key, value);
    }
    headers.set("Cache-Control", "no-store");

    return new Response(authResponse.body, {
      status: authResponse.status,
      statusText: authResponse.statusText,
      headers,
    });
  }

  return getAuth().handler(request);
}
