import type { Logger } from "pino";
import type WebSocket from "ws";
import {
  logging as wispLogging,
  packet as wispPacket,
  server as wispServer,
} from "@mercuryworkshop/wisp-js/server";
import { ALLOWED_PROXY_PORTS, type WispTicketPayload } from "@afaq/shared";
import {
  resolveAndPinOutboundTarget,
  type OutboundTargetPolicy,
} from "../security/dns-guard.js";
import type { GatewayMetricsCollector } from "../telemetry/metrics.js";
import { PinnedTcpSocket } from "./pinned-socket.js";
import type {
  ManagedWispSession,
  WispSessionRegistry,
} from "./session-registry.js";

/**
 * Applies fail-safe global defaults to @mercuryworkshop/wisp-js and silences
 * its built-in console logger so target hostnames are NEVER emitted to stdout.
 */
export function applyGlobalWispHardening(): void {
  wispLogging.set_level(wispLogging.NONE);
  wispServer.options.allow_direct_ip = false;
  wispServer.options.allow_private_ips = false;
  wispServer.options.allow_loopback_ips = false;
  wispServer.options.allow_udp_streams = false;
  wispServer.options.allow_tcp_streams = true;
  wispServer.options.port_whitelist = [...ALLOWED_PROXY_PORTS];
  wispServer.options.dns_ttl = 0;
}

export interface HardenedWispConnectionDeps {
  readonly ticket: WispTicketPayload;
  readonly policy: OutboundTargetPolicy;
  readonly registry: WispSessionRegistry;
  readonly metrics: GatewayMetricsCollector;
  readonly logger: Logger;
  readonly connectTimeoutMs: number;
  readonly wispVersion: 1 | 2;
}

export class HardenedWispConnection extends wispServer.ServerConnection {
  private readonly deps: HardenedWispConnectionDeps;
  private readonly trackedStreams = new Set<number>();
  private readonly managedHandle: ManagedWispSession;
  private terminated = false;

  constructor(ws: WebSocket, path: string, deps: HardenedWispConnectionDeps) {
    super(ws, path, {
      wisp_version: deps.wispVersion,
      wisp_extensions: [],
    });
    this.deps = deps;

    this.managedHandle = {
      connId: this.conn_id,
      userId: deps.ticket.sub,
      jti: deps.ticket.jti,
      limits: deps.ticket.limits,
      getActiveStreamCount: () => this.trackedStreams.size,
      terminate: async (reason: string) => {
        await this.forceTerminate(reason);
      },
    };
  }

  getManagedSession(): ManagedWispSession {
    return this.managedHandle;
  }

  async forceTerminate(reason: string): Promise<void> {
    if (this.terminated) return;
    this.terminated = true;
    this.deps.metrics.recordConnectionRevoked();
    this.deps.logger.info(
      { connId: this.conn_id, userId: this.deps.ticket.sub, reason },
      "Terminated live Wisp session",
    );
    try {
      this.ws.close(4003, reason);
    } catch {
      // Ignore already-closed WebSocket errors.
    }
    await this.cleanup();
  }

  override create_stream(
    streamId: number,
    streamType: number,
    hostname: string,
    port: number,
  ): void {
    const { ticket, policy, registry, metrics, logger, connectTimeoutMs } =
      this.deps;

    // 1. Live revocation check
    if (
      this.terminated ||
      registry.isUserRevoked(ticket.sub) ||
      registry.isTicketRevoked(ticket.jti)
    ) {
      void this.forceTerminate("session_revoked");
      return;
    }

    // 2. TCP only — block UDP streams outright
    if (streamType !== wispPacket.stream_types.TCP) {
      metrics.recordStreamBlocked("udp_disallowed");
      logger.warn(
        { connId: this.conn_id, userId: ticket.sub, reason: "udp_disallowed" },
        "Blocked non-TCP Wisp stream",
      );
      void this.send_close_packet(
        streamId,
        wispPacket.close_reasons.HostBlocked,
      );
      return;
    }

    // 3. Per-user aggregate concurrent stream quota across all active WebSockets
    if (
      registry.getUserActiveStreams(ticket.sub) >=
      ticket.limits.maxConcurrentStreams
    ) {
      metrics.recordStreamBlocked("stream_quota_exceeded");
      logger.warn(
        {
          connId: this.conn_id,
          userId: ticket.sub,
          reason: "stream_quota_exceeded",
        },
        "Throttled Wisp stream due to user concurrency quota",
      );
      void this.send_close_packet(
        streamId,
        wispPacket.close_reasons.ConnThrottled,
      );
      return;
    }

    // 4. Per-user daily bandwidth quota pre-check
    const dailyLimitBytes = ticket.limits.dailyProxyMb * 1024 * 1024;
    if (registry.getUserDailyBytes(ticket.sub) >= dailyLimitBytes) {
      metrics.recordStreamBlocked("bandwidth_quota_exceeded");
      void this.send_close_packet(
        streamId,
        wispPacket.close_reasons.ConnThrottled,
      );
      return;
    }

    // Reserve stream slot AND register ServerStream synchronously BEFORE async DNS so
    // pipelined 0-RTT Wisp DATA packets (such as TLS ClientHello) are buffered safely
    // in stream.send_buffer instead of being dropped by route_packet() during DNS lookup.
    this.trackedStreams.add(streamId);
    metrics.recordStreamOpened();

    const pinnedSocket = new PinnedTcpSocket("redacted", port, 4, {
      connectTimeoutMs,
      onBytes: (direction, byteLength) => {
        if (direction === "in") {
          metrics.recordBytesIn(byteLength);
        } else {
          metrics.recordBytesOut(byteLength);
        }
        return registry.consumeDailyBytes(
          ticket.sub,
          byteLength,
          ticket.limits.dailyProxyMb,
        );
      },
      onQuotaExceeded: () => {
        metrics.recordStreamBlocked("bandwidth_quota_exceeded");
        void this.close_stream(
          streamId,
          wispPacket.close_reasons.ConnThrottled,
          true,
        );
      },
    });

    const stream = new wispServer.ServerStream(
      this,
      streamId,
      streamType,
      pinnedSocket,
    );
    this.streams[streamId] = stream;

    void (async () => {
      try {
        const resolved = await resolveAndPinOutboundTarget(
          hostname,
          port,
          policy,
        );

        if (this.streams[streamId] !== stream || this.terminated) {
          this.releaseStreamMetrics(streamId);
          await stream.close_buffers();
          return;
        }

        if (!resolved.allowed) {
          metrics.recordStreamBlocked(resolved.reason);
          // Zero-URL policy: log ONLY anonymized reason & category, NEVER hostname!
          logger.warn(
            {
              connId: this.conn_id,
              userId: ticket.sub,
              category: resolved.category,
              reason: resolved.reason,
            },
            "Blocked outbound Wisp stream by security policy",
          );
          const closeCode =
            resolved.category === "dns"
              ? wispPacket.close_reasons.UnreachableHost
              : wispPacket.close_reasons.HostBlocked;
          await this.close_stream(streamId, closeCode, true);
          return;
        }

        pinnedSocket.setResolvedFamily(resolved.family);
        await stream.setup(resolved.pinnedIp);
      } catch {
        await this.close_stream(
          streamId,
          wispPacket.close_reasons.NetworkError,
          true,
        );
      }
    })();
  }

  override async close_stream(
    streamId: number,
    reason: number | null = null,
    sendPacket = true,
  ): Promise<void> {
    this.releaseStreamMetrics(streamId);
    await super.close_stream(streamId, reason, sendPacket);
  }

  override async cleanup(): Promise<void> {
    this.terminated = true;
    for (const streamId of Array.from(this.trackedStreams)) {
      this.releaseStreamMetrics(streamId);
    }
    await super.cleanup();
  }

  private releaseStreamMetrics(streamId: number): void {
    if (this.trackedStreams.delete(streamId)) {
      this.deps.metrics.recordStreamClosed();
    }
  }
}
