import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "@/lib/auth";
import {
  getEffectiveUserQuotas,
  getUserTodayUsage,
} from "@/lib/policy-enforcement";

export async function GET(request: Request): Promise<Response> {
  const sessionCheck = await requireAuthenticatedSession(request.headers);
  if (!sessionCheck.ok) {
    return NextResponse.json(
      { error: sessionCheck.error },
      { status: sessionCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const userId = sessionCheck.session.user.id;
  const [quotas, todayUsage] = await Promise.all([
    getEffectiveUserQuotas(userId),
    getUserTodayUsage(userId),
  ]);

  return NextResponse.json(
    {
      limits: quotas,
      todayUsage,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
