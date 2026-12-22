import type { GatewayMetricsPayload, GlobalLimitsPolicy } from "@afaq/shared";

export interface AdminUserItem {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: "user" | "admin";
  readonly banned: boolean;
  readonly banReason: string | null;
  readonly createdAt: string;
  readonly activeSessionsCount: number;
  readonly hasCustomQuota: boolean;
  readonly quota: GlobalLimitsPolicy;
  readonly todayUsage: {
    readonly proxyBytesTotal: number;
    readonly proxySessionsCount: number;
    readonly transferRoomsCount: number;
    readonly qureoRequestsCount: number;
  };
}

export interface AdminUsersResponse {
  readonly users: readonly AdminUserItem[];
  readonly totalReturned: number;
  readonly globalLimits: GlobalLimitsPolicy;
  readonly actorId: string;
}

export interface AdminMetricsResponse {
  readonly gateway:
    | {
        readonly reachable: true;
        readonly probeLatencyMs: number;
        readonly metrics: GatewayMetricsPayload;
      }
    | {
        readonly reachable: false;
        readonly probeLatencyMs: number | null;
        readonly error: string;
      };
  readonly platform: {
    readonly totalUsers: number;
    readonly bannedUsers: number;
    readonly activeSessions: number;
    readonly activeErrors: number;
  };
  readonly fetchedAt: string;
}

export interface UsageDayPoint {
  readonly day: string;
  readonly proxyBytesTotal: number;
  readonly proxyMbTotal: number;
  readonly proxySessionsCount: number;
  readonly transferRoomsCount: number;
  readonly qureoRequestsCount: number;
  readonly activeUsersCount: number;
}

export interface AdminUsageResponse {
  readonly days: number;
  readonly totals: {
    readonly proxyBytesTotal: number;
    readonly proxyMbTotal: number;
    readonly proxySessionsCount: number;
    readonly transferRoomsCount: number;
    readonly qureoRequestsCount: number;
    readonly activeUsersCount: number;
  };
  readonly series: readonly UsageDayPoint[];
}

export interface AdminErrorEventItem {
  readonly id: string;
  readonly source: string;
  readonly errorCode: string;
  readonly sanitizedMessage: string;
  readonly occurrences: number;
  readonly lastSeenAt: string;
  readonly expiresAt: string;
  readonly expired: boolean;
}

export interface AdminErrorsResponse {
  readonly events: readonly AdminErrorEventItem[];
  readonly totalReturned: number;
}

export interface AdminPoliciesResponse {
  readonly policies: {
    readonly limits: GlobalLimitsPolicy;
    readonly blockedDomains: readonly string[];
    readonly updatedAt: string | null;
  };
  readonly customUserQuotasCount: number;
}

export interface AdminAuditItem {
  readonly id: string;
  readonly action: string;
  readonly adminId: string | null;
  readonly adminEmail: string | null;
  readonly targetUserId: string | null;
  readonly targetUserEmail: string | null;
  readonly metadata: Record<string, unknown>;
  readonly createdAt: string;
}

export interface AdminAuditResponse {
  readonly logs: readonly AdminAuditItem[];
  readonly totalReturned: number;
}
