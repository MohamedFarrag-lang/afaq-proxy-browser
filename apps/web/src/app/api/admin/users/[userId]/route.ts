import { NextResponse } from "next/server";
import { eq, getDb, sessions, userQuotas, users } from "@afaq/db";
import { AdminUserPatchActionSchema } from "@afaq/shared";
import { recordAdminAudit } from "@/lib/admin/audit";
import {
  revokeUserOnGateway,
  syncPoliciesToGateway,
} from "@/lib/admin/gateway-client";
import { requireAdminSession } from "@/lib/auth";

interface RouteContext {
  readonly params: Promise<{ userId: string }>;
}

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      { status: adminCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { userId } = await context.params;
  if (!userId || userId.length > 128) {
    return NextResponse.json(
      { error: "invalid_user_id" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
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

  const parsed = AdminUserPatchActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_action_payload", details: parsed.error.flatten() },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const db = getDb();
  const [targetUser] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      banned: users.banned,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!targetUser) {
    return NextResponse.json(
      { error: "user_not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const adminId = adminCheck.session.user.id;
  const action = parsed.data;
  const now = new Date();

  if (action.action === "set_role") {
    if (userId === adminId && action.role !== "admin") {
      return NextResponse.json(
        { error: "cannot_demote_self" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    await db
      .update(users)
      .set({ role: action.role, updatedAt: now })
      .where(eq(users.id, userId));

    const auditId = await recordAdminAudit({
      adminId,
      action: "user.role_updated",
      targetUserId: userId,
      metadata: {
        previousRole: targetUser.role,
        newRole: action.role,
      },
    });

    return NextResponse.json(
      { status: "ok", userId, role: action.role, auditId },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (action.action === "ban") {
    if (userId === adminId) {
      return NextResponse.json(
        { error: "cannot_ban_self" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const reason = action.reason?.trim() || "admin_banned";

    await db
      .update(users)
      .set({
        banned: true,
        banReason: reason,
        updatedAt: now,
      })
      .where(eq(users.id, userId));

    const deletedSessions = await db
      .delete(sessions)
      .where(eq(sessions.userId, userId))
      .returning({ id: sessions.id });

    const gatewaySync = await revokeUserOnGateway(userId, "ban", reason);

    const auditId = await recordAdminAudit({
      adminId,
      action: "user.banned",
      targetUserId: userId,
      metadata: {
        reason,
        revokedDbSessions: deletedSessions.length,
        gatewaySynced: gatewaySync.synced,
        terminatedWispSessions: gatewaySync.terminatedSessions ?? 0,
      },
    });

    return NextResponse.json(
      {
        status: "ok",
        userId,
        banned: true,
        revokedDbSessions: deletedSessions.length,
        gatewaySync,
        auditId,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (action.action === "unban") {
    await db
      .update(users)
      .set({
        banned: false,
        banReason: null,
        banExpires: null,
        updatedAt: now,
      })
      .where(eq(users.id, userId));

    const gatewaySync = await syncPoliciesToGateway({ unrevokeUserId: userId });

    const auditId = await recordAdminAudit({
      adminId,
      action: "user.unbanned",
      targetUserId: userId,
      metadata: {
        gatewaySynced: gatewaySync.synced,
      },
    });

    return NextResponse.json(
      {
        status: "ok",
        userId,
        banned: false,
        gatewaySync,
        auditId,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (action.action === "revoke_sessions") {
    const reason = action.reason?.trim() || "admin_session_revoked";
    const deletedSessions = await db
      .delete(sessions)
      .where(eq(sessions.userId, userId))
      .returning({ id: sessions.id });

    const gatewaySync = await revokeUserOnGateway(
      userId,
      "sessions_only",
      reason,
    );

    const auditId = await recordAdminAudit({
      adminId,
      action: "user.sessions_revoked",
      targetUserId: userId,
      metadata: {
        reason,
        revokedDbSessions: deletedSessions.length,
        gatewaySynced: gatewaySync.synced,
        terminatedWispSessions: gatewaySync.terminatedSessions ?? 0,
      },
    });

    return NextResponse.json(
      {
        status: "ok",
        userId,
        revokedDbSessions: deletedSessions.length,
        gatewaySync,
        auditId,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (action.action === "update_quota") {
    await db
      .insert(userQuotas)
      .values({
        userId,
        ...action.quota,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userQuotas.userId,
        set: {
          ...action.quota,
          updatedAt: now,
        },
      });

    const auditId = await recordAdminAudit({
      adminId,
      action: "user.quota_updated",
      targetUserId: userId,
      metadata: {
        quota: action.quota,
      },
    });

    return NextResponse.json(
      { status: "ok", userId, quota: action.quota, auditId },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  // reset_quota
  await db.delete(userQuotas).where(eq(userQuotas.userId, userId));

  const auditId = await recordAdminAudit({
    adminId,
    action: "user.quota_reset",
    targetUserId: userId,
    metadata: {},
  });

  return NextResponse.json(
    { status: "ok", userId, resetToGlobalDefaults: true, auditId },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
