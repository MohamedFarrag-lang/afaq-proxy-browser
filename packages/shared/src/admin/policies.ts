import { z } from "zod";
import { WispTicketLimitsSchema } from "../security/wisp-ticket.js";

export const SYSTEM_POLICY_KEYS = {
  GLOBAL_LIMITS: "global_limits",
  BLOCKED_DOMAINS: "blocked_domains",
} as const;

export const GlobalLimitsSchema = WispTicketLimitsSchema.extend({
  dailyQureoRequests: z.number().int().min(0).max(10_000),
  maxTransferMb: z.number().int().min(1).max(10_240),
});

export type GlobalLimitsPolicy = z.infer<typeof GlobalLimitsSchema>;

export const DEFAULT_GLOBAL_LIMITS: GlobalLimitsPolicy = {
  maxConcurrentWs: 4,
  maxConcurrentStreams: 128,
  dailyProxyMb: 500,
  dailyQureoRequests: 40,
  maxTransferMb: 250,
};

export const UserQuotaUpdateSchema = GlobalLimitsSchema;

export type UserQuotaUpdate = z.infer<typeof UserQuotaUpdateSchema>;

const DOMAIN_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Normalizes and deduplicates a list of admin-entered blocked hostnames.
 * Strips whitespace, schemes, paths, ports, and leading dots/wildcards.
 */
export function normalizeBlockedDomainList(
  rawDomains: readonly string[],
): string[] {
  const unique = new Set<string>();
  for (const entry of rawDomains) {
    let cleaned = entry.trim().toLowerCase();
    if (!cleaned) continue;

    // Strip protocol if pasted as URL
    cleaned = cleaned.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
    // Strip path/query/hash
    cleaned = cleaned.split(/[/?#]/)[0] ?? "";
    // Strip port
    cleaned = cleaned.split(":")[0] ?? "";
    // Strip leading wildcard or dot
    cleaned = cleaned.replace(/^\*+\.?/, "").replace(/^\.+/, "").replace(/\.+$/, "");

    if (DOMAIN_PATTERN.test(cleaned)) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique).sort();
}

export const AdminPoliciesUpdateSchema = z.object({
  limits: GlobalLimitsSchema.optional(),
  blockedDomains: z.array(z.string().max(300)).max(5_000).optional(),
});

export type AdminPoliciesUpdate = z.infer<typeof AdminPoliciesUpdateSchema>;

export const AdminUserPatchActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_role"),
    role: z.enum(["user", "admin"]),
  }),
  z.object({
    action: z.literal("ban"),
    reason: z.string().trim().max(200).optional(),
  }),
  z.object({
    action: z.literal("unban"),
  }),
  z.object({
    action: z.literal("revoke_sessions"),
    reason: z.string().trim().max(200).optional(),
  }),
  z.object({
    action: z.literal("update_quota"),
    quota: UserQuotaUpdateSchema,
  }),
  z.object({
    action: z.literal("reset_quota"),
  }),
]);

export type AdminUserPatchAction = z.infer<typeof AdminUserPatchActionSchema>;

export const PolicyCheckRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("file_transfer"),
    fileSizeBytes: z.number().int().min(0).max(50 * 1024 * 1024 * 1024),
  }),
  z.object({
    kind: z.literal("qureo_request"),
    consume: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("proxy_domain"),
    hostname: z.string().trim().min(1).max(253),
  }),
]);

export type PolicyCheckRequest = z.infer<typeof PolicyCheckRequestSchema>;

export const GatewayMetricsSnapshotSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("afaq-gateway"),
  uptimeSeconds: z.number().nonnegative(),
  connections: z.object({
    activeWebSockets: z.number().int().nonnegative(),
    activeUsers: z.number().int().nonnegative(),
    totalAccepted: z.number().int().nonnegative(),
    totalRejected: z.number().int().nonnegative(),
    totalRevoked: z.number().int().nonnegative(),
  }),
  streams: z.object({
    active: z.number().int().nonnegative(),
    totalOpened: z.number().int().nonnegative(),
    totalBlocked: z.number().int().nonnegative(),
    blockedByReason: z.record(z.string(), z.number().int().nonnegative()),
  }),
  traffic: z.object({
    totalBytesIn: z.number().nonnegative(),
    totalBytesOut: z.number().nonnegative(),
  }),
  runtime: z.object({
    rssBytes: z.number().nonnegative(),
    heapUsedBytes: z.number().nonnegative(),
    eventLoopP95Ms: z.number().nonnegative(),
    cpuPercent: z.number().nonnegative().optional(),
    cpuUserMs: z.number().nonnegative().optional(),
    cpuSystemMs: z.number().nonnegative().optional(),
  }),
  policy: z
    .object({
      blockedDomainsCount: z.number().int().nonnegative(),
    })
    .optional(),
  timestamp: z.string(),
});

export type GatewayMetricsPayload = z.infer<typeof GatewayMetricsSnapshotSchema>;

const URL_RE = /\b(?:https?|wss?):\/\/[^\s"'<>]+/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const TICKET_PARAM_RE = /\b(ticket|token|password|passphrase|secret|key)=([^&\s]+)/gi;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const JWT_LIKE_RE = /\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}(?:\.[A-Za-z0-9_-]{10,})?\b/g;

/**
 * Strips browsing URLs, emails, bearer tokens, tickets, and secrets before
 * writing any operational message into error_events or audit metadata.
 */
export function sanitizeErrorMessage(raw: string, maxLength = 320): string {
  const sanitized = raw
    .replace(URL_RE, "[REDACTED_URL]")
    .replace(BEARER_RE, "Bearer [REDACTED]")
    .replace(TICKET_PARAM_RE, "$1=[REDACTED]")
    .replace(EMAIL_RE, "[REDACTED_EMAIL]")
    .replace(JWT_LIKE_RE, "[REDACTED_TOKEN]")
    .replace(/\s+/g, " ")
    .trim();

  if (sanitized.length <= maxLength) {
    return sanitized || "Unknown operational error";
  }
  return `${sanitized.slice(0, maxLength - 1)}…`;
}
