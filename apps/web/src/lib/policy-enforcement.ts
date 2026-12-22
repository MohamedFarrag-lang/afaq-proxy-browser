import { randomUUID } from "node:crypto";
import {
  and,
  eq,
  getDb,
  inArray,
  sql,
  systemPolicies,
  usageDailyAggregates,
  userQuotas,
} from "@afaq/db";
import {
  DEFAULT_GLOBAL_LIMITS,
  GlobalLimitsSchema,
  SYSTEM_POLICY_KEYS,
  normalizeBlockedDomainList,
  type GlobalLimitsPolicy,
} from "@afaq/shared";

export interface EffectiveGlobalPolicies {
  readonly limits: GlobalLimitsPolicy;
  readonly blockedDomains: readonly string[];
  readonly updatedAt: string | null;
}

export function getUtcDayString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export async function loadGlobalPolicies(): Promise<EffectiveGlobalPolicies> {
  const rows = await getDb()
    .select()
    .from(systemPolicies)
    .where(
      inArray(systemPolicies.key, [
        SYSTEM_POLICY_KEYS.GLOBAL_LIMITS,
        SYSTEM_POLICY_KEYS.BLOCKED_DOMAINS,
      ]),
    );

  let limits: GlobalLimitsPolicy = { ...DEFAULT_GLOBAL_LIMITS };
  let blockedDomains: string[] = [];
  let latestUpdatedAt: Date | null = null;

  for (const row of rows) {
    if (!latestUpdatedAt || row.updatedAt > latestUpdatedAt) {
      latestUpdatedAt = row.updatedAt;
    }

    if (row.key === SYSTEM_POLICY_KEYS.GLOBAL_LIMITS) {
      const parsed = GlobalLimitsSchema.safeParse(row.valueJson);
      if (parsed.success) {
        limits = parsed.data;
      }
    } else if (row.key === SYSTEM_POLICY_KEYS.BLOCKED_DOMAINS) {
      const val = row.valueJson as { domains?: unknown } | null;
      if (val && Array.isArray(val.domains)) {
        blockedDomains = normalizeBlockedDomainList(
          val.domains.filter((item): item is string => typeof item === "string"),
        );
      }
    }
  }

  return {
    limits,
    blockedDomains,
    updatedAt: latestUpdatedAt ? latestUpdatedAt.toISOString() : null,
  };
}

export async function saveGlobalPolicies(input: {
  readonly limits?: GlobalLimitsPolicy;
  readonly blockedDomains?: readonly string[];
  readonly updatedBy: string;
}): Promise<EffectiveGlobalPolicies> {
  const db = getDb();
  const now = new Date();

  if (input.limits) {
    const validated = GlobalLimitsSchema.parse(input.limits);
    await db
      .insert(systemPolicies)
      .values({
        key: SYSTEM_POLICY_KEYS.GLOBAL_LIMITS,
        valueJson: validated,
        updatedAt: now,
        updatedBy: input.updatedBy,
      })
      .onConflictDoUpdate({
        target: systemPolicies.key,
        set: {
          valueJson: validated,
          updatedAt: now,
          updatedBy: input.updatedBy,
        },
      });
  }

  if (input.blockedDomains !== undefined) {
    const normalized = normalizeBlockedDomainList(input.blockedDomains);
    await db
      .insert(systemPolicies)
      .values({
        key: SYSTEM_POLICY_KEYS.BLOCKED_DOMAINS,
        valueJson: { domains: normalized },
        updatedAt: now,
        updatedBy: input.updatedBy,
      })
      .onConflictDoUpdate({
        target: systemPolicies.key,
        set: {
          valueJson: { domains: normalized },
          updatedAt: now,
          updatedBy: input.updatedBy,
        },
      });
  }

  return loadGlobalPolicies();
}

export interface EffectiveUserQuotas extends GlobalLimitsPolicy {
  readonly hasCustomOverride: boolean;
}

export async function getEffectiveUserQuotas(
  userId: string,
): Promise<EffectiveUserQuotas> {
  const [globalPolicies, [userRow]] = await Promise.all([
    loadGlobalPolicies(),
    getDb()
      .select()
      .from(userQuotas)
      .where(eq(userQuotas.userId, userId))
      .limit(1),
  ]);

  if (!userRow) {
    return {
      ...globalPolicies.limits,
      hasCustomOverride: false,
    };
  }

  return {
    maxConcurrentWs: userRow.maxConcurrentWs,
    maxConcurrentStreams: userRow.maxConcurrentStreams,
    dailyProxyMb: userRow.dailyProxyMb,
    dailyQureoRequests: userRow.dailyQureoRequests,
    maxTransferMb: userRow.maxTransferMb,
    hasCustomOverride: true,
  };
}

export async function incrementDailyUsage(
  userId: string,
  delta: {
    readonly proxyBytes?: number;
    readonly proxySessions?: number;
    readonly transferRooms?: number;
    readonly qureoRequests?: number;
  },
  day: string = getUtcDayString(),
): Promise<void> {
  const proxyBytes = Math.max(0, Math.trunc(delta.proxyBytes ?? 0));
  const proxySessions = Math.max(0, Math.trunc(delta.proxySessions ?? 0));
  const transferRooms = Math.max(0, Math.trunc(delta.transferRooms ?? 0));
  const qureoRequests = Math.max(0, Math.trunc(delta.qureoRequests ?? 0));

  if (
    proxyBytes === 0 &&
    proxySessions === 0 &&
    transferRooms === 0 &&
    qureoRequests === 0
  ) {
    return;
  }

  const now = new Date();
  await getDb()
    .insert(usageDailyAggregates)
    .values({
      id: `usage_${randomUUID()}`,
      userId,
      day,
      proxyBytesTotal: proxyBytes,
      proxySessionsCount: proxySessions,
      transferRoomsCount: transferRooms,
      qureoRequestsCount: qureoRequests,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [usageDailyAggregates.userId, usageDailyAggregates.day],
      set: {
        proxyBytesTotal: sql`${usageDailyAggregates.proxyBytesTotal} + ${proxyBytes}`,
        proxySessionsCount: sql`${usageDailyAggregates.proxySessionsCount} + ${proxySessions}`,
        transferRoomsCount: sql`${usageDailyAggregates.transferRoomsCount} + ${transferRooms}`,
        qureoRequestsCount: sql`${usageDailyAggregates.qureoRequestsCount} + ${qureoRequests}`,
        updatedAt: now,
      },
    });
}

export async function getUserTodayUsage(
  userId: string,
  day: string = getUtcDayString(),
): Promise<{
  readonly proxyBytesTotal: number;
  readonly proxySessionsCount: number;
  readonly transferRoomsCount: number;
  readonly qureoRequestsCount: number;
}> {
  const [row] = await getDb()
    .select()
    .from(usageDailyAggregates)
    .where(
      and(
        eq(usageDailyAggregates.userId, userId),
        eq(usageDailyAggregates.day, day),
      ),
    )
    .limit(1);

  return {
    proxyBytesTotal: row?.proxyBytesTotal ?? 0,
    proxySessionsCount: row?.proxySessionsCount ?? 0,
    transferRoomsCount: row?.transferRoomsCount ?? 0,
    qureoRequestsCount: row?.qureoRequestsCount ?? 0,
  };
}

export async function evaluateTransferSizeLimit(
  userId: string,
  fileSizeBytes: number,
): Promise<
  | { readonly allowed: true; readonly maxTransferMb: number; readonly maxTransferBytes: number }
  | {
      readonly allowed: false;
      readonly status: 413;
      readonly error: "file_size_limit_exceeded";
      readonly maxTransferMb: number;
      readonly maxTransferBytes: number;
    }
> {
  const quotas = await getEffectiveUserQuotas(userId);
  const maxTransferBytes = quotas.maxTransferMb * 1024 * 1024;
  if (fileSizeBytes > maxTransferBytes) {
    return {
      allowed: false,
      status: 413,
      error: "file_size_limit_exceeded",
      maxTransferMb: quotas.maxTransferMb,
      maxTransferBytes,
    };
  }
  return {
    allowed: true,
    maxTransferMb: quotas.maxTransferMb,
    maxTransferBytes,
  };
}

export async function evaluateQureoDailyLimit(
  userId: string,
  options: { readonly consume?: boolean } = {},
): Promise<
  | { readonly allowed: true; readonly used: number; readonly limit: number }
  | {
      readonly allowed: false;
      readonly status: 429;
      readonly error: "qureo_daily_quota_exceeded";
      readonly used: number;
      readonly limit: number;
    }
> {
  const [quotas, todayUsage] = await Promise.all([
    getEffectiveUserQuotas(userId),
    getUserTodayUsage(userId),
  ]);

  if (todayUsage.qureoRequestsCount >= quotas.dailyQureoRequests) {
    return {
      allowed: false,
      status: 429,
      error: "qureo_daily_quota_exceeded",
      used: todayUsage.qureoRequestsCount,
      limit: quotas.dailyQureoRequests,
    };
  }

  let nextUsed = todayUsage.qureoRequestsCount;
  if (options.consume) {
    await incrementDailyUsage(userId, { qureoRequests: 1 });
    nextUsed += 1;
  }

  return {
    allowed: true,
    used: nextUsed,
    limit: quotas.dailyQureoRequests,
  };
}

export async function evaluateProxyDestinationPolicy(
  hostname: string,
): Promise<
  | { readonly allowed: true }
  | { readonly allowed: false; readonly status: 403; readonly error: "domain_blocked_by_policy" }
> {
  const policies = await loadGlobalPolicies();
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, "");
  const isBlocked = policies.blockedDomains.some(
    (blocked) => normalized === blocked || normalized.endsWith(`.${blocked}`),
  );
  if (isBlocked) {
    return {
      allowed: false,
      status: 403,
      error: "domain_blocked_by_policy",
    };
  }
  return { allowed: true };
}
