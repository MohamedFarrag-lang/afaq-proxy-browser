import { createServer as createTcpServer, type Server as TcpServer } from "node:net";
import { Writable } from "node:stream";
import { packet as wispPacket } from "@mercuryworkshop/wisp-js/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { signWispTicket } from "@afaq/shared";
import { loadGatewayConfig } from "./config.js";
import { createGatewayServer, type GatewayRuntime } from "./server.js";

const TEST_TICKET_SECRET = "phase8-preprod-wisp-secret-32chars-minimum!!!!!!";
const TEST_INTERNAL_KEY = "phase8-preprod-internal-key-32chars-minimum!!!!!";
const ALLOWED_ORIGIN = "https://app.afaq.example";

function encodeWispConnect(
  streamId: number,
  hostname: string,
  port: number,
  streamType: number = wispPacket.stream_types.TCP,
): Uint8Array {
  return new wispPacket.WispPacket({
    type: wispPacket.packet_types.CONNECT,
    stream_id: streamId,
    payload: new wispPacket.ConnectPayload({
      stream_type: streamType,
      port,
      hostname,
    }),
  }).serialize().bytes;
}

function encodeWispData(streamId: number, bytes: Uint8Array): Uint8Array {
  return new wispPacket.WispPacket({
    type: wispPacket.packet_types.DATA,
    stream_id: streamId,
    payload: new wispPacket.DataPayload({
      data: new wispPacket.WispBuffer(bytes),
    }),
  }).serialize().bytes;
}

function encodeWispClose(streamId: number, reason: number): Uint8Array {
  return new wispPacket.WispPacket({
    type: wispPacket.packet_types.CLOSE,
    stream_id: streamId,
    payload: new wispPacket.ClosePayload({ reason }),
  }).serialize().bytes;
}

function decodeWispPacket(raw: WebSocket.RawData): wispPacket.WispPacket {
  let buf: Uint8Array;
  if (Buffer.isBuffer(raw)) {
    buf = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  } else if (Array.isArray(raw)) {
    const merged = Buffer.concat(raw);
    buf = new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
  } else {
    buf = new Uint8Array(raw);
  }
  return wispPacket.WispPacket.parse_all(new wispPacket.WispBuffer(buf));
}

function startLocalEchoServer(): Promise<{ server: TcpServer; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createTcpServer((socket) => {
      socket.on("data", (chunk) => socket.write(chunk));
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to bind echo server"));
        return;
      }
      resolve({ server, port: addr.port });
    });
  });
}

function expectUpgradeRejection(
  url: string,
  headers: Record<string, string>,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once("unexpected-response", (_req, res) => {
      resolve(res.statusCode ?? 0);
    });
    ws.once("open", () => {
      ws.close();
      reject(new Error(`Expected rejection for ${url} but WebSocket opened`));
    });
    ws.once("error", () => {
      // Handled by unexpected-response
    });
  });
}

interface WispClientHandle {
  readonly ws: WebSocket;
  waitForPacket(
    predicate: (pkt: wispPacket.WispPacket) => boolean,
    timeoutMs?: number,
  ): Promise<wispPacket.WispPacket>;
  closeAndWait(): Promise<void>;
}

function openWispClient(
  wsBase: string,
  ticket: string,
): Promise<WispClientHandle> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/wisp/?ticket=${encodeURIComponent(ticket)}`, {
      headers: { origin: ALLOWED_ORIGIN },
    });
    ws.binaryType = "arraybuffer";

    const queue: wispPacket.WispPacket[] = [];
    const waiters: Array<{
      predicate: (pkt: wispPacket.WispPacket) => boolean;
      resolve: (pkt: wispPacket.WispPacket) => void;
    }> = [];

    ws.on("message", (raw: WebSocket.RawData) => {
      const pkt = decodeWispPacket(raw);

      const idx = waiters.findIndex((w) => w.predicate(pkt));
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        waiter?.resolve(pkt);
      } else {
        queue.push(pkt);
      }
    });

    ws.once("error", reject);
    ws.once("open", () => {
      const handle: WispClientHandle = {
        ws,
        waitForPacket(predicate, timeoutMs = 5_000) {
          const existingIdx = queue.findIndex(predicate);
          if (existingIdx >= 0) {
            const [pkt] = queue.splice(existingIdx, 1);
            return Promise.resolve(pkt!);
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const i = waiters.findIndex((w) => w.resolve === wrappedResolve);
              if (i >= 0) waiters.splice(i, 1);
              rej(new Error("Timed out waiting for Wisp packet"));
            }, timeoutMs);
            const wrappedResolve = (pkt: wispPacket.WispPacket) => {
              clearTimeout(timer);
              res(pkt);
            };
            waiters.push({ predicate, resolve: wrappedResolve });
          });
        },
        closeAndWait() {
          if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
          return new Promise((res) => {
            ws.once("close", () => res());
            ws.close();
          });
        },
      };
      void handle
        .waitForPacket(
          (pkt) =>
            pkt.type === wispPacket.packet_types.CONTINUE && pkt.stream_id === 0,
        )
        .then(() => resolve(handle))
        .catch(reject);
    });
  });
}

describe("Phase 8 Pre-Production Security, Zero-PII & Load Verification Gate", () => {
  let runtime: GatewayRuntime | undefined;
  let echoServer: TcpServer | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();
    if (runtime) {
      await runtime.close();
      runtime = undefined;
    }
    if (echoServer) {
      await new Promise<void>((res) => echoServer!.close(() => res()));
      echoServer = undefined;
    }
  });

  it("passes 100% SSRF matrix, 100% open-proxy rejection, HTTP security headers, and Zero-PII production log audit", async () => {
    const capturedLogs: string[] = [];
    const logSink = new Writable({
      write(chunk, _encoding, cb) {
        capturedLogs.push(chunk.toString());
        cb();
      },
    });
    const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleInfoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const config = loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "0",
      ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      WISP_TICKET_SECRET: TEST_TICKET_SECRET,
      GATEWAY_INTERNAL_KEY: TEST_INTERNAL_KEY,
      BLOCKED_DOMAINS: "restricted.corp.example",
      WS_UPGRADE_RATE_LIMIT_MAX: "200",
      LOG_LEVEL: "info",
    });

    runtime = createGatewayServer(config, {
      logDestination: logSink,
      dnsResolver: async (hostname) => {
        if (hostname === "dual-rebind.example") {
          return [
            { address: "93.184.216.34", family: 4 },
            { address: "169.254.169.254", family: 4 },
          ];
        }
        if (hostname === "ipv6-ula.example") {
          return [{ address: "fd12:3456:789a::1", family: 6 }];
        }
        if (hostname === "cgnat-internal.example") {
          return [{ address: "100.64.12.34", family: 4 }];
        }
        if (hostname === "v6mapped-meta.example") {
          return [{ address: "::ffff:169.254.169.254", family: 6 }];
        }
        return [{ address: "93.184.216.34", family: 4 }];
      },
    });

    const address = await runtime.app.listen({ host: "127.0.0.1", port: 0 });
    const wsBase = address.replace(/^http/, "ws");

    // A. Gateway HTTP security headers check
    const healthRes = await runtime.app.inject({ method: "GET", url: "/health" });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(healthRes.headers["referrer-policy"]).toBe("no-referrer");
    expect(healthRes.headers["x-frame-options"]).toBe("DENY");

    // B. 100% Open-Proxy Prevention Matrix
    const expired = signWispTicket(
      {
        userId: "u_exp",
        role: "user",
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 8, dailyProxyMb: 50 },
        nowSeconds: Math.floor(Date.now() / 1000) - 240,
        ttlSeconds: 60,
      },
      TEST_TICKET_SECRET,
    );
    const wrongSecret = signWispTicket(
      {
        userId: "u_wrong",
        role: "user",
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 8, dailyProxyMb: 50 },
      },
      "different-wrong-secret-32chars-minimum!!!!!!!!!!",
    );

    expect(await expectUpgradeRejection(`${wsBase}/wisp/`, { origin: ALLOWED_ORIGIN })).toBe(401);
    expect(await expectUpgradeRejection(`${wsBase}/wisp/?ticket=`, { origin: ALLOWED_ORIGIN })).toBe(401);
    expect(await expectUpgradeRejection(`${wsBase}/wisp/?ticket=not.a.valid.ticket`, { origin: ALLOWED_ORIGIN })).toBe(401);
    expect(await expectUpgradeRejection(`${wsBase}/wisp/?ticket=${encodeURIComponent(expired.ticket)}`, { origin: ALLOWED_ORIGIN })).toBe(401);
    expect(await expectUpgradeRejection(`${wsBase}/wisp/?ticket=${encodeURIComponent(wrongSecret.ticket)}`, { origin: ALLOWED_ORIGIN })).toBe(401);
    expect(await expectUpgradeRejection(`${wsBase}/wisp/?ticket=${encodeURIComponent(wrongSecret.ticket)}`, { origin: "https://attacker.example" })).toBe(403);
    expect(await expectUpgradeRejection(`${wsBase}/wisp/?ticket=${encodeURIComponent(wrongSecret.ticket)}`, {})).toBe(403);

    // C. 100% SSRF Matrix (IPv4, IPv6, CGNAT, Cloud Metadata, Obfuscated IPs, DNS Rebinding, Sensitive Ports, UDP)
    const valid = signWispTicket(
      {
        userId: "preprod_pentest_user",
        role: "user",
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 32, dailyProxyMb: 100 },
      },
      TEST_TICKET_SECRET,
    );
    const client = await openWispClient(wsBase, valid.ticket);

    const ssrfMatrix: ReadonlyArray<readonly [string, number]> = [
      ["127.0.0.1", 80],
      ["127.0.0.2", 443],
      ["localhost", 443],
      ["10.0.0.1", 443],
      ["172.16.0.1", 80],
      ["192.168.1.1", 80],
      ["100.64.0.1", 443],
      ["169.254.169.254", 80],
      ["metadata.google.internal", 80],
      ["metadata.internal", 80],
      ["::1", 443],
      ["fc00::1", 443],
      ["fe80::1", 443],
      ["::ffff:127.0.0.1", 443],
      ["::ffff:169.254.169.254", 80],
      ["2130706433", 80],
      ["0x7f000001", 80],
      ["dual-rebind.example", 443],
      ["ipv6-ula.example", 443],
      ["cgnat-internal.example", 443],
      ["v6mapped-meta.example", 80],
      ["restricted.corp.example", 443],
      ["sub.restricted.corp.example", 443],
    ];

    let streamId = 1;
    for (const [host, port] of ssrfMatrix) {
      client.ws.send(encodeWispConnect(streamId, host, port));
      const closePkt = await client.waitForPacket(
        (p) => p.stream_id === streamId && p.type === wispPacket.packet_types.CLOSE,
      );
      expect(
        (closePkt.payload as wispPacket.ClosePayload).reason,
        `SSRF target ${host}:${port} must be HostBlocked`,
      ).toBe(wispPacket.close_reasons.HostBlocked);
      streamId += 1;
    }

    const sensitivePorts = [22, 23, 25, 53, 110, 143, 445, 3306, 5432, 6379, 8080, 9200, 27017];
    for (const port of sensitivePorts) {
      client.ws.send(encodeWispConnect(streamId, "sensitive-port-check.example", port));
      const closePkt = await client.waitForPacket(
        (p) => p.stream_id === streamId && p.type === wispPacket.packet_types.CLOSE,
      );
      expect(
        (closePkt.payload as wispPacket.ClosePayload).reason,
        `Sensitive port ${port} must be HostBlocked`,
      ).toBe(wispPacket.close_reasons.HostBlocked);
      streamId += 1;
    }

    // UDP tunnel must be blocked
    client.ws.send(
      encodeWispConnect(
        streamId,
        "udp-blocked-check.example",
        443,
        wispPacket.stream_types.UDP,
      ),
    );
    const udpClose = await client.waitForPacket(
      (p) => p.stream_id === streamId && p.type === wispPacket.packet_types.CLOSE,
    );
    expect((udpClose.payload as wispPacket.ClosePayload).reason).toBe(
      wispPacket.close_reasons.HostBlocked,
    );

    await client.closeAndWait();

    // D. Zero-PII Production Log Audit
    const serializedLogs = capturedLogs.join("\n");
    for (const forbiddenLeak of [
      valid.ticket,
      expired.ticket,
      wrongSecret.ticket,
      TEST_TICKET_SECRET,
      TEST_INTERNAL_KEY,
      "dual-rebind.example",
      "sensitive-port-check.example",
      "udp-blocked-check.example",
      "restricted.corp.example",
      "metadata.google.internal",
      "169.254.169.254",
      "192.168.1.1",
    ]) {
      expect(
        serializedLogs,
        `Zero-PII violation: found "${forbiddenLeak}" in gateway logs`,
      ).not.toContain(forbiddenLeak);
    }
    expect(consoleLogSpy).not.toHaveBeenCalled();
    expect(consoleInfoSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("passes Load & Burst Rate-Limit Test with stable memory, fast event loop, and zero leaked sockets", async () => {
    const echo = await startLocalEchoServer();
    echoServer = echo.server;

    const config = loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "0",
      ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      WISP_TICKET_SECRET: TEST_TICKET_SECRET,
      GATEWAY_INTERNAL_KEY: TEST_INTERNAL_KEY,
      WS_UPGRADE_RATE_LIMIT_MAX: "25",
      WS_UPGRADE_RATE_LIMIT_WINDOW_MS: "60000",
      LOG_LEVEL: "silent",
    });

    runtime = createGatewayServer(config, {
      isolatedTestTargets: [
        {
          hostname: "load-echo.isolated.test",
          port: echo.port,
          ip: "127.0.0.1",
          family: 4,
        },
      ],
    });

    const address = await runtime.app.listen({ host: "127.0.0.1", port: 0 });
    const wsBase = address.replace(/^http/, "ws");

    // 1. Burst Upgrade Flood Test (from a single flood IP) -> triggers 429 cleanly
    const floodStatuses = await Promise.all(
      Array.from({ length: 35 }, () =>
        expectUpgradeRejection(`${wsBase}/wisp/?ticket=invalid`, {
          origin: ALLOWED_ORIGIN,
          "x-forwarded-for": "198.51.100.250",
        }),
      ),
    );
    const rateLimitedCount = floodStatuses.filter((s) => s === 429).length;
    expect(rateLimitedCount).toBeGreaterThanOrEqual(10);

    // 2. Concurrent Authenticated Multi-User Multiplexed Load Test (10 users × 4 streams = 40 parallel TCP streams)
    const heapBefore = process.memoryUsage().heapUsed;
    const clients: WispClientHandle[] = [];

    for (let u = 1; u <= 10; u += 1) {
      const ticket = signWispTicket(
        {
          userId: `load_user_${u}`,
          role: "user",
          limits: {
            maxConcurrentWs: 2,
            maxConcurrentStreams: 8,
            dailyProxyMb: 100,
          },
        },
        TEST_TICKET_SECRET,
      );
      const client = await openWispClient(wsBase, ticket.ticket);
      clients.push(client);
    }

    // Drive 4 parallel streams per client (40 simultaneous streams, 4 KB each = 160 KB round-trip)
    const payload = new Uint8Array(4096);
    for (let i = 0; i < payload.length; i += 1) {
      payload[i] = (i * 31) & 0xff;
    }

    await Promise.all(
      clients.map(async (client) => {
        for (let s = 1; s <= 4; s += 1) {
          client.ws.send(encodeWispConnect(s, "load-echo.isolated.test", echo.port));
          client.ws.send(encodeWispData(s, payload));
        }
        for (let s = 1; s <= 4; s += 1) {
          let received = 0;
          while (received < payload.length) {
            const pkt = await client.waitForPacket(
              (p) => p.stream_id === s && p.type === wispPacket.packet_types.DATA,
              10_000,
            );
            received += (pkt.payload as wispPacket.DataPayload).data.bytes.length;
          }
          expect(received).toBe(payload.length);
          client.ws.send(encodeWispClose(s, wispPacket.close_reasons.Voluntary));
        }
      }),
    );

    // Check metrics under active load
    const underLoadRes = await runtime.app.inject({
      method: "GET",
      url: "/internal/metrics",
      headers: { "x-gateway-internal-key": TEST_INTERNAL_KEY },
    });
    expect(underLoadRes.statusCode).toBe(200);
    const underLoad = underLoadRes.json() as {
      connections: { activeWebSockets: number; activeUsers: number };
      streams: { totalOpened: number };
      traffic: { totalBytesIn: number; totalBytesOut: number };
      runtime: { eventLoopP95Ms: number; heapUsedBytes: number };
    };
    expect(underLoad.connections.activeWebSockets).toBe(10);
    expect(underLoad.connections.activeUsers).toBe(10);
    expect(underLoad.streams.totalOpened).toBe(40);
    expect(underLoad.traffic.totalBytesIn).toBeGreaterThanOrEqual(40 * 4096);
    expect(underLoad.traffic.totalBytesOut).toBeGreaterThanOrEqual(40 * 4096);
    expect(underLoad.runtime.eventLoopP95Ms).toBeLessThan(250);

    // Close all clients and verify zero leaked WebSockets or streams
    await Promise.all(clients.map((c) => c.closeAndWait()));
    await new Promise((r) => setTimeout(r, 150));

    const afterCloseRes = await runtime.app.inject({
      method: "GET",
      url: "/internal/metrics",
      headers: { "x-gateway-internal-key": TEST_INTERNAL_KEY },
    });
    const afterClose = afterCloseRes.json() as {
      connections: { activeWebSockets: number; activeUsers: number };
      streams: { active: number };
    };
    expect(afterClose.connections.activeWebSockets).toBe(0);
    expect(afterClose.connections.activeUsers).toBe(0);
    expect(afterClose.streams.active).toBe(0);

    const heapDeltaMb =
      (process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024);
    expect(heapDeltaMb).toBeLessThan(64);
  });
});
