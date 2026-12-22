import { NextResponse } from "next/server";
import {
  WISP_TICKET_MAX_TTL_SECONDS,
  buildRateLimitHeaders,
  signWispTicket,
} from "@afaq/shared";
import { requireAuthenticatedSession } from "@/lib/auth";
import {
  getEffectiveUserQuotas,
  incrementDailyUsage,
} from "@/lib/policy-enforcement";
import {
  createRateLimitExceededResponse,
  extractClientIdentifier,
  getTicketRateLimiter,
} from "@/lib/rate-limit";

export async function POST(request: Request): Promise<Response> {
  const clientIp = extractClientIdentifier(request.headers);
  const preAuthDecision = getTicketRateLimiter().consume(`ticket-ip:${clientIp}`);
  if (!preAuthDecision.allowed) {
    return createRateLimitExceededResponse(preAuthDecision);
  }

  const sessionCheck = await requireAuthenticatedSession(request.headers);
  if (!sessionCheck.ok) {
    return NextResponse.json(
      { error: sessionCheck.error },
      {
        status: sessionCheck.status,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const userDecision = getTicketRateLimiter().consume(
    `ticket-user:${sessionCheck.session.user.id}`,
  );
  if (!userDecision.allowed) {
    return createRateLimitExceededResponse(userDecision);
  }

  const ticketSecret = process.env.WISP_TICKET_SECRET;
  if (!ticketSecret || ticketSecret.length < 32) {
    return NextResponse.json(
      { error: "wisp_ticket_signing_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const effectiveQuotas = await getEffectiveUserQuotas(
    sessionCheck.session.user.id,
  );

  const limits = {
    maxConcurrentWs: effectiveQuotas.maxConcurrentWs,
    maxConcurrentStreams: effectiveQuotas.maxConcurrentStreams,
    dailyProxyMb: effectiveQuotas.dailyProxyMb,
  };

  const issued = signWispTicket(
    {
      userId: sessionCheck.session.user.id,
      role: sessionCheck.session.user.role,
      limits,
      ttlSeconds: WISP_TICKET_MAX_TTL_SECONDS,
    },
    ticketSecret,
  );

  // Privacy-preserving counter only (zero URLs or target domains)
  await incrementDailyUsage(sessionCheck.session.user.id, {
    proxySessions: 1,
  });

  let gatewayWsUrl = (
    process.env.GATEWAY_PUBLIC_URL ??
    process.env.NEXT_PUBLIC_GATEWAY_URL ??
    "ws://127.0.0.1:4000"
  ).replace(/\/+$/, "");

  // Support single-origin reverse proxy hosting (e.g. https://<SERVER_IP>/ -> wss://<SERVER_IP>)
  if (gatewayWsUrl === "same-origin") {
    const reqUrl = new URL(request.url);
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    const forwardedHost = request.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim();
    const host = forwardedHost || request.headers.get("host") || reqUrl.host;
    const isHttps =
      forwardedProto === "https" ||
      (!forwardedProto && reqUrl.protocol === "https:");
    gatewayWsUrl = `${isHttps ? "wss" : "ws"}://${host}`;
  }

  return NextResponse.json(
    {
      ticket: issued.ticket,
      gatewayWsUrl,
      expiresAt: issued.expiresAt,
      ttlSeconds: WISP_TICKET_MAX_TTL_SECONDS,
      limits: issued.payload.limits,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        ...buildRateLimitHeaders(userDecision),
      },
    },
  );
}
