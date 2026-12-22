import { NextResponse } from "next/server";
import { asc, getDb, gte, usageDailyAggregates } from "@afaq/db";
import { requireAdminSession } from "@/lib/auth";
import { getUtcDayString } from "@/lib/policy-enforcement";

export async function GET(request: Request): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      { status: adminCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const url = new URL(request.url);
  const rawDays = Number(url.searchParams.get("days") ?? "14");
  const days =
    rawDays === 7 || rawDays === 14 || rawDays === 30 ? rawDays : 14;

  const today = new Date();
  const dayBuckets: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setUTCDate(today.getUTCDate() - offset);
    dayBuckets.push(getUtcDayString(d));
  }
  const startDay = dayBuckets[0]!;

  const rows = await getDb()
    .select({
      day: usageDailyAggregates.day,
      userId: usageDailyAggregates.userId,
      proxyBytesTotal: usageDailyAggregates.proxyBytesTotal,
      proxySessionsCount: usageDailyAggregates.proxySessionsCount,
      transferRoomsCount: usageDailyAggregates.transferRoomsCount,
      qureoRequestsCount: usageDailyAggregates.qureoRequestsCount,
    })
    .from(usageDailyAggregates)
    .where(gte(usageDailyAggregates.day, startDay))
    .orderBy(asc(usageDailyAggregates.day));

  const byDay = new Map<
    string,
    {
      proxyBytesTotal: number;
      proxySessionsCount: number;
      transferRoomsCount: number;
      qureoRequestsCount: number;
      uniqueUsers: Set<string>;
    }
  >();

  for (const day of dayBuckets) {
    byDay.set(day, {
      proxyBytesTotal: 0,
      proxySessionsCount: 0,
      transferRoomsCount: 0,
      qureoRequestsCount: 0,
      uniqueUsers: new Set<string>(),
    });
  }

  const periodUsers = new Set<string>();
  const totals = {
    proxyBytesTotal: 0,
    proxySessionsCount: 0,
    transferRoomsCount: 0,
    qureoRequestsCount: 0,
    activeUsersCount: 0,
  };

  for (const row of rows) {
    const bucket = byDay.get(row.day);
    if (!bucket) continue;
    bucket.proxyBytesTotal += Number(row.proxyBytesTotal);
    bucket.proxySessionsCount += row.proxySessionsCount;
    bucket.transferRoomsCount += row.transferRoomsCount;
    bucket.qureoRequestsCount += row.qureoRequestsCount;
    bucket.uniqueUsers.add(row.userId);

    totals.proxyBytesTotal += Number(row.proxyBytesTotal);
    totals.proxySessionsCount += row.proxySessionsCount;
    totals.transferRoomsCount += row.transferRoomsCount;
    totals.qureoRequestsCount += row.qureoRequestsCount;
    periodUsers.add(row.userId);
  }
  totals.activeUsersCount = periodUsers.size;

  const series = dayBuckets.map((day) => {
    const bucket = byDay.get(day)!;
    return {
      day,
      proxyBytesTotal: bucket.proxyBytesTotal,
      proxyMbTotal: Number((bucket.proxyBytesTotal / (1024 * 1024)).toFixed(2)),
      proxySessionsCount: bucket.proxySessionsCount,
      transferRoomsCount: bucket.transferRoomsCount,
      qureoRequestsCount: bucket.qureoRequestsCount,
      activeUsersCount: bucket.uniqueUsers.size,
    };
  });

  return NextResponse.json(
    {
      days,
      totals: {
        ...totals,
        proxyMbTotal: Number((totals.proxyBytesTotal / (1024 * 1024)).toFixed(2)),
      },
      series,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
