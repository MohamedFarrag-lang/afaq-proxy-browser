import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer as createNetServer, connect as netConnect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

const REPO_ROOT = resolve(__dirname, "../..");
const PG_BIN_DIR = "/usr/lib/postgresql/18/bin";
const INITDB_BIN = join(PG_BIN_DIR, "initdb");
const PG_CTL_BIN = join(PG_BIN_DIR, "pg_ctl");
const PSQL_BIN = "/usr/bin/psql";

const E2E_AUTH_SECRET = "e2e-phase7-better-auth-secret-32chars-minimum!!!";
const E2E_WISP_SECRET = "e2e-phase7-wisp-ticket-secret-32chars-minimum!!!";
const E2E_INTERNAL_KEY = "e2e-phase7-internal-gateway-key-32chars-minimum!";

function allocateFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createNetServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to allocate free loopback port"));
        return;
      }
      const { port } = addr;
      server.close(() => resolvePort(port));
    });
    server.on("error", reject);
  });
}

async function waitForTcpPort(port: number, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const open = await new Promise<boolean>((resolveOpen) => {
      const socket = netConnect({ host: "127.0.0.1", port }, () => {
        socket.end();
        resolveOpen(true);
      });
      socket.once("error", () => {
        socket.destroy();
        resolveOpen(false);
      });
    });
    if (open) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for 127.0.0.1:${port}`);
}

interface WsInstance {
  once(event: string, listener: (...args: unknown[]) => void): void;
  close(): void;
}

type WsConstructor = new (
  address: string,
  options?: { headers?: Record<string, string> },
) => WsInstance;

test.describe("Phase 7 Verification Gate: Admin Dashboard RBAC, Live Ban, Policy Sync, Telemetry, Audit & Tab A11", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  const tempRoot = join(
    tmpdir(),
    `afaq-e2e-p7-${process.pid}-${Date.now().toString(36)}`,
  );
  const pgDataDir = join(tempRoot, "pgdata");
  const pgSocketDir = join(tempRoot, "pgrun");
  const pgLogFile = join(tempRoot, "postgres.log");

  let pgStarted = false;
  let gatewayClose: (() => Promise<void>) | undefined;
  let nextProcess: ChildProcess | undefined;
  let webBaseUrl = "";
  let gatewayWsBase = "";
  let databaseUrl = "";
  let pgPort = 0;
  let WebSocketCtor!: WsConstructor;

  test.beforeAll(async ({}, workerInfo) => {
    // Run full heavy multi-process Phase 7 E2E suite once cleanly on tablet-tab-a11 project
    if (workerInfo.project.name !== "tablet-tab-a11") return;

    if (!existsSync(INITDB_BIN) || !existsSync(PG_CTL_BIN)) {
      throw new Error(`PostgreSQL 18 binaries not found at ${PG_BIN_DIR}`);
    }

    mkdirSync(pgSocketDir, { recursive: true });
    const [allocatedPgPort, nextPort, gwPort] = await Promise.all([
      allocateFreePort(),
      allocateFreePort(),
      allocateFreePort(),
    ]);
    pgPort = allocatedPgPort;
    webBaseUrl = `http://127.0.0.1:${nextPort}`;

    // 1. Start isolated PostgreSQL 18 + Drizzle SQL migrations
    execFileSync(INITDB_BIN, [
      "-D",
      pgDataDir,
      "-U",
      "afaq_p7_e2e",
      "--auth=trust",
      "--encoding=UTF8",
      "--no-instructions",
    ]);
    execFileSync(PG_CTL_BIN, [
      "-D",
      pgDataDir,
      "-l",
      pgLogFile,
      "-o",
      `-h 127.0.0.1 -p ${pgPort} -k ${pgSocketDir}`,
      "start",
    ]);
    pgStarted = true;

    execFileSync(PSQL_BIN, [
      "-h",
      "127.0.0.1",
      "-p",
      String(pgPort),
      "-U",
      "afaq_p7_e2e",
      "-d",
      "postgres",
      "-c",
      "CREATE DATABASE afaq_p7_e2e;",
    ]);

    databaseUrl = `postgresql://afaq_p7_e2e@127.0.0.1:${pgPort}/afaq_p7_e2e`;
    const dbMod = (await import(
      pathToFileURL(join(REPO_ROOT, "packages/db/dist/index.js")).href
    )) as { runMigrations(url: string): Promise<void> };
    await dbMod.runMigrations(databaseUrl);

    // 2. Start real hardened apps/gateway
    const gatewayRequire = createRequire(
      join(REPO_ROOT, "apps/gateway/package.json"),
    );
    WebSocketCtor = gatewayRequire("ws") as WsConstructor;

    const gwServerMod = (await import(
      pathToFileURL(join(REPO_ROOT, "apps/gateway/dist/server.js")).href
    )) as {
      createGatewayServer(config: unknown): {
        app: { listen(opts: { host: string; port: number }): Promise<string> };
        close(): Promise<void>;
      };
    };
    const gwConfigMod = (await import(
      pathToFileURL(join(REPO_ROOT, "apps/gateway/dist/config.js")).href
    )) as { loadGatewayConfig(env: Record<string, string>): unknown };

    const gwRuntime = gwServerMod.createGatewayServer(
      gwConfigMod.loadGatewayConfig({
        GATEWAY_HOST: "127.0.0.1",
        GATEWAY_PORT: String(gwPort),
        ALLOWED_ORIGINS: webBaseUrl,
        WISP_TICKET_SECRET: E2E_WISP_SECRET,
        GATEWAY_INTERNAL_KEY: E2E_INTERNAL_KEY,
        LOG_LEVEL: "silent",
      }),
    );
    const gatewayHttpUrl = await gwRuntime.app.listen({
      host: "127.0.0.1",
      port: gwPort,
    });
    gatewayClose = () => gwRuntime.close();
    gatewayWsBase = gatewayHttpUrl.replace(/^http/, "ws");

    // 3. Start built Next.js server wired to isolated PG + real Gateway
    const nextBin = join(REPO_ROOT, "apps/web/node_modules/.bin/next");
    nextProcess = spawn(
      nextBin,
      ["start", "-H", "127.0.0.1", "-p", String(nextPort)],
      {
        cwd: join(REPO_ROOT, "apps/web"),
        env: {
          ...process.env,
          NODE_ENV: "production",
          DATABASE_URL: databaseUrl,
          BETTER_AUTH_SECRET: E2E_AUTH_SECRET,
          BETTER_AUTH_URL: webBaseUrl,
          NEXT_PUBLIC_APP_URL: webBaseUrl,
          WISP_TICKET_SECRET: E2E_WISP_SECRET,
          GATEWAY_INTERNAL_KEY: E2E_INTERNAL_KEY,
          GATEWAY_INTERNAL_URL: gatewayHttpUrl,
          GATEWAY_PUBLIC_URL: gatewayWsBase,
          NEXT_PUBLIC_GATEWAY_URL: gatewayWsBase,
        },
        stdio: "ignore",
      },
    );

    await waitForTcpPort(nextPort, 30_000);
  });

  test.afterAll(async () => {
    if (nextProcess && !nextProcess.killed) {
      nextProcess.kill("SIGTERM");
    }
    if (gatewayClose) {
      await gatewayClose();
    }
    if (pgStarted) {
      try {
        execFileSync(PG_CTL_BIN, ["-D", pgDataDir, "-m", "immediate", "stop"]);
      } catch {
        // Ignore teardown stop error
      }
    }
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("enforces 403 RBAC, executes live Wisp ban, enforces updated file/QUREO limits, renders live metrics & audit log, and passes Galaxy Tab A11 layout checks", async ({
    browser,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "tablet-tab-a11",
      "Full multi-process Phase 7 Admin E2E runs on tablet-tab-a11 project",
    );

    // Context A: Regular Student
    const studentCtx = await browser.newContext({
      viewport: { width: 800, height: 1340 },
      hasTouch: true,
    });
    const studentPage = await studentCtx.newPage();

    // Context B: Platform Admin
    const adminCtx = await browser.newContext({
      viewport: { width: 800, height: 1340 },
      hasTouch: true,
    });
    const adminPage = await adminCtx.newPage();

    try {
      // 1. Register Student via real /ar/auth UI
      await studentPage.goto(`${webBaseUrl}/ar/auth`);
      await studentPage.getByTestId("tab-sign-up").click();
      await studentPage.locator("#auth-name").fill("طالب تجريبي");
      await studentPage.locator("#auth-email").fill("student.e2e@example.com");
      await studentPage
        .locator("#auth-password")
        .fill("StudentE2EPassword!2026");
      await studentPage.getByTestId("auth-submit-btn").click();
      await expect(studentPage.getByTestId("auth-signout-btn")).toBeVisible({
        timeout: 15_000,
      });

      // Non-admin visiting /ar/admin MUST see 403 Forbidden guard AND API returns 403
      await studentPage.goto(`${webBaseUrl}/ar/admin`);
      await expect(
        studentPage.getByTestId("admin-access-denied"),
      ).toBeVisible();

      const nonAdminApiStatus = await studentPage.evaluate(async () => {
        const res = await fetch("/api/admin/users");
        return res.status;
      });
      expect(nonAdminApiStatus).toBe(403);

      // Student requests a real Wisp ticket & opens a live WebSocket to apps/gateway
      const ticketPayload = await studentPage.evaluate(async () => {
        const res = await fetch("/api/proxy/ticket", { method: "POST" });
        return {
          status: res.status,
          body: (await res.json()) as { ticket: string },
        };
      });
      expect(ticketPayload.status).toBe(200);

      const liveStudentWs = new WebSocketCtor(
        `${gatewayWsBase}/wisp/?ticket=${encodeURIComponent(ticketPayload.body.ticket)}`,
        { headers: { origin: webBaseUrl } },
      );
      await new Promise<void>((resolveOpen, rejectOpen) => {
        liveStudentWs.once("open", () => resolveOpen());
        liveStudentWs.once("error", (err) => rejectOpen(err));
      });
      const wsClosedCodePromise = new Promise<number>((resolveClose) => {
        liveStudentWs.once("close", (code) => resolveClose(Number(code)));
      });

      // 2. Register Admin via /ar/auth UI & promote to role='admin' in PostgreSQL
      await adminPage.goto(`${webBaseUrl}/ar/auth`);
      await adminPage.getByTestId("tab-sign-up").click();
      await adminPage.locator("#auth-name").fill("مشرف المنصة");
      await adminPage.locator("#auth-email").fill("admin.e2e@example.com");
      await adminPage
        .locator("#auth-password")
        .fill("AdminE2EPassword!2026");
      await adminPage.getByTestId("auth-submit-btn").click();
      await expect(adminPage.getByTestId("auth-signout-btn")).toBeVisible({
        timeout: 15_000,
      });

      execFileSync(PSQL_BIN, [
        "-h",
        "127.0.0.1",
        "-p",
        String(pgPort),
        "-U",
        "afaq_p7_e2e",
        "-d",
        "afaq_p7_e2e",
        "-c",
        "UPDATE users SET role = 'admin' WHERE email = 'admin.e2e@example.com';",
      ]);

      // Seed one sanitized operational error directly into error_events for Error Monitor check
      execFileSync(PSQL_BIN, [
        "-h",
        "127.0.0.1",
        "-p",
        String(pgPort),
        "-U",
        "afaq_p7_e2e",
        "-d",
        "afaq_p7_e2e",
        "-c",
        "INSERT INTO error_events (id, source, error_code, sanitized_message, stack_hash, occurrences, last_seen_at, expires_at) VALUES ('err_e2e_1', 'gateway', 'WISP_TEST_ERR', 'Upstream socket timed out for [REDACTED_URL]', 'hash_e2e_1', 3, NOW(), NOW() + INTERVAL '7 days');",
      ]);

      // 3. Open /ar/admin as Admin -> verify live telemetry FIRST while student WS is connected
      await adminPage.goto(`${webBaseUrl}/ar/admin`);
      await expect(
        adminPage.getByTestId("admin-dashboard-workspace"),
      ).toBeVisible();

      await adminPage.getByTestId("admin-tab-performance").click();
      await expect(adminPage.getByTestId("gateway-health-badge")).toContainText(
        "متصلة",
      );
      await expect(adminPage.getByTestId("metric-active-ws")).toHaveText("1");
      await expect(adminPage.getByTestId("metric-memory-rss")).toContainText(
        "MB",
      );
      await expect(adminPage.getByTestId("metric-cpu-percent")).toContainText(
        "%",
      );

      // 4. Switch to Users tab -> Ban student -> live WS disconnects (4003) & new tickets fail!
      await adminPage.getByTestId("admin-tab-users").click();
      const studentCard = adminPage.locator(
        "[data-user-email='student.e2e@example.com']",
      );
      await expect(studentCard).toBeVisible();
      const studentCardTestId =
        (await studentCard.getAttribute("data-testid")) ?? "";
      const studentUserId = studentCardTestId.replace("admin-user-card-", "");

      await adminPage
        .getByTestId(`admin-ban-reason-${studentUserId}`)
        .fill("e2e_ban_test");
      await adminPage.getByTestId(`admin-ban-${studentUserId}`).click();
      await expect(
        adminPage.getByTestId(`admin-user-status-${studentUserId}`),
      ).toContainText("محظور");

      // Verify live Wisp WS was terminated immediately with 4003!
      expect(await wsClosedCodePromise).toBe(4003);

      // Verify student can no longer obtain Wisp tickets
      const bannedTicketStatus = await studentPage.evaluate(async () => {
        const res = await fetch("/api/proxy/ticket", { method: "POST" });
        return res.status;
      });
      expect([401, 403]).toContain(bannedTicketStatus);

      // Unban student so they can sign in again and test live policy limits
      await adminPage.getByTestId(`admin-unban-${studentUserId}`).click();
      await expect(
        adminPage.getByTestId(`admin-user-status-${studentUserId}`),
      ).toContainText("نشط");

      await studentPage.goto(`${webBaseUrl}/ar/auth`);
      await studentPage.locator("#auth-email").fill("student.e2e@example.com");
      await studentPage
        .locator("#auth-password")
        .fill("StudentE2EPassword!2026");
      await studentPage.getByTestId("auth-submit-btn").click();
      await expect(studentPage.getByTestId("auth-signout-btn")).toBeVisible({
        timeout: 15_000,
      });

      // 5. Policies tab: lower maxTransferMb=3, dailyQureoRequests=1, block evil-e2e.example
      await adminPage.getByTestId("admin-tab-policies").click();
      await adminPage.getByTestId("policy-input-maxTransferMb").fill("3");
      await adminPage.getByTestId("policy-input-dailyQureoRequests").fill("1");
      await adminPage
        .getByTestId("policy-domain-input")
        .fill("evil-e2e.example");
      await adminPage.getByTestId("policy-domain-add-btn").click();
      await adminPage.getByTestId("policy-save-btn").click();
      await expect(adminPage.getByTestId("gateway-sync-badge")).toContainText(
        "مزامنة",
      );

      // Immediately verify updated limits reject exceeding requests from student
      const policyResults = await studentPage.evaluate(async () => {
        const oversized = await fetch("/api/policies/check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "file_transfer",
            fileSizeBytes: 4 * 1024 * 1024,
          }),
        });
        const q1 = await fetch("/api/policies/check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind: "qureo_request", consume: true }),
        });
        const q2 = await fetch("/api/policies/check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind: "qureo_request", consume: true }),
        });
        const blocked = await fetch("/api/policies/check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "proxy_domain",
            hostname: "evil-e2e.example",
          }),
        });
        return {
          oversizedStatus: oversized.status,
          q1Status: q1.status,
          q2Status: q2.status,
          blockedStatus: blocked.status,
        };
      });
      expect(policyResults.oversizedStatus).toBe(413);
      expect(policyResults.q1Status).toBe(200);
      expect(policyResults.q2Status).toBe(429);
      expect(policyResults.blockedStatus).toBe(403);

      // 6. Usage Stats tab renders aggregated charts without errors
      await adminPage.getByTestId("admin-tab-usage").click();
      await expect(adminPage.getByTestId("chart-proxy-sessions")).toBeVisible();
      await expect(adminPage.getByTestId("chart-proxy-volume")).toBeVisible();
      await expect(
        adminPage.getByTestId("usage-total-sessions"),
      ).not.toHaveText("0");

      // 7. Errors tab renders sanitized error & Purge All clears it
      await adminPage.getByTestId("admin-tab-errors").click();
      await expect(
        adminPage.getByTestId("admin-error-card-err_e2e_1"),
      ).toContainText("WISP_TEST_ERR");
      await adminPage.getByTestId("admin-errors-purge-all").click();
      await expect(
        adminPage.getByTestId("admin-error-card-err_e2e_1"),
      ).toHaveCount(0);

      // 8. Audit Log tab shows all recorded admin actions
      await adminPage.getByTestId("admin-tab-audit").click();
      const auditList = adminPage.getByTestId("admin-audit-list");
      await expect(auditList).toContainText("user.banned");
      await expect(auditList).toContainText("user.unbanned");
      await expect(auditList).toContainText("policies.updated");
      await expect(auditList).toContainText("errors.purged_all");

      // 9. Galaxy Tab A11 + Desktop + Mobile RTL/LTR Zero-Overflow & Touch-Target Audit
      const viewports = [
        { name: "Galaxy Tab A11 Portrait (800x1340)", width: 800, height: 1340 },
        { name: "Galaxy Tab A11 Portrait Scaled (533x893)", width: 533, height: 893 },
        { name: "Galaxy Tab A11 Landscape (1340x800)", width: 1340, height: 800 },
        { name: "Galaxy Tab A11 Landscape Scaled (893x533)", width: 893, height: 533 },
        { name: "Desktop (1280x800)", width: 1280, height: 800 },
        { name: "Mobile (390x844)", width: 390, height: 844 },
      ] as const;

      for (const vp of viewports) {
        await adminPage.setViewportSize({ width: vp.width, height: vp.height });
        for (const route of [`${webBaseUrl}/ar/admin`, `${webBaseUrl}/en/admin`]) {
          await adminPage.goto(route);
          await expect(
            adminPage.getByTestId("admin-dashboard-workspace"),
          ).toBeVisible();

          const overflow = await adminPage.evaluate(() => ({
            docOverflow:
              document.documentElement.scrollWidth >
              document.documentElement.clientWidth + 1,
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          expect(
            overflow.docOverflow,
            `Horizontal overflow on ${vp.name} at ${route} (scrollWidth=${overflow.scrollWidth}, clientWidth=${overflow.clientWidth})`,
          ).toBe(false);
        }
      }

      // Touch target height audit (>= 40px) on Galaxy Tab A11 Portrait
      await adminPage.setViewportSize({ width: 800, height: 1340 });
      await adminPage.goto(`${webBaseUrl}/ar/admin`);
      for (const tabId of [
        "admin-tab-users",
        "admin-tab-performance",
        "admin-tab-usage",
        "admin-tab-errors",
        "admin-tab-policies",
        "admin-tab-audit",
      ]) {
        const box = await adminPage.getByTestId(tabId).boundingBox();
        expect(box, `Missing box for ${tabId}`).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(40);
      }
    } finally {
      await studentCtx.close();
      await adminCtx.close();
    }
  });
});
