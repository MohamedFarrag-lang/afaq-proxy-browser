import { NextResponse } from "next/server";
import {
  and,
  desc,
  eq,
  errorEvents,
  getDb,
  ilike,
  lt,
  or,
} from "@afaq/db";
import { recordAdminAudit } from "@/lib/admin/audit";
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
  const source = url.searchParams.get("source")?.trim() ?? "all";
  const search = url.searchParams.get("search")?.trim() ?? "";
  const limitRaw = Number(url.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(limitRaw)
    ? Math.min(100, Math.max(1, Math.trunc(limitRaw)))
    : 50;

  const conditions = [];
  if (source !== "all" && source.length > 0 && source.length <= 32) {
    conditions.push(eq(errorEvents.source, source));
  }
  if (search.length > 0) {
    const pattern = `%${search}%`;
    conditions.push(
      or(
        ilike(errorEvents.errorCode, pattern),
        ilike(errorEvents.sanitizedMessage, pattern),
      ),
    );
  }

  const rows = await getDb()
    .select()
    .from(errorEvents)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(errorEvents.lastSeenAt))
    .limit(limit);

  const nowMs = Date.now();
  const events = rows.map((row) => ({
    id: row.id,
    source: row.source,
    errorCode: row.errorCode,
    sanitizedMessage: row.sanitizedMessage,
    occurrences: row.occurrences,
    lastSeenAt: row.lastSeenAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    expired: row.expiresAt.getTime() < nowMs,
  }));

  return NextResponse.json(
    {
      events,
      totalReturned: events.length,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: Request): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      { status: adminCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim();
  const mode = url.searchParams.get("mode")?.trim() ?? "expired";
  const db = getDb();

  let deletedCount = 0;
  let auditAction = "errors.purged_expired";

  if (id) {
    const deleted = await db
      .delete(errorEvents)
      .where(eq(errorEvents.id, id))
      .returning({ id: errorEvents.id });
    deletedCount = deleted.length;
    auditAction = "errors.deleted_one";
  } else if (mode === "all") {
    const deleted = await db
      .delete(errorEvents)
      .returning({ id: errorEvents.id });
    deletedCount = deleted.length;
    auditAction = "errors.purged_all";
  } else {
    const deleted = await db
      .delete(errorEvents)
      .where(lt(errorEvents.expiresAt, new Date()))
      .returning({ id: errorEvents.id });
    deletedCount = deleted.length;
    auditAction = "errors.purged_expired";
  }

  const auditId = await recordAdminAudit({
    adminId: adminCheck.session.user.id,
    action: auditAction,
    metadata: { deletedCount, targetId: id ?? null },
  });

  return NextResponse.json(
    { status: "ok", deletedCount, auditId },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
