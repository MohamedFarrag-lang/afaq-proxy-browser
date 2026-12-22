import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import Fastify, { type FastifyInstance } from "fastify";
import type { DestinationStream, Logger } from "pino";
import { WebSocketServer } from "ws";
import { z } from "zod";
import {
  HealthStatusSchema,
  SlidingWindowRateLimiter,
  verifyWispTicket,
} from "@afaq/shared";
import type { GatewayConfig } from "./config.js";
import { createGatewayLogger } from "./logger.js";
import type {
  DnsResolverFn,
  IsolatedLoopbackTestTarget,
} from "./security/dns-guard.js";
import { GatewayMetricsCollector } from "./telemetry/metrics.js";
import {
  HardenedWispConnection,
  applyGlobalWispHardening,
} from "./wisp/hardened-wisp.js";
import { WispSessionRegistry } from "./wisp/session-registry.js";

export type GatewayFastifyInstance = FastifyInstance<
  Server,
  IncomingMessage,
  ServerResponse,
  Logger
>;

export interface GatewayRuntimeOptions {
  readonly logDestination?: DestinationStream;
  readonly dnsResolver?: DnsResolverFn;
  /**
   * Isolated test-only hook (never wired to environment variables or client input).
   */
  readonly isolatedTestTargets?: readonly IsolatedLoopbackTestTarget[];
}

export interface GatewayRuntime {
  readonly app: GatewayFastifyInstance;
  readonly wss: WebSocketServer;
  readonly registry: WispSessionRegistry;
  readonly metrics: GatewayMetricsCollector;
  close(): Promise<void>;
}

const GATEWAY_VERSION = "0.2.0";

const RevokeBodySchema = z
  .object({
    userId: z.string().min(1).max(128).optional(),
    jti: z.string().min(16).max(64).optional(),
    mode: z.enum(["ban", "sessions_only"]).default("ban"),
    reason: z.string().min(1).max(64).default("admin_revoked"),
  })
  .refine((data) => Boolean(data.userId || data.jti), {
    message: "Either userId or jti must be provided",
  });

const PolicyUpdateBodySchema = z.object({
  blockedDomains: z.array(z.string().trim().min(1).max(253)).max(5_000).optional(),
  unrevokeUserId: z.string().min(1).max(128).optional(),
});

function rejectUpgrade(
  socket: Duplex,
  statusCode: number,
  statusMessage: string,
): void {
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusMessage}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
  socket.destroy();
}

function isValidInternalKey(
  provided: string | undefined,
  expected: string,
): boolean {
  if (!expected || expected.length < 16 || !provided) {
    return false;
  }
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(providedBuf, expectedBuf);
}

const WISP_PATH_TICKET_RE = /^\/wisp\/t\/([^/]+)\/?$/;

function isWispUpgradePath(pathname: string): boolean {
  return (
    pathname === "/wisp" ||
    pathname === "/wisp/" ||
    WISP_PATH_TICKET_RE.test(pathname)
  );
}

function extractUpgradeTicket(request: IncomingMessage): string | null {
  const authHeader = request.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) return token;
  }

  try {
    const parsedUrl = new URL(request.url ?? "/", "http://gateway.local");
    const pathMatch = WISP_PATH_TICKET_RE.exec(parsedUrl.pathname);
    if (pathMatch?.[1]) {
      return decodeURIComponent(pathMatch[1]).trim();
    }
    const queryTicket = parsedUrl.searchParams.get("ticket")?.trim();
    if (queryTicket && queryTicket.length > 0) {
      return queryTicket;
    }
  } catch {
    return null;
  }

  return null;
}

function extractUpgradeClientIp(request: IncomingMessage): string {
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string") {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.socket.remoteAddress ?? "unknown";
}

export function createGatewayServer(
  config: GatewayConfig,
  runtimeOptions: GatewayRuntimeOptions = {},
): GatewayRuntime {
  applyGlobalWispHardening();

  const logger = createGatewayLogger(
    config.logLevel,
    runtimeOptions.logDestination,
  );
  const metrics = new GatewayMetricsCollector();
  const registry = new WispSessionRegistry();
  const upgradeLimiter = new SlidingWindowRateLimiter({
    maxRequests: config.wsUpgradeRateLimitMax,
    windowMs: config.wsUpgradeRateLimitWindowMs,
  });

  let dynamicBlockedDomains: readonly string[] = [...config.blockedDomains];

  const app = Fastify({
    loggerInstance: logger,
  });

  // Defense-in-depth HTTP security headers on all gateway HTTP responses
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "DENY");
    return payload;
  });

  app.get("/health", async (_request, reply) => {
    const payload = HealthStatusSchema.parse({
      status: "ok",
      service: "afaq-gateway",
      version: GATEWAY_VERSION,
      phase: "2",
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      timestamp: new Date().toISOString(),
    });
    return reply.code(200).send(payload);
  });

  // Protected internal telemetry endpoint for Admin Dashboard
  app.get("/internal/metrics", async (request, reply) => {
    if (!config.internalApiKey || config.internalApiKey.length < 16) {
      return reply
        .code(503)
        .header("Cache-Control", "no-store")
        .send({ error: "internal_api_unconfigured" });
    }

    const providedKey = request.headers["x-gateway-internal-key"];
    const keyStr = Array.isArray(providedKey) ? providedKey[0] : providedKey;
    if (!isValidInternalKey(keyStr, config.internalApiKey)) {
      return reply
        .code(401)
        .header("Cache-Control", "no-store")
        .send({ error: "unauthorized" });
    }

    return reply
      .code(200)
      .header("Cache-Control", "no-store")
      .send(
        metrics.snapshot(
          registry.getActiveUserCount(),
          dynamicBlockedDomains.length,
        ),
      );
  });

  // Protected internal instant-revocation endpoint (disconnects live Wisp sessions)
  app.post("/internal/revoke", async (request, reply) => {
    if (!config.internalApiKey || config.internalApiKey.length < 16) {
      return reply
        .code(503)
        .header("Cache-Control", "no-store")
        .send({ error: "internal_api_unconfigured" });
    }

    const providedKey = request.headers["x-gateway-internal-key"];
    const keyStr = Array.isArray(providedKey) ? providedKey[0] : providedKey;
    if (!isValidInternalKey(keyStr, config.internalApiKey)) {
      return reply
        .code(401)
        .header("Cache-Control", "no-store")
        .send({ error: "unauthorized" });
    }

    const parsed = RevokeBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_revoke_payload" });
    }

    let terminatedCount = 0;
    if (parsed.data.userId) {
      terminatedCount +=
        parsed.data.mode === "sessions_only"
          ? await registry.revokeUserSessions(
              parsed.data.userId,
              parsed.data.reason,
            )
          : await registry.revokeUser(parsed.data.userId, parsed.data.reason);
    }
    if (parsed.data.jti) {
      terminatedCount += await registry.revokeTicket(
        parsed.data.jti,
        150_000,
        parsed.data.reason,
      );
    }

    return reply
      .code(200)
      .header("Cache-Control", "no-store")
      .send({ status: "ok", terminatedSessions: terminatedCount });
  });

  // Protected internal policy sync endpoint
  app.post("/internal/policies", async (request, reply) => {
    if (!config.internalApiKey || config.internalApiKey.length < 16) {
      return reply
        .code(503)
        .header("Cache-Control", "no-store")
        .send({ error: "internal_api_unconfigured" });
    }

    const providedKey = request.headers["x-gateway-internal-key"];
    const keyStr = Array.isArray(providedKey) ? providedKey[0] : providedKey;
    if (!isValidInternalKey(keyStr, config.internalApiKey)) {
      return reply
        .code(401)
        .header("Cache-Control", "no-store")
        .send({ error: "unauthorized" });
    }

    const parsed = PolicyUpdateBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_policy_payload" });
    }

    if (parsed.data.blockedDomains) {
      dynamicBlockedDomains = parsed.data.blockedDomains.map((d) =>
        d.toLowerCase(),
      );
    }
    if (parsed.data.unrevokeUserId) {
      registry.unrevokeUser(parsed.data.unrevokeUserId);
    }

    return reply
      .code(200)
      .header("Cache-Control", "no-store")
      .send({
        status: "ok",
        blockedDomainsCount: dynamicBlockedDomains.length,
      });
  });

  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => {
      if (protocols.has("wisp-v2")) return "wisp-v2";
      return false;
    },
  });

  app.server.on(
    "upgrade",
    (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      void (async () => {
        const origin = request.headers.origin;
        const pathname = (request.url ?? "").split("?")[0] ?? "";

        // 1. Strict Origin enforcement across all WebSocket routes
        if (!origin || !config.allowedOrigins.includes(origin)) {
          metrics.recordConnectionRejected();
          logger.warn(
            { pathname },
            "Rejected WebSocket upgrade with disallowed origin",
          );
          rejectUpgrade(socket, 403, "Forbidden");
          return;
        }

        // 2. Dedicated health check WebSocket
        if (pathname === "/ws/health") {
          wss.handleUpgrade(request, socket, head, (ws) => {
            ws.send(
              JSON.stringify({
                type: "health",
                status: "ok",
                service: "afaq-gateway",
              }),
            );
            ws.close(1000, "Health check complete");
          });
          return;
        }

        // 3. Hardened Wisp Proxy Tunnel (/wisp, /wisp/, or /wisp/t/<ticket>/)
        if (isWispUpgradePath(pathname)) {
          const clientIp = extractUpgradeClientIp(request);
          const rateDecision = upgradeLimiter.consume(`ws:${clientIp}`);
          if (!rateDecision.allowed) {
            metrics.recordConnectionRejected();
            rejectUpgrade(socket, 429, "Too Many Requests");
            return;
          }

          if (!config.wispTicketSecret || config.wispTicketSecret.length < 32) {
            metrics.recordConnectionRejected();
            rejectUpgrade(socket, 503, "Service Unavailable");
            return;
          }

          const rawTicket = extractUpgradeTicket(request);
          if (!rawTicket) {
            metrics.recordConnectionRejected();
            rejectUpgrade(socket, 401, "Unauthorized");
            return;
          }

          const verified = await verifyWispTicket(
            rawTicket,
            config.wispTicketSecret,
            {
              isRevoked: (payload) =>
                registry.isTicketRevoked(payload.jti) ||
                registry.isTicketIssuedBeforeRevocation(
                  payload.sub,
                  payload.iat,
                ),
              isUserBanned: (userId) => registry.isUserRevoked(userId),
            },
          );

          if (!verified.valid) {
            metrics.recordConnectionRejected();
            const status =
              verified.reason === "user_banned" || verified.reason === "revoked"
                ? 403
                : 401;
            const text = status === 403 ? "Forbidden" : "Unauthorized";
            logger.warn(
              { reason: verified.reason },
              "Rejected Wisp WebSocket upgrade due to invalid ticket",
            );
            rejectUpgrade(socket, status, text);
            return;
          }

          const ticketPayload = verified.payload;

          if (
            !registry.canOpenWebSocket(
              ticketPayload.sub,
              ticketPayload.limits.maxConcurrentWs,
            )
          ) {
            metrics.recordConnectionRejected();
            logger.warn(
              { userId: ticketPayload.sub, reason: "ws_concurrency_limit" },
              "Rejected Wisp upgrade exceeding per-user concurrent WebSocket limit",
            );
            rejectUpgrade(socket, 429, "Too Many Requests");
            return;
          }

          const requestedProtocols = request.headers["sec-websocket-protocol"];
          const wispVersion: 1 | 2 =
            typeof requestedProtocols === "string" &&
            requestedProtocols.includes("wisp-v2")
              ? 2
              : 1;

          wss.handleUpgrade(request, socket, head, (ws) => {
            ws.binaryType = "arraybuffer";
            const conn = new HardenedWispConnection(ws, "/wisp/", {
              ticket: ticketPayload,
              policy: {
                allowedPorts: config.allowedProxyPorts,
                getBlockedDomains: () => dynamicBlockedDomains,
                dnsResolver: runtimeOptions.dnsResolver,
                isolatedTestTargets: runtimeOptions.isolatedTestTargets,
              },
              registry,
              metrics,
              logger,
              connectTimeoutMs: config.streamConnectTimeoutMs,
              wispVersion,
            });

            const managed = conn.getManagedSession();
            registry.register(managed);
            metrics.recordConnectionAccepted();

            const idleTimer = setTimeout(() => {
              void conn.forceTerminate("idle_timeout");
            }, config.wispIdleTimeoutMs);

            ws.on("message", () => {
              idleTimer.refresh();
            });

            void (async () => {
              try {
                await conn.setup();
                await conn.run();
              } catch {
                await conn.cleanup();
              } finally {
                clearTimeout(idleTimer);
                registry.unregister(managed);
                metrics.recordConnectionClosed();
              }
            })();
          });
          return;
        }

        // 4. Fail-closed for any unknown upgrade path
        metrics.recordConnectionRejected();
        rejectUpgrade(socket, 404, "Not Found");
      })();
    },
  );

  return {
    app,
    wss,
    registry,
    metrics,
    async close() {
      await registry.terminateAll("gateway_shutdown");
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      metrics.dispose();
      await app.close();
    },
  };
}
