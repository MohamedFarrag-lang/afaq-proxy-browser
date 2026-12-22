import { z } from "zod";
import { ALLOWED_PROXY_PORTS } from "@afaq/shared";
import type { GatewayLogLevel } from "./logger.js";

const LogLevelSchema = z.enum([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

const GatewayEnvSchema = z.object({
  GATEWAY_HOST: z.string().trim().min(1).optional(),
  GATEWAY_PORT: z.coerce.number().int().min(0).max(65535).optional(),
  PORT: z.coerce.number().int().min(0).max(65535).optional(),
  RENDER: z.string().optional(),
  ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://127.0.0.1:3000"),
  LOG_LEVEL: LogLevelSchema.default("info"),
  WISP_TICKET_SECRET: z.string().default(""),
  GATEWAY_INTERNAL_KEY: z.string().default(""),
  BLOCKED_DOMAINS: z.string().default(""),
  WS_UPGRADE_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),
  WS_UPGRADE_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  STREAM_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(10_000),
  WISP_IDLE_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(3_600_000).default(300_000),
});

export interface GatewayConfig {
  readonly host: string;
  readonly port: number;
  readonly allowedOrigins: readonly string[];
  readonly logLevel: GatewayLogLevel;
  readonly wispTicketSecret: string;
  readonly internalApiKey: string;
  readonly blockedDomains: readonly string[];
  readonly allowedProxyPorts: readonly number[];
  readonly wsUpgradeRateLimitMax: number;
  readonly wsUpgradeRateLimitWindowMs: number;
  readonly streamConnectTimeoutMs: number;
  readonly wispIdleTimeoutMs: number;
}

export function loadGatewayConfig(
  env: Record<string, string | undefined> = process.env,
): GatewayConfig {
  const parsed = GatewayEnvSchema.parse(env);

  const allowedOrigins = parsed.ALLOWED_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  const blockedDomains = parsed.BLOCKED_DOMAINS.split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter((domain) => domain.length > 0);

  const host =
    parsed.GATEWAY_HOST ?? (parsed.RENDER ? "0.0.0.0" : "127.0.0.1");
  const port = parsed.GATEWAY_PORT ?? parsed.PORT ?? 4000;

  return {
    host,
    port,
    allowedOrigins,
    logLevel: parsed.LOG_LEVEL,
    wispTicketSecret: parsed.WISP_TICKET_SECRET,
    internalApiKey: parsed.GATEWAY_INTERNAL_KEY,
    blockedDomains,
    allowedProxyPorts: [...ALLOWED_PROXY_PORTS],
    wsUpgradeRateLimitMax: parsed.WS_UPGRADE_RATE_LIMIT_MAX,
    wsUpgradeRateLimitWindowMs: parsed.WS_UPGRADE_RATE_LIMIT_WINDOW_MS,
    streamConnectTimeoutMs: parsed.STREAM_CONNECT_TIMEOUT_MS,
    wispIdleTimeoutMs: parsed.WISP_IDLE_TIMEOUT_MS,
  };
}
