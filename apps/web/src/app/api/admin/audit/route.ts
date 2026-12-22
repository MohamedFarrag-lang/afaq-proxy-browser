import { NextResponse } from "next/server";
import { auditLogs, desc, eq, getDb, inArray, users } from "@afaq/db";
import { requireAdminSession } from "@/lib/auth";

export async function GET(request: Request): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      { status: adminCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const url = new URL(request.url);
  const actionFilter = url.searchParams.get("action")?.trim() ?? "";
  const limitRaw = Number(url.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(limitRaw)
    ? Math.min(100, Math.max(1, Math.trunc(limitRaw)))
    : 50;

  const db = getDb();
  const rows = await db
    .select()
    .from(auditLogs)
    .where(actionFilter ? eq(auditLogs.action, actionFilter) : undefined)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);

  const actorIds = Array.from(
    new Set(
      rows
        .flatMap((row) => [row.adminId, row.targetUserId])
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const userRows =
    actorIds.length > 0
      ? await db
          .select({ id: users.id, name: users.name, email: users.email })
          .from(users)
          .where(inArray(users.id, actorIds))
      : [];

  const userMap = new Map(userRows.map((u) => [u.id, u]));

  const logs = rows.map((row) => ({
    id: row.id,
    action: row.action,
    adminId: row.adminId,
    adminEmail: row.adminId ? (userMap.get(row.adminId)?.email ?? null) : null,
    targetUserId: row.targetUserId,
    targetUserEmail: row.targetUserId
      ? (userMap.get(row.targetUserId)?.email ?? null)
      : null,
    metadata: row.metadataJson,
    createdAt: row.createdAt.toISOString(),
  }));

  return NextResponse.json(
    {
      logs,
      totalReturned: logs.length,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
