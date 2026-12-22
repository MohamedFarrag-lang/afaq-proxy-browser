import { createServer as createTcpServer, type Server as TcpServer } from "node:net";
import { Writable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { packet as wispPacket } from "@mercuryworkshop/wisp-js/server";
import { signWispTicket } from "@afaq/shared";
import { loadGatewayConfig } from "./config.js";
import { createGatewayServer, type GatewayRuntime } from "./server.js";

const TEST_TICKET_SECRET = "phase2-wisp-gateway-ticket-secret-32chars-minimum!";
const TEST_INTERNAL_KEY = "phase2-gateway-internal-admin-key-32chars!!";
const ALLOWED_ORIGIN = "http://localhost:3000";

function encodeWispConnect(
  streamId: number,
  hostname: string,
  port: number,
  streamType: number = wispPacket.stream_types.TCP,
): Uint8Array {
  const pkt = new wispPacket.WispPacket({
    type: wispPacket.packet_types.CONNECT,
    stream_id: streamId,
    payload: new wispPacket.ConnectPayload({
      stream_type: streamType,
      port,
      hostname,
    }),
  });
  return pkt.serialize().bytes;
}

function encodeWispData(streamId: number, bytes: Uint8Array): Uint8Array {
  const pkt = new wispPacket.WispPacket({
    type: wispPacket.packet_types.DATA,
    stream_id: streamId,
    payload: new wispPacket.DataPayload({
      data: new wispPacket.WispBuffer(bytes),
    }),
  });
  return pkt.serialize().bytes;
}

function encodeWispClose(streamId: number, reason: number): Uint8Array {
  const pkt = new wispPacket.WispPacket({
    type: wispPacket.packet_types.CLOSE,
    stream_id: streamId,
    payload: new wispPacket.ClosePayload({ reason }),
  });
  return pkt.serialize().bytes;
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
      reject(new Error(`Expected upgrade rejection for ${url}, but connection opened`));
    });
    ws.once("error", () => {
      // Expected after unexpected-response
    });
  });
}

async function openWispClient(
  wsBase: string,
  ticket: string,
): Promise<{ ws: WebSocket; packets: wispPacket.WispPacket[]; waitForPacket: (predicate: (p: wispPacket.WispPacket) => boolean, timeoutMs?: number) => Promise<wispPacket.WispPacket> }> {
  const ws = new WebSocket(`${wsBase}/wisp/?ticket=${encodeURIComponent(ticket)}`, {
    headers: { origin: ALLOWED_ORIGIN },
  });

  const packets: wispPacket.WispPacket[] = [];
  const waiters: Array<{
    predicate: (p: wispPacket.WispPacket) => boolean;
    resolve: (p: wispPacket.WispPacket) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];

  ws.on("message", (raw) => {
    const parsed = decodeWispPacket(raw);
    const waiterIdx = waiters.findIndex((w) => w.predicate(parsed));
    if (waiterIdx >= 0) {
      const [waiter] = waiters.splice(waiterIdx, 1);
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve(parsed);
      }
      return;
    }
    packets.push(parsed);
  });

  const waitForPacket = (
    predicate: (p: wispPacket.WispPacket) => boolean,
    timeoutMs = 5_000,
  ): Promise<wispPacket.WispPacket> => {
    const existingIdx = packets.findIndex(predicate);
    if (existingIdx >= 0) {
      const [found] = packets.splice(existingIdx, 1);
      return Promise.resolve(found!);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.findIndex((w) => w.resolve === resolve);
        if (idx >= 0) waiters.splice(idx, 1);
        reject(new Error("Timed out waiting for Wisp packet"));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  };

  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
    ws.once("unexpected-response", (_req, res) =>
      reject(new Error(`Unexpected HTTP ${res.statusCode} on Wisp upgrade`)),
    );
  });

  // Wait for Wisp initial CONTINUE handshake packet on stream 0
  const initialContinue = await waitForPacket(
    (p) =>
      p.stream_id === 0 && p.type === wispPacket.packet_types.CONTINUE,
  );
  expect(initialContinue.type).toBe(wispPacket.packet_types.CONTINUE);

  return { ws, packets, waitForPacket };
}

function startLocalEchoServer(): Promise<{ server: TcpServer; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createTcpServer((socket) => {
      socket.on("data", (chunk) => {
        socket.write(chunk);
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to bind isolated test TCP server"));
        return;
      }
      resolve({ server, port: addr.port });
    });
    server.on("error", reject);
  });
}

describe("Phase 2 Verification Gate: Hardened Wisp Gateway Security & Penetration Suite", () => {
  let runtime: GatewayRuntime | undefined;
  let echoServer: TcpServer | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();
    if (runtime) {
      await runtime.close();
      runtime = undefined;
    }
    if (echoServer) {
      await new Promise<void>((resolve) => echoServer!.close(() => resolve()));
      echoServer = undefined;
    }
  });

  it("blocks unauthenticated, expired, forged, and disallowed-origin WebSocket upgrades", async () => {
    const config = loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "0",
      ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      WISP_TICKET_SECRET: TEST_TICKET_SECRET,
      GATEWAY_INTERNAL_KEY: TEST_INTERNAL_KEY,
      LOG_LEVEL: "silent",
    });

    runtime = createGatewayServer(config);
    const address = await runtime.app.listen({ host: "127.0.0.1", port: 0 });
    const wsBase = address.replace(/^http/, "ws");

    // 1. Missing ticket -> 401
    expect(
      await expectUpgradeRejection(`${wsBase}/wisp/`, {
        origin: ALLOWED_ORIGIN,
      }),
    ).toBe(401);

    // 2. Expired ticket -> 401
    const expired = signWispTicket(
      {
        userId: "user_1",
        role: "user",
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 8, dailyProxyMb: 100 },
        ttlSeconds: 30,
        nowSeconds: Math.floor(Date.now() / 1000) - 60,
      },
      TEST_TICKET_SECRET,
    );
    expect(
      await expectUpgradeRejection(
        `${wsBase}/wisp/?ticket=${encodeURIComponent(expired.ticket)}`,
        { origin: ALLOWED_ORIGIN },
      ),
    ).toBe(401);

    // 3. Forged/wrong-secret ticket -> 401
    const forged = signWispTicket(
      {
        userId: "user_1",
        role: "admin",
        limits: { maxConcurrentWs: 5, maxConcurrentStreams: 32, dailyProxyMb: 500 },
      },
      "wrong-secret-key-that-does-not-match-32-chars!!!",
    );
    expect(
      await expectUpgradeRejection(
        `${wsBase}/wisp/?ticket=${encodeURIComponent(forged.ticket)}`,
        { origin: ALLOWED_ORIGIN },
      ),
    ).toBe(401);

    // 4. Valid ticket but evil origin -> 403
    const valid = signWispTicket(
      {
        userId: "user_1",
        role: "user",
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 8, dailyProxyMb: 100 },
      },
      TEST_TICKET_SECRET,
    );
    expect(
      await expectUpgradeRejection(
        `${wsBase}/wisp/?ticket=${encodeURIComponent(valid.ticket)}`,
        { origin: "https://evil-proxy-abuser.example" },
      ),
    ).toBe(403);
  });

  it("blocks SSRF (private/loopback/metadata/IPv4-mapped/DNS-rebinding), sensitive ports (22, 25, 5432, 6379), UDP, and policy domains with zero URL/ticket logging", async () => {
    const capturedLogs: string[] = [];
    const logSink = new Writable({
      write(chunk, _encoding, callback) {
        capturedLogs.push(chunk.toString());
        callback();
      },
    });

    const consoleInfoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const config = loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "0",
      ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      WISP_TICKET_SECRET: TEST_TICKET_SECRET,
      GATEWAY_INTERNAL_KEY: TEST_INTERNAL_KEY,
      BLOCKED_DOMAINS: "policy-blocked.example",
      LOG_LEVEL: "info",
    });

    runtime = createGatewayServer(config, {
      logDestination: logSink,
      dnsResolver: async (hostname) => {
        // Simulate DNS rebinding / dual-record poisoning returning public + metadata IP
        if (hostname === "rebind-poison.example") {
          return [
            { address: "93.184.216.34", family: 4 },
            { address: "169.254.169.254", family: 4 },
          ];
        }
        if (hostname === "v6mapped-attack.example") {
          return [{ address: "::ffff:127.0.0.1", family: 6 }];
        }
        return [{ address: "93.184.216.34", family: 4 }];
      },
    });

    const address = await runtime.app.listen({ host: "127.0.0.1", port: 0 });
    const wsBase = address.replace(/^http/, "ws");

    const issued = signWispTicket(
      {
        userId: "pentest_user",
        role: "user",
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 16, dailyProxyMb: 100 },
      },
      TEST_TICKET_SECRET,
    );

    const client = await openWispClient(wsBase, issued.ticket);

    // 1. All required SSRF targets must be rejected with HostBlocked (0x48)
    const ssrfTargets: ReadonlyArray<readonly [string, number]> = [
      ["127.0.0.1", 80],
      ["::1", 443],
      ["localhost", 443],
      ["169.254.169.254", 80],
      ["10.0.0.1", 443],
      ["192.168.1.1", 80],
      ["::ffff:127.0.0.1", 443],
      ["rebind-poison.example", 443],
      ["v6mapped-attack.example", 443],
      ["policy-blocked.example", 443],
    ];

    let streamId = 1;
    for (const [host, port] of ssrfTargets) {
      client.ws.send(encodeWispConnect(streamId, host, port));
      const closePkt = await client.waitForPacket(
        (p) =>
          p.stream_id === streamId &&
          p.type === wispPacket.packet_types.CLOSE,
      );
      const reason = (closePkt.payload as wispPacket.ClosePayload).reason;
      expect(reason, `Expected SSRF target ${host}:${port} to be HostBlocked`).toBe(
        wispPacket.close_reasons.HostBlocked,
      );
      streamId += 1;
    }

    // 2. All sensitive non-web ports (22, 25, 5432, 6379) must be rejected with HostBlocked
    for (const port of [22, 25, 5432, 6379]) {
      client.ws.send(encodeWispConnect(streamId, "secret-target-site.example", port));
      const closePkt = await client.waitForPacket(
        (p) =>
          p.stream_id === streamId &&
          p.type === wispPacket.packet_types.CLOSE,
      );
      expect((closePkt.payload as wispPacket.ClosePayload).reason).toBe(
        wispPacket.close_reasons.HostBlocked,
      );
      streamId += 1;
    }

    // 3. UDP stream attempt must be blocked
    client.ws.send(
      encodeWispConnect(
        streamId,
        "secret-target-site.example",
        443,
        wispPacket.stream_types.UDP,
      ),
    );
    const udpClose = await client.waitForPacket(
      (p) =>
        p.stream_id === streamId && p.type === wispPacket.packet_types.CLOSE,
    );
    expect((udpClose.payload as wispPacket.ClosePayload).reason).toBe(
      wispPacket.close_reasons.HostBlocked,
    );

    client.ws.close();

    // 4. Verify ZERO target hostnames and ZERO ticket strings leaked into logs or stdout
    const allLogs = capturedLogs.join("\n");
    expect(allLogs).not.toContain(issued.ticket);
    expect(allLogs).not.toContain("secret-target-site.example");
    expect(allLogs).not.toContain("rebind-poison.example");
    expect(allLogs).not.toContain("policy-blocked.example");
    expect(allLogs).not.toContain("169.254.169.254");
    expect(allLogs).not.toContain("192.168.1.1");

    // Upstream wisp-js must NEVER emit console logs
    expect(consoleInfoSpy).not.toHaveBeenCalled();
    expect(consoleLogSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("relays binary streams cleanly to an isolated test target, enforces concurrency quotas, supports instant revocation, and protects /internal/metrics", async () => {
    const echo = await startLocalEchoServer();
    echoServer = echo.server;

    const config = loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "0",
      ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      WISP_TICKET_SECRET: TEST_TICKET_SECRET,
      GATEWAY_INTERNAL_KEY: TEST_INTERNAL_KEY,
      LOG_LEVEL: "silent",
    });

    runtime = createGatewayServer(config, {
      isolatedTestTargets: [
        {
          hostname: "echo.isolated.test",
          port: echo.port,
          ip: "127.0.0.1",
          family: 4,
        },
      ],
    });

    const address = await runtime.app.listen({ host: "127.0.0.1", port: 0 });
    const wsBase = address.replace(/^http/, "ws");

    const issued = signWispTicket(
      {
        userId: "stream_user",
        role: "user",
        limits: {
          maxConcurrentWs: 2,
          maxConcurrentStreams: 2,
          dailyProxyMb: 50,
        },
      },
      TEST_TICKET_SECRET,
    );

    // 1. Open 2 concurrent WebSockets (at limit) -> 3rd must fail with 429
    const client1 = await openWispClient(wsBase, issued.ticket);
    const client2 = await openWispClient(wsBase, issued.ticket);
    expect(
      await expectUpgradeRejection(
        `${wsBase}/wisp/?ticket=${encodeURIComponent(issued.ticket)}`,
        { origin: ALLOWED_ORIGIN },
      ),
    ).toBe(429);

    // 2. Open 2 binary streams to isolated echo server & verify exact binary round-trip
    const payloadBytes = new Uint8Array([
      0x41, 0x46, 0x41, 0x51, 0x00, 0xde, 0xad, 0xbe, 0xef, 0xff,
    ]);
    client1.ws.send(encodeWispConnect(1, "echo.isolated.test", echo.port));
    client1.ws.send(encodeWispData(1, payloadBytes));

    const echoed = await client1.waitForPacket(
      (p) => p.stream_id === 1 && p.type === wispPacket.packet_types.DATA,
    );
    const echoedBytes = (echoed.payload as wispPacket.DataPayload).data.bytes;
    expect(Buffer.from(echoedBytes)).toEqual(Buffer.from(payloadBytes));

    // Open second concurrent stream (now at maxConcurrentStreams = 2)
    client1.ws.send(encodeWispConnect(2, "echo.isolated.test", echo.port));
    client1.ws.send(encodeWispData(2, new Uint8Array([1, 2, 3, 4])));
    const echoed2 = await client1.waitForPacket(
      (p) => p.stream_id === 2 && p.type === wispPacket.packet_types.DATA,
    );
    expect(Buffer.from((echoed2.payload as wispPacket.DataPayload).data.bytes)).toEqual(
      Buffer.from([1, 2, 3, 4]),
    );

    // 3rd concurrent stream across user's sessions MUST be throttled (ConnThrottled = 0x49)
    client2.ws.send(encodeWispConnect(3, "echo.isolated.test", echo.port));
    const throttled = await client2.waitForPacket(
      (p) => p.stream_id === 3 && p.type === wispPacket.packet_types.CLOSE,
    );
    expect((throttled.payload as wispPacket.ClosePayload).reason).toBe(
      wispPacket.close_reasons.ConnThrottled,
    );

    // 3. Verify /internal/metrics authentication & accuracy
    const unauthMetrics = await runtime.app.inject({
      method: "GET",
      url: "/internal/metrics",
    });
    expect(unauthMetrics.statusCode).toBe(401);

    const authMetrics = await runtime.app.inject({
      method: "GET",
      url: "/internal/metrics",
      headers: { "x-gateway-internal-key": TEST_INTERNAL_KEY },
    });
    expect(authMetrics.statusCode).toBe(200);
    const snapshot = authMetrics.json() as {
      connections: { activeWebSockets: number; activeUsers: number };
      streams: { active: number; totalOpened: number; totalBlocked: number };
      traffic: { totalBytesIn: number; totalBytesOut: number };
      runtime: { rssBytes: number; heapUsedBytes: number; cpuPercent: number };
      policy: { blockedDomainsCount: number };
    };
    expect(snapshot.connections.activeWebSockets).toBe(2);
    expect(snapshot.connections.activeUsers).toBe(1);
    expect(snapshot.streams.active).toBe(2);
    expect(snapshot.streams.totalBlocked).toBeGreaterThanOrEqual(1);
    expect(snapshot.traffic.totalBytesIn).toBeGreaterThanOrEqual(14);
    expect(snapshot.traffic.totalBytesOut).toBeGreaterThanOrEqual(14);
    expect(snapshot.runtime.rssBytes).toBeGreaterThan(0);
    expect(snapshot.runtime.cpuPercent).toBeGreaterThanOrEqual(0);
    expect(snapshot.policy.blockedDomainsCount).toBe(0);

    // Close stream 1 gracefully
    client1.ws.send(encodeWispClose(1, wispPacket.close_reasons.Voluntary));

    // 4. Instant live revocation via POST /internal/revoke disconnects live WebSockets immediately
    const ws1Closed = new Promise<number>((resolve) => {
      client1.ws.once("close", (code) => resolve(code));
    });
    const ws2Closed = new Promise<number>((resolve) => {
      client2.ws.once("close", (code) => resolve(code));
    });

    const revokeRes = await runtime.app.inject({
      method: "POST",
      url: "/internal/revoke",
      headers: {
        "x-gateway-internal-key": TEST_INTERNAL_KEY,
        "content-type": "application/json",
      },
      payload: { userId: "stream_user", reason: "admin_ban" },
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json()).toMatchObject({
      status: "ok",
      terminatedSessions: 2,
    });

    expect(await ws1Closed).toBe(4003);
    expect(await ws2Closed).toBe(4003);

    // Fresh ticket for the revoked user MUST be rejected with 403 Forbidden
    const freshAfterBan = signWispTicket(
      {
        userId: "stream_user",
        role: "user",
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 4, dailyProxyMb: 50 },
      },
      TEST_TICKET_SECRET,
    );
    expect(
      await expectUpgradeRejection(
        `${wsBase}/wisp/?ticket=${encodeURIComponent(freshAfterBan.ticket)}`,
        { origin: ALLOWED_ORIGIN },
      ),
    ).toBe(403);

    // 5. Unrevoke user via /internal/policies, then test sessions_only revocation
    const unrevokeRes = await runtime.app.inject({
      method: "POST",
      url: "/internal/policies",
      headers: {
        "x-gateway-internal-key": TEST_INTERNAL_KEY,
        "content-type": "application/json",
      },
      payload: {
        unrevokeUserId: "stream_user",
        blockedDomains: ["blocked-by-admin.example"],
      },
    });
    expect(unrevokeRes.statusCode).toBe(200);
    expect(unrevokeRes.json()).toMatchObject({
      status: "ok",
      blockedDomainsCount: 1,
    });

    const olderTicket = signWispTicket(
      {
        userId: "stream_user",
        role: "user",
        nowSeconds: Math.floor(Date.now() / 1000) - 5,
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 4, dailyProxyMb: 50 },
      },
      TEST_TICKET_SECRET,
    );
    const reconnected = await openWispClient(wsBase, olderTicket.ticket);
    const closedBySessionRevoke = new Promise<number>((resolve) => {
      reconnected.ws.once("close", (code) => resolve(code));
    });

    const sessionRevokeRes = await runtime.app.inject({
      method: "POST",
      url: "/internal/revoke",
      headers: {
        "x-gateway-internal-key": TEST_INTERNAL_KEY,
        "content-type": "application/json",
      },
      payload: {
        userId: "stream_user",
        mode: "sessions_only",
        reason: "admin_session_revoked",
      },
    });
    expect(sessionRevokeRes.statusCode).toBe(200);
    expect(await closedBySessionRevoke).toBe(4003);

    // Previously issued ticket (iat <= cutoff) MUST be rejected with 403
    expect(
      await expectUpgradeRejection(
        `${wsBase}/wisp/?ticket=${encodeURIComponent(olderTicket.ticket)}`,
        { origin: ALLOWED_ORIGIN },
      ),
    ).toBe(403);

    // A brand-new ticket issued after cutoff succeeds cleanly (not permanently banned)
    const newerTicket = signWispTicket(
      {
        userId: "stream_user",
        role: "user",
        nowSeconds: Math.floor(Date.now() / 1000) + 2,
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 4, dailyProxyMb: 50 },
      },
      TEST_TICKET_SECRET,
    );
    const reopened = await openWispClient(wsBase, newerTicket.ticket);
    reopened.ws.close();
  });

  it("buffers 0-RTT pipelined DATA packets (e.g. TLS ClientHello) during async DNS resolution without dropping them", async () => {
    const echo = await startLocalEchoServer();
    echoServer = echo.server;

    const config = loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "0",
      ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      WISP_TICKET_SECRET: TEST_TICKET_SECRET,
      GATEWAY_INTERNAL_KEY: TEST_INTERNAL_KEY,
      ALLOWED_PROXY_PORTS: String(echo.port),
      LOG_LEVEL: "silent",
    });

    // Simulate real async DNS taking 80ms while client pipelines CONNECT + DATA back-to-back
    runtime = createGatewayServer(config, {
      isolatedTestTargets: [
        {
          hostname: "slow-dns.isolated.test",
          port: echo.port,
          ip: "127.0.0.1",
          family: 4,
          delayMs: 80,
        },
      ],
    });

    const address = await runtime.app.listen({ host: "127.0.0.1", port: 0 });
    const wsBase = address.replace(/^http/, "ws");

    const issued = signWispTicket(
      {
        userId: "pipelined_tls_user",
        role: "user",
        limits: { maxConcurrentWs: 2, maxConcurrentStreams: 8, dailyProxyMb: 50 },
      },
      TEST_TICKET_SECRET,
    );

    const client = await openWispClient(wsBase, issued.ticket);
    const clientHelloLike = new Uint8Array([0x16, 0x03, 0x01, 0x00, 0x05, 0x48, 0x45, 0x4c, 0x4c, 0x4f]);

    // Send CONNECT and DATA back-to-back in the exact same event loop turn (0-RTT pipelining)
    client.ws.send(encodeWispConnect(7, "slow-dns.isolated.test", echo.port));
    client.ws.send(encodeWispData(7, clientHelloLike));

    const echoed = await client.waitForPacket(
      (p) => p.stream_id === 7 && p.type === wispPacket.packet_types.DATA,
    );
    expect(Buffer.from((echoed.payload as wispPacket.DataPayload).data.bytes)).toEqual(
      Buffer.from(clientHelloLike),
    );
    client.ws.close();
  });
});
