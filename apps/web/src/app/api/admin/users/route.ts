import { NextResponse } from "next/server";
import {
  and,
  desc,
  eq,
  getDb,
  gte,
  ilike,
  inArray,
  or,
  sessions,
  usageDailyAggregates,
  userQuotas,
  users,
} from "@afaq/db";
import { requireAdminSession } from "@/lib/auth";
import { getUtcDayString, loadGlobalPolicies } from "@/lib/policy-enforcement";

export async function GET(request: Request): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      { status: adminCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const url = new URL(request.url);
  const search = url.searchParams.get("search")?.trim() ?? "";
  const roleFilter = url.searchParams.get("role")?.trim() ?? "all";
  const statusFilter = url.searchParams.get("status")?.trim() ?? "all";
  const limitRaw = Number(url.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(limitRaw)
    ? Math.min(100, Math.max(1, Math.trunc(limitRaw)))
    : 50;

  const conditions = [];
  if (search.length > 0) {
    const pattern = `%${search}%`;
    conditions.push(or(ilike(users.email, pattern), ilike(users.name, pattern)));
  }
  if (roleFilter === "admin" || roleFilter === "user") {
    conditions.push(eq(users.role, roleFilter));
  }
  if (statusFilter === "banned") {
    conditions.push(eq(users.banned, true));
  } else if (statusFilter === "active") {
    conditions.push(eq(users.banned, false));
  }

  const db = getDb();
  const [globalPolicies, userRows] = await Promise.all([
    loadGlobalPolicies(),
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        banned: users.banned,
        banReason: users.banReason,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(users.createdAt))
      .limit(limit),
  ]);

  const userIds = userRows.map((u) => u.id);
  const today = getUtcDayString();
  const now = new Date();

  const [quotaRows, activeSessionRows, todayUsageRows] =
    userIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(userQuotas)
            .where(inArray(userQuotas.userId, userIds)),
          db
            .select({ userId: sessions.userId })
            .from(sessions)
            .where(
              and(
                inArray(sessions.userId, userIds),
                gte(sessions.expiresAt, now),
              ),
            ),
          db
            .select()
            .from(usageDailyAggregates)
            .where(
              and(
                inArray(usageDailyAggregates.userId, userIds),
                eq(usageDailyAggregates.day, today),
              ),
            ),
        ])
      : [[], [], []];

  const quotaMap = new Map(quotaRows.map((row) => [row.userId, row]));
  const sessionCounts = new Map<string, number>();
  for (const row of activeSessionRows) {
    sessionCounts.set(row.userId, (sessionCounts.get(row.userId) ?? 0) + 1);
  }
  const usageMap = new Map(todayUsageRows.map((row) => [row.userId, row]));

  const items = userRows.map((user) => {
    const custom = quotaMap.get(user.id);
    const todayUsage = usageMap.get(user.id);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role === "admin" ? "admin" : "user",
      banned: user.banned,
      banReason: user.banReason,
      createdAt: user.createdAt.toISOString(),
      activeSessionsCount: sessionCounts.get(user.id) ?? 0,
      hasCustomQuota: Boolean(custom),
      quota: custom
        ? {
            maxConcurrentWs: custom.maxConcurrentWs,
            maxConcurrentStreams: custom.maxConcurrentStreams,
            dailyProxyMb: custom.dailyProxyMb,
            dailyQureoRequests: custom.dailyQureoRequests,
            maxTransferMb: custom.maxTransferMb,
          }
        : globalPolicies.limits,
      todayUsage: {
        proxyBytesTotal: todayUsage?.proxyBytesTotal ?? 0,
        proxySessionsCount: todayUsage?.proxySessionsCount ?? 0,
        transferRoomsCount: todayUsage?.transferRoomsCount ?? 0,
        qureoRequestsCount: todayUsage?.qureoRequestsCount ?? 0,
      },
    };
  });

  return NextResponse.json(
    {
      users: items,
      totalReturned: items.length,
      globalLimits: globalPolicies.limits,
      actorId: adminCheck.session.user.id,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
