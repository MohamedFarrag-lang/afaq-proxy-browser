import { NextResponse } from "next/server";
import {
  count,
  eq,
  errorEvents,
  getDb,
  gte,
  sessions,
  users,
} from "@afaq/db";
import { fetchGatewayMetrics } from "@/lib/admin/gateway-client";
import { requireAdminSession } from "@/lib/auth";

export async function GET(request: Request): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      { status: adminCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const db = getDb();
  const now = new Date();

  const [
    gatewayResult,
    [totalUsersRow],
    [bannedUsersRow],
    [activeSessionsRow],
    [activeErrorsRow],
  ] = await Promise.all([
    fetchGatewayMetrics(),
    db.select({ total: count() }).from(users),
    db.select({ total: count() }).from(users).where(eq(users.banned, true)),
    db
      .select({ total: count() })
      .from(sessions)
      .where(gte(sessions.expiresAt, now)),
    db
      .select({ total: count() })
      .from(errorEvents)
      .where(gte(errorEvents.expiresAt, now)),
  ]);

  return NextResponse.json(
    {
      gateway: gatewayResult,
      platform: {
        totalUsers: totalUsersRow?.total ?? 0,
        bannedUsers: bannedUsersRow?.total ?? 0,
        activeSessions: activeSessionsRow?.total ?? 0,
        activeErrors: activeErrorsRow?.total ?? 0,
      },
      fetchedAt: now.toISOString(),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
