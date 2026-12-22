import { NextResponse } from "next/server";
import { PolicyCheckRequestSchema } from "@afaq/shared";
import { requireAuthenticatedSession } from "@/lib/auth";
import {
  evaluateProxyDestinationPolicy,
  evaluateQureoDailyLimit,
  evaluateTransferSizeLimit,
} from "@/lib/policy-enforcement";

/**
 * Authenticated runtime policy enforcement guard shared by File Transfer,
 * QUREO Assistant, and Proxy Policy checks so admin policy changes take effect
 * immediately with zero stale caches.
 */
export async function POST(request: Request): Promise<Response> {
  const sessionCheck = await requireAuthenticatedSession(request.headers);
  if (!sessionCheck.ok) {
    return NextResponse.json(
      { error: sessionCheck.error },
      { status: sessionCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json_body" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = PolicyCheckRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_policy_check_payload" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const userId = sessionCheck.session.user.id;
  const payload = parsed.data;

  if (payload.kind === "file_transfer") {
    const decision = await evaluateTransferSizeLimit(
      userId,
      payload.fileSizeBytes,
    );
    return NextResponse.json(decision, {
      status: decision.allowed ? 200 : decision.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (payload.kind === "qureo_request") {
    const decision = await evaluateQureoDailyLimit(userId, {
      consume: payload.consume ?? false,
    });
    return NextResponse.json(decision, {
      status: decision.allowed ? 200 : decision.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const decision = await evaluateProxyDestinationPolicy(payload.hostname);
  return NextResponse.json(decision, {
    status: decision.allowed ? 200 : decision.status,
    headers: { "Cache-Control": "no-store" },
  });
}
