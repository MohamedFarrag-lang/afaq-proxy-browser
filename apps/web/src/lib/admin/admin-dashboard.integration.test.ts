import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  closeSharedDatabase,
  eq,
  getDb,
  runMigrations,
  users,
} from "@afaq/db";
import { GET as getAdminAudit } from "@/app/api/admin/audit/route";
import {
  DELETE as deleteAdminErrors,
  GET as getAdminErrors,
} from "@/app/api/admin/errors/route";
import { GET as getAdminMetrics } from "@/app/api/admin/metrics/route";
import {
  GET as getAdminPolicies,
  PUT as putAdminPolicies,
} from "@/app/api/admin/policies/route";
import { GET as getAdminUsage } from "@/app/api/admin/usage/route";
import { PATCH as patchAdminUser } from "@/app/api/admin/users/[userId]/route";
import { GET as getAdminUsers } from "@/app/api/admin/users/route";
import { POST as postAuth } from "@/app/api/auth/[...all]/route";
import { POST as postPolicyCheck } from "@/app/api/policies/check/route";
import { GET as getPolicyLimits } from "@/app/api/policies/limits/route";
import { POST as postProxyTicket } from "@/app/api/proxy/ticket/route";
import { recordSanitizedErrorEvent } from "@/lib/admin/audit";
import { resetAuthCacheForTesting } from "@/lib/auth";
import { resetRateLimitersForTesting } from "@/lib/rate-limit";

const REPO_ROOT = resolve(process.cwd(), "../..");
const PG_BIN_DIR = "/usr/lib/postgresql/18/bin";
const INITDB_BIN = join(PG_BIN_DIR, "initdb");
const PG_CTL_BIN = join(PG_BIN_DIR, "pg_ctl");
const PSQL_BIN = "/usr/bin/psql";

const TEST_AUTH_SECRET = "phase7-test-better-auth-secret-32chars-minimum!!";
const TEST_WISP_SECRET = "phase7-test-wisp-ticket-secret-32chars-minimum!!";
const TEST_INTERNAL_KEY = "phase7-test-gateway-internal-key-32chars-minimum";
const ALLOWED_ORIGIN = "http://localhost:3000";

function allocateFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Failed to allocate loopback port"));
        return;
      }
      const { port } = address;
      server.close(() => resolvePort(port));
    });
    server.on("error", reject);
  });
}

function extractCookieHeader(response: Response): string {
  const getSetCookie = (
    response.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  const setCookies = getSetCookie
    ? getSetCookie.call(response.headers)
    : [response.headers.get("set-cookie") ?? ""].filter(Boolean);

  return setCookies
    .map((raw) => raw.split(";")[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
    .join("; ");
}

interface WsInstance {
  once(event: string, listener: (...args: unknown[]) => void): void;
  close(): void;
}

type WsConstructor = new (
  address: string,
  options?: { headers?: Record<string, string> },
) => WsInstance;

describe("Phase 7 Real Integration: Admin Dashboard RBAC, Live Wisp Ban, Policy Enforcement, Metrics & Audit", () => {
  const tempRoot = join(
    tmpdir(),
    `afaq-p7-int-${process.pid}-${Date.now().toString(36)}`,
  );
  const dataDir = join(tempRoot, "data");
  const socketDir = join(tempRoot, "run");
  const logFile = join(tempRoot, "postgres.log");

  let pgStarted = false;
  let gatewayClose: (() => Promise<void>) | undefined;
  let gatewayWsBase = "";
  let WebSocketCtor!: WsConstructor;
  let originalEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    if (!existsSync(INITDB_BIN) || !existsSync(PG_CTL_BIN)) {
      throw new Error(`PostgreSQL 18 binaries not found at ${PG_BIN_DIR}`);
    }

    mkdirSync(socketDir, { recursive: true });
    const pgPort = await allocateFreePort();

    execFileSync(INITDB_BIN, [
      "-D",
      dataDir,
      "-U",
      "afaq_p7",
      "--auth=trust",
      "--encoding=UTF8",
      "--no-instructions",
    ]);

    execFileSync(PG_CTL_BIN, [
      "-D",
      dataDir,
      "-l",
      logFile,
      "-o",
      `-h 127.0.0.1 -p ${pgPort} -k ${socketDir}`,
      "start",
    ]);
    pgStarted = true;

    execFileSync(PSQL_BIN, [
      "-h",
      "127.0.0.1",
      "-p",
      String(pgPort),
      "-U",
      "afaq_p7",
      "-d",
      "postgres",
      "-c",
      "CREATE DATABASE afaq_p7;",
    ]);

    const databaseUrl = `postgresql://afaq_p7@127.0.0.1:${pgPort}/afaq_p7`;

    // Boot real hardened apps/gateway instance
    const gwServerPath = join(REPO_ROOT, "apps/gateway/dist/server.js");
    const gwConfigPath = join(REPO_ROOT, "apps/gateway/dist/config.js");
    if (!existsSync(gwServerPath)) {
      throw new Error(
        `Built gateway not found at ${gwServerPath}. Run pnpm build before pnpm test.`,
      );
    }

    const gatewayRequire = createRequire(
      join(REPO_ROOT, "apps/gateway/package.json"),
    );
    WebSocketCtor = gatewayRequire("ws") as WsConstructor;

    const gwServerMod = (await import(
      pathToFileURL(gwServerPath).href
    )) as {
      createGatewayServer: (config: unknown) => {
        app: { listen(opts: { host: string; port: number }): Promise<string> };
        close(): Promise<void>;
      };
    };
    const gwConfigMod = (await import(
      pathToFileURL(gwConfigPath).href
    )) as {
      loadGatewayConfig: (env: Record<string, string>) => unknown;
    };

    const gatewayRuntime = gwServerMod.createGatewayServer(
      gwConfigMod.loadGatewayConfig({
        GATEWAY_HOST: "127.0.0.1",
        GATEWAY_PORT: "0",
        ALLOWED_ORIGINS: ALLOWED_ORIGIN,
        WISP_TICKET_SECRET: TEST_WISP_SECRET,
        GATEWAY_INTERNAL_KEY: TEST_INTERNAL_KEY,
        LOG_LEVEL: "silent",
      }),
    );
    const gatewayHttpUrl = await gatewayRuntime.app.listen({
      host: "127.0.0.1",
      port: 0,
    });
    gatewayClose = () => gatewayRuntime.close();
    gatewayWsBase = gatewayHttpUrl.replace(/^http/, "ws");

    originalEnv = {
      DATABASE_URL: process.env.DATABASE_URL,
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
      WISP_TICKET_SECRET: process.env.WISP_TICKET_SECRET,
      GATEWAY_INTERNAL_KEY: process.env.GATEWAY_INTERNAL_KEY,
      GATEWAY_INTERNAL_URL: process.env.GATEWAY_INTERNAL_URL,
      GATEWAY_PUBLIC_URL: process.env.GATEWAY_PUBLIC_URL,
      TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    };

    process.env.DATABASE_URL = databaseUrl;
    process.env.BETTER_AUTH_SECRET = TEST_AUTH_SECRET;
    process.env.BETTER_AUTH_URL = ALLOWED_ORIGIN;
    process.env.WISP_TICKET_SECRET = TEST_WISP_SECRET;
    process.env.GATEWAY_INTERNAL_KEY = TEST_INTERNAL_KEY;
    process.env.GATEWAY_INTERNAL_URL = gatewayHttpUrl;
    process.env.GATEWAY_PUBLIC_URL = gatewayWsBase;
    delete process.env.TURNSTILE_SECRET_KEY;

    resetAuthCacheForTesting();
    resetRateLimitersForTesting();
    await runMigrations(databaseUrl);
  });

  afterAll(async () => {
    if (gatewayClose) {
      await gatewayClose();
    }
    await closeSharedDatabase();
    resetAuthCacheForTesting();
    resetRateLimitersForTesting();

    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }

    if (pgStarted) {
      try {
        execFileSync(PG_CTL_BIN, ["-D", dataDir, "-m", "immediate", "stop"]);
      } catch {
        // Ignore teardown stop error
      }
    }
    rmSync(tempRoot, { recursive: true, force: true });
  });

  async function signUpUser(
    name: string,
    email: string,
    password: string,
    ip: string,
  ): Promise<{ id: string; cookie: string }> {
    const res = await postAuth(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": ip,
        },
        body: JSON.stringify({ name, email, password }),
      }),
    );
    expect(res.status).toBe(200);
    const cookie = extractCookieHeader(res);
    const [row] = await getDb()
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    expect(row).toBeDefined();
    return { id: row!.id, cookie };
  }

  it("enforces 401/403 RBAC, disconnects live Wisp WS on admin ban, enforces updated file/QUREO/domain limits immediately, and records live metrics & audit logs", async () => {
    const student = await signUpUser(
      "Regular Student",
      "student.p7@example.com",
      "StudentStrongPass!2026",
      "198.51.100.51",
    );
    const admin = await signUpUser(
      "Platform Admin",
      "admin.p7@example.com",
      "AdminStrongPass!2026",
      "198.51.100.52",
    );

    await getDb()
      .update(users)
      .set({ role: "admin" })
      .where(eq(users.id, admin.id));

    // 1. RBAC Verification: non-admin receives 403 across ALL Admin API endpoints
    const nonAdminCalls = [
      getAdminUsers(
        new Request("http://localhost:3000/api/admin/users", {
          headers: { cookie: student.cookie },
        }),
      ),
      patchAdminUser(
        new Request(`http://localhost:3000/api/admin/users/${student.id}`, {
          method: "PATCH",
          headers: {
            cookie: student.cookie,
            "content-type": "application/json",
          },
          body: JSON.stringify({ action: "ban" }),
        }),
        { params: Promise.resolve({ userId: student.id }) },
      ),
      getAdminMetrics(
        new Request("http://localhost:3000/api/admin/metrics", {
          headers: { cookie: student.cookie },
        }),
      ),
      getAdminUsage(
        new Request("http://localhost:3000/api/admin/usage?days=7", {
          headers: { cookie: student.cookie },
        }),
      ),
      getAdminErrors(
        new Request("http://localhost:3000/api/admin/errors", {
          headers: { cookie: student.cookie },
        }),
      ),
      getAdminPolicies(
        new Request("http://localhost:3000/api/admin/policies", {
          headers: { cookie: student.cookie },
        }),
      ),
      putAdminPolicies(
        new Request("http://localhost:3000/api/admin/policies", {
          method: "PUT",
          headers: {
            cookie: student.cookie,
            "content-type": "application/json",
          },
          body: JSON.stringify({ blockedDomains: ["hack.example"] }),
        }),
      ),
      getAdminAudit(
        new Request("http://localhost:3000/api/admin/audit", {
          headers: { cookie: student.cookie },
        }),
      ),
    ];

    const nonAdminResponses = await Promise.all(nonAdminCalls);
    for (const res of nonAdminResponses) {
      expect(res.status).toBe(403);
    }

    // 2. Student obtains a live Wisp ticket and connects a real WebSocket to apps/gateway
    const ticketRes = await postProxyTicket(
      new Request("http://localhost:3000/api/proxy/ticket", {
        method: "POST",
        headers: {
          cookie: student.cookie,
          "x-forwarded-for": "198.51.100.51",
        },
      }),
    );
    expect(ticketRes.status).toBe(200);
    const { ticket } = (await ticketRes.json()) as { ticket: string };

    const liveWs = new WebSocketCtor(
      `${gatewayWsBase}/wisp/?ticket=${encodeURIComponent(ticket)}`,
      { headers: { origin: ALLOWED_ORIGIN } },
    );
    await new Promise<void>((resolveOpen, rejectOpen) => {
      liveWs.once("open", () => resolveOpen());
      liveWs.once("error", (err) => rejectOpen(err));
    });

    const wsCloseCodePromise = new Promise<number>((resolveClose) => {
      liveWs.once("close", (code) => resolveClose(Number(code)));
    });

    // 3. Admin reads live metrics from apps/gateway via /api/admin/metrics
    const metricsRes = await getAdminMetrics(
      new Request("http://localhost:3000/api/admin/metrics", {
        headers: { cookie: admin.cookie },
      }),
    );
    expect(metricsRes.status).toBe(200);
    const metricsBody = (await metricsRes.json()) as {
      gateway: {
        reachable: boolean;
        probeLatencyMs: number;
        metrics?: {
          connections: { activeWebSockets: number; activeUsers: number };
          runtime: { rssBytes: number; cpuPercent?: number };
        };
      };
      platform: { totalUsers: number };
    };
    expect(metricsBody.gateway.reachable).toBe(true);
    expect(metricsBody.gateway.probeLatencyMs).toBeGreaterThanOrEqual(0);
    expect(metricsBody.gateway.metrics?.connections.activeWebSockets).toBe(1);
    expect(metricsBody.gateway.metrics?.connections.activeUsers).toBe(1);
    expect(metricsBody.gateway.metrics?.runtime.rssBytes).toBeGreaterThan(0);
    expect(metricsBody.platform.totalUsers).toBe(2);

    // 4. Admin bans student -> live Wisp WS closes immediately (4003) & new tickets blocked
    const banRes = await patchAdminUser(
      new Request(`http://localhost:3000/api/admin/users/${student.id}`, {
        method: "PATCH",
        headers: {
          cookie: admin.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "ban", reason: "abuse_detected" }),
      }),
      { params: Promise.resolve({ userId: student.id }) },
    );
    expect(banRes.status).toBe(200);
    const banBody = (await banRes.json()) as {
      banned: boolean;
      gatewaySync: { synced: boolean; terminatedSessions: number };
    };
    expect(banBody.banned).toBe(true);
    expect(banBody.gatewaySync.synced).toBe(true);
    expect(banBody.gatewaySync.terminatedSessions).toBe(1);

    expect(await wsCloseCodePromise).toBe(4003);

    // Student cannot get new Wisp tickets (session deleted -> 401, or banned -> 403)
    const blockedTicketRes = await postProxyTicket(
      new Request("http://localhost:3000/api/proxy/ticket", {
        method: "POST",
        headers: {
          cookie: student.cookie,
          "x-forwarded-for": "198.51.100.51",
        },
      }),
    );
    expect([401, 403]).toContain(blockedTicketRes.status);

    // Old unexpired Wisp ticket is also rejected directly by apps/gateway with 403
    const reconnectStatus = await new Promise<number>((resolveStatus) => {
      const ws = new WebSocketCtor(
        `${gatewayWsBase}/wisp/?ticket=${encodeURIComponent(ticket)}`,
        { headers: { origin: ALLOWED_ORIGIN } },
      );
      ws.once("unexpected-response", (_req, res) => {
        resolveStatus((res as { statusCode?: number }).statusCode ?? 0);
      });
    });
    expect(reconnectStatus).toBe(403);

    // 5. Admin unbans student and student signs back in
    const unbanRes = await patchAdminUser(
      new Request(`http://localhost:3000/api/admin/users/${student.id}`, {
        method: "PATCH",
        headers: {
          cookie: admin.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "unban" }),
      }),
      { params: Promise.resolve({ userId: student.id }) },
    );
    expect(unbanRes.status).toBe(200);

    const signInAgainRes = await postAuth(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.53",
        },
        body: JSON.stringify({
          email: "student.p7@example.com",
          password: "StudentStrongPass!2026",
        }),
      }),
    );
    expect(signInAgainRes.status).toBe(200);
    const freshStudentCookie = extractCookieHeader(signInAgainRes);

    // 6. Admin updates Global Policies (maxTransferMb = 5, dailyQureoRequests = 2, blockedDomains)
    const policyRes = await putAdminPolicies(
      new Request("http://localhost:3000/api/admin/policies", {
        method: "PUT",
        headers: {
          cookie: admin.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          limits: {
            maxConcurrentWs: 2,
            maxConcurrentStreams: 16,
            dailyProxyMb: 200,
            maxTransferMb: 5,
            dailyQureoRequests: 2,
          },
          blockedDomains: ["blocked-policy.example"],
        }),
      }),
    );
    expect(policyRes.status).toBe(200);
    expect(await policyRes.json()).toMatchObject({
      status: "ok",
      gatewaySync: { synced: true, blockedDomainsCount: 1 },
    });

    // Verify /api/policies/limits reflects new caps immediately
    const limitsRes = await getPolicyLimits(
      new Request("http://localhost:3000/api/policies/limits", {
        headers: { cookie: freshStudentCookie },
      }),
    );
    expect(limitsRes.status).toBe(200);
    expect(await limitsRes.json()).toMatchObject({
      limits: { maxTransferMb: 5, dailyQureoRequests: 2, dailyProxyMb: 200 },
    });

    // File Transfer over 5 MB MUST be rejected immediately with 413
    const oversizedTransfer = await postPolicyCheck(
      new Request("http://localhost:3000/api/policies/check", {
        method: "POST",
        headers: {
          cookie: freshStudentCookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "file_transfer",
          fileSizeBytes: 6 * 1024 * 1024,
        }),
      }),
    );
    expect(oversizedTransfer.status).toBe(413);
    expect(await oversizedTransfer.json()).toMatchObject({
      allowed: false,
      error: "file_size_limit_exceeded",
      maxTransferMb: 5,
    });

    // File Transfer within 5 MB succeeds (200)
    const okTransfer = await postPolicyCheck(
      new Request("http://localhost:3000/api/policies/check", {
        method: "POST",
        headers: {
          cookie: freshStudentCookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "file_transfer",
          fileSizeBytes: 4 * 1024 * 1024,
        }),
      }),
    );
    expect(okTransfer.status).toBe(200);

    // QUREO daily quota = 2: first 2 succeed, 3rd MUST be rejected with 429
    for (let i = 1; i <= 2; i += 1) {
      const qRes = await postPolicyCheck(
        new Request("http://localhost:3000/api/policies/check", {
          method: "POST",
          headers: {
            cookie: freshStudentCookie,
            "content-type": "application/json",
          },
          body: JSON.stringify({ kind: "qureo_request", consume: true }),
        }),
      );
      expect(qRes.status).toBe(200);
    }

    const qExceeded = await postPolicyCheck(
      new Request("http://localhost:3000/api/policies/check", {
        method: "POST",
        headers: {
          cookie: freshStudentCookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ kind: "qureo_request", consume: true }),
      }),
    );
    expect(qExceeded.status).toBe(429);
    expect(await qExceeded.json()).toMatchObject({
      allowed: false,
      error: "qureo_daily_quota_exceeded",
      used: 2,
      limit: 2,
    });

    // Blocked domain check rejects subdomain with 403
    const domainBlocked = await postPolicyCheck(
      new Request("http://localhost:3000/api/policies/check", {
        method: "POST",
        headers: {
          cookie: freshStudentCookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "proxy_domain",
          hostname: "sub.blocked-policy.example",
        }),
      }),
    );
    expect(domainBlocked.status).toBe(403);

    // 7. Usage aggregates reflect proxySessions & qureoRequests cleanly (zero URLs)
    const usageRes = await getAdminUsage(
      new Request("http://localhost:3000/api/admin/usage?days=7", {
        headers: { cookie: admin.cookie },
      }),
    );
    expect(usageRes.status).toBe(200);
    const usageBody = (await usageRes.json()) as {
      totals: { proxySessionsCount: number; qureoRequestsCount: number };
    };
    expect(usageBody.totals.proxySessionsCount).toBeGreaterThanOrEqual(1);
    expect(usageBody.totals.qureoRequestsCount).toBe(2);

    // 8. Sanitized Error Events & Purge
    await recordSanitizedErrorEvent({
      source: "gateway",
      errorCode: "WISP_CONNECT_TIMEOUT",
      message:
        "Timeout contacting https://secret-student-site.edu/private?token=leak123 for student.p7@example.com",
    });

    const errorsRes = await getAdminErrors(
      new Request("http://localhost:3000/api/admin/errors?source=gateway", {
        headers: { cookie: admin.cookie },
      }),
    );
    expect(errorsRes.status).toBe(200);
    const errorsBody = (await errorsRes.json()) as {
      events: Array<{ errorCode: string; sanitizedMessage: string }>;
    };
    expect(errorsBody.events.length).toBe(1);
    expect(errorsBody.events[0]!.sanitizedMessage).not.toContain(
      "secret-student-site.edu",
    );
    expect(errorsBody.events[0]!.sanitizedMessage).not.toContain("leak123");
    expect(errorsBody.events[0]!.sanitizedMessage).not.toContain(
      "student.p7@example.com",
    );

    const purgeRes = await deleteAdminErrors(
      new Request("http://localhost:3000/api/admin/errors?mode=all", {
        method: "DELETE",
        headers: { cookie: admin.cookie },
      }),
    );
    expect(purgeRes.status).toBe(200);

    // 9. Audit Log accurately captures every administrative action
    const auditRes = await getAdminAudit(
      new Request("http://localhost:3000/api/admin/audit?limit=20", {
        headers: { cookie: admin.cookie },
      }),
    );
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as {
      logs: Array<{ action: string; adminEmail: string | null }>;
    };
    const recordedActions = auditBody.logs.map((entry) => entry.action);
    expect(recordedActions).toContain("user.banned");
    expect(recordedActions).toContain("user.unbanned");
    expect(recordedActions).toContain("policies.updated");
    expect(recordedActions).toContain("errors.purged_all");
    expect(auditBody.logs.every((entry) => entry.adminEmail === "admin.p7@example.com")).toBe(
      true,
    );
  });
});
