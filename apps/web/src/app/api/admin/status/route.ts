import { NextResponse } from "next/server";
import {
  count,
  getDatabaseHandle,
  getSafeDatabaseTarget,
  systemPolicies,
  users,
} from "@afaq/db";
import { requireAdminSession } from "@/lib/auth";

export async function GET(request: Request): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      {
        status: adminCheck.status,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const handle = getDatabaseHandle();
  const [[usersAgg], [policiesAgg]] = await Promise.all([
    handle.db.select({ total: count() }).from(users),
    handle.db.select({ total: count() }).from(systemPolicies),
  ]);

  return NextResponse.json(
    {
      status: "ok",
      actor: {
        id: adminCheck.session.user.id,
        role: adminCheck.session.user.role,
      },
      database: {
        provider: handle.provider,
        target: getSafeDatabaseTarget(handle.config),
      },
      summary: {
        usersCount: usersAgg?.total ?? 0,
        policiesCount: policiesAgg?.total ?? 0,
      },
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
