import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const DEFAULT_USER_QUOTA = {
  maxConcurrentWs: 4,
  maxConcurrentStreams: 128,
  dailyProxyMb: 500,
  dailyQureoRequests: 40,
  maxTransferMb: 250,
} as const;

/**
 * Better Auth core tables (with Admin plugin RBAC + ban fields).
 */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role").notNull().default("user"),
  banned: boolean("banned").notNull().default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("accounts_user_id_idx").on(table.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

/**
 * Per-user operational quotas enforced across proxy, transfer, and QUREO assistant.
 */
export const userQuotas = pgTable("user_quotas", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  maxConcurrentWs: integer("max_concurrent_ws")
    .notNull()
    .default(DEFAULT_USER_QUOTA.maxConcurrentWs),
  maxConcurrentStreams: integer("max_concurrent_streams")
    .notNull()
    .default(DEFAULT_USER_QUOTA.maxConcurrentStreams),
  dailyProxyMb: integer("daily_proxy_mb")
    .notNull()
    .default(DEFAULT_USER_QUOTA.dailyProxyMb),
  dailyQureoRequests: integer("daily_qureo_requests")
    .notNull()
    .default(DEFAULT_USER_QUOTA.dailyQureoRequests),
  maxTransferMb: integer("max_transfer_mb")
    .notNull()
    .default(DEFAULT_USER_QUOTA.maxTransferMb),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Privacy-preserving daily aggregate counters (zero URLs or browsing contents).
 */
export const usageDailyAggregates = pgTable(
  "usage_daily_aggregates",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    proxyBytesTotal: bigint("proxy_bytes_total", { mode: "number" })
      .notNull()
      .default(0),
    proxySessionsCount: integer("proxy_sessions_count").notNull().default(0),
    transferRoomsCount: integer("transfer_rooms_count").notNull().default(0),
    qureoRequestsCount: integer("qureo_requests_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("usage_daily_user_day_uidx").on(table.userId, table.day),
  ],
);

/**
 * Admin-managed global policies (domain denylists, global limits, feature switches).
 */
export const systemPolicies = pgTable("system_policies", {
  key: text("key").primaryKey(),
  valueJson: jsonb("value_json").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedBy: text("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
});

/**
 * Deduplicated, sanitized operational error events with automatic expiry.
 */
export const errorEvents = pgTable(
  "error_events",
  {
    id: text("id").primaryKey(),
    source: text("source").notNull(),
    errorCode: text("error_code").notNull(),
    sanitizedMessage: text("sanitized_message").notNull(),
    stackHash: text("stack_hash").notNull().unique(),
    occurrences: integer("occurrences").notNull().default(1),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("error_events_expires_at_idx").on(table.expiresAt)],
);

/**
 * Immutable admin security audit log.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    adminId: text("admin_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    targetUserId: text("target_user_id"),
    metadataJson: jsonb("metadata_json").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("audit_logs_created_at_idx").on(table.createdAt)],
);

export const dbSchema = {
  users,
  sessions,
  accounts,
  verifications,
  userQuotas,
  usageDailyAggregates,
  systemPolicies,
  errorEvents,
  auditLogs,
};

export const betterAuthDrizzleSchema = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
};
