import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer, type Server as HttpServer } from "node:http";
import { createServer as createNetServer, connect as netConnect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const REPO_ROOT = resolve(__dirname, "../..");
const PG_BIN_DIR = "/usr/lib/postgresql/18/bin";
const INITDB_BIN = join(PG_BIN_DIR, "initdb");
const PG_CTL_BIN = join(PG_BIN_DIR, "pg_ctl");
const PSQL_BIN = "/usr/bin/psql";

const E2E_AUTH_SECRET = "e2e-phase3-better-auth-secret-32chars-minimum!!!";
const E2E_WISP_SECRET = "e2e-phase3-wisp-ticket-secret-32chars-minimum!!!";
const E2E_INTERNAL_KEY = "e2e-phase3-internal-gateway-key-32chars-minimum!";
const EXPECTED_DOWNLOAD_CONTENT =
  "AFAQ-PROXY-DOWNLOAD-VERIFIED-2026\nIntegrity-Line-2: OK\n";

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

test.describe("Phase 3 Verification Gate: Real Scramjet v2 + Libcurl + Wisp Gateway Proxy Browser E2E", () => {
  test.describe.configure({ mode: "serial", timeout: 90_000 });

  const tempRoot = join(
    tmpdir(),
    `afaq-e2e-p3-${process.pid}-${Date.now().toString(36)}`,
  );
  const pgDataDir = join(tempRoot, "pgdata");
  const pgSocketDir = join(tempRoot, "pgrun");
  const pgLogFile = join(tempRoot, "postgres.log");

  let pgStarted = false;
  let fixtureServer: HttpServer | undefined;
  let gatewayClose: (() => Promise<void>) | undefined;
  let nextProcess: ChildProcess | undefined;

  let webBaseUrl = "";
  let fixturePort = 0;
  let page2Hits = 0;

  test.beforeAll(async () => {
    if (!existsSync(INITDB_BIN) || !existsSync(PG_CTL_BIN)) {
      throw new Error(`PostgreSQL 18 binaries not found at ${PG_BIN_DIR}`);
    }

    mkdirSync(pgSocketDir, { recursive: true });
    const [pgPort, nextPort, gwPort, fixPort] = await Promise.all([
      allocateFreePort(),
      allocateFreePort(),
      allocateFreePort(),
      allocateFreePort(),
    ]);
    fixturePort = fixPort;
    webBaseUrl = `http://127.0.0.1:${nextPort}`;

    // 1. Start isolated PostgreSQL 18 + run real Drizzle SQL migrations
    execFileSync(INITDB_BIN, [
      "-D",
      pgDataDir,
      "-U",
      "afaq_e2e",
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
      "afaq_e2e",
      "-d",
      "postgres",
      "-c",
      "CREATE DATABASE afaq_e2e;",
    ]);

    const databaseUrl = `postgresql://afaq_e2e@127.0.0.1:${pgPort}/afaq_e2e`;
    const dbMod = await import(
      join(REPO_ROOT, "packages/db/dist/index.js")
    );
    await dbMod.runMigrations(databaseUrl);

    // 2. Start local HTTP fixture server serving test HTML pages + downloadable file
    fixtureServer = createHttpServer((req, res) => {
      const pathname = (req.url ?? "/").split("?")[0];
      if (pathname === "/page1") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(`<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Fixture Page One</title></head>
  <body>
    <h1 id="fixture-heading">AFAQ Fixture Page One</h1>
    <a id="link-page2" href="/page2">Go to Page Two</a>
    <a id="link-download" href="/files/sample-notes.txt">Download Notes</a>
  </body>
</html>`);
        return;
      }

      if (pathname === "/page2") {
        page2Hits += 1;
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(`<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Fixture Page Two</title></head>
  <body>
    <h1 id="fixture-heading">AFAQ Fixture Page Two</h1>
    <p id="reload-counter">Hit #${page2Hits}</p>
    <a id="link-page1" href="/page1">Back to Page One</a>
  </body>
</html>`);
        return;
      }

      if (pathname === "/files/sample-notes.txt") {
        const body = Buffer.from(EXPECTED_DOWNLOAD_CONTENT, "utf8");
        res.writeHead(200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": 'attachment; filename="sample-notes.txt"',
          "Content-Length": String(body.byteLength),
          "Cache-Control": "no-store",
        });
        res.end(body);
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    });

    await new Promise<void>((resolveListen) => {
      fixtureServer!.listen(fixturePort, "127.0.0.1", () => resolveListen());
    });

    // 3. Start real hardened apps/gateway Wisp server with isolated test fixture target
    const gatewayConfigMod = await import(
      join(REPO_ROOT, "apps/gateway/dist/config.js")
    );
    const gatewayServerMod = await import(
      join(REPO_ROOT, "apps/gateway/dist/server.js")
    );
    const gwConfig = gatewayConfigMod.loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: String(gwPort),
      ALLOWED_ORIGINS: webBaseUrl,
      WISP_TICKET_SECRET: E2E_WISP_SECRET,
      GATEWAY_INTERNAL_KEY: E2E_INTERNAL_KEY,
      LOG_LEVEL: "silent",
    });
    const gwRuntime = gatewayServerMod.createGatewayServer(gwConfig, {
      isolatedTestTargets: [
        {
          hostname: "fixture.afaq.test",
          port: fixturePort,
          ip: "127.0.0.1",
          family: 4,
        },
      ],
    });
    await gwRuntime.app.listen({ host: "127.0.0.1", port: gwPort });
    gatewayClose = () => gwRuntime.close();

    // 4. Start dedicated Next.js server wired to PostgreSQL 18 + Gateway
    nextProcess = spawn(
      "pnpm",
      ["--filter", "@afaq/web", "exec", "next", "start", "-H", "127.0.0.1", "-p", String(nextPort)],
      {
        cwd: REPO_ROOT,
        stdio: "pipe",
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl,
          BETTER_AUTH_SECRET: E2E_AUTH_SECRET,
          BETTER_AUTH_URL: webBaseUrl,
          WISP_TICKET_SECRET: E2E_WISP_SECRET,
          GATEWAY_PUBLIC_URL: `ws://127.0.0.1:${gwPort}`,
        },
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
    if (fixtureServer) {
      await new Promise<void>((resolveClose) =>
        fixtureServer!.close(() => resolveClose()),
      );
    }
    if (pgStarted) {
      try {
        execFileSync(PG_CTL_BIN, ["-D", pgDataDir, "-m", "immediate", "stop"]);
      } catch {
        // Ignore if already stopped.
      }
    }
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("registers Service Worker, proxies multi-tab navigation, Back/Forward/Reload, persists bookmarks & session in IndexedDB, and verifies proxied file download bytes", async ({
    page,
  }, testInfo) => {
    // Run full multi-service stateful flow once on desktop-chromium
    test.skip(
      testInfo.project.name !== "desktop-chromium",
      "Full stateful proxy stack runs on desktop-chromium project",
    );

    const page1Url = `http://fixture.afaq.test:${fixturePort}/page1`;
    const page2Url = `http://fixture.afaq.test:${fixturePort}/page2`;
    const downloadUrl = `http://fixture.afaq.test:${fixturePort}/files/sample-notes.txt`;

    // 1. Authenticate a real user via /ar/auth backed by PostgreSQL 18
    await page.goto(`${webBaseUrl}/ar/auth`);
    await page.getByTestId("tab-sign-up").click();
    await page.locator("#auth-name").fill("E2E Browser User");
    await page.locator("#auth-email").fill("browser-e2e@example.com");
    await page.locator("#auth-password").fill("StrongBrowserE2E!2026");
    await page.getByTestId("auth-submit-btn").click();
    await expect(page.getByTestId("auth-signout-btn")).toBeVisible({
      timeout: 15_000,
    });

    // 2. Open /ar/browser and verify Service Worker + Scramjet v2 + LibcurlClient become ready
    await page.goto(`${webBaseUrl}/ar/browser`);
    const statusPill = page.getByTestId("engine-status-pill");
    await expect(statusPill).toHaveAttribute("data-sw-active", "true", {
      timeout: 20_000,
    });
    await expect(statusPill).toHaveAttribute("data-engine-status", "ready", {
      timeout: 25_000,
    });

    // Verify SW interception is actively controlling this window
    const swControlled = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      return Boolean(reg?.active && reg.active.scriptURL.endsWith("/sw.js"));
    });
    expect(swControlled).toBe(true);

    // 3. Verify Smart Omnibox blocks javascript: and file: schemes cleanly
    await page.getByTestId("omnibox-input").fill("javascript:alert(1)");
    await page.getByTestId("omnibox-go-btn").click();
    await expect(page.getByTestId("omnibox-alert")).toBeVisible();

    await page.getByTestId("omnibox-input").fill("file:///etc/passwd");
    await page.getByTestId("omnibox-go-btn").click();
    await expect(page.getByTestId("omnibox-alert")).toBeVisible();

    // 4. Navigate Tab 1 to Page 1 via Scramjet + Libcurl + Wisp Gateway
    await page.getByTestId("omnibox-input").fill(page1Url);
    await page.getByTestId("omnibox-go-btn").click();

    const firstTabIframe = page.locator("iframe[data-testid^='proxy-iframe-']").first();
    await expect(
      firstTabIframe.contentFrame().locator("#fixture-heading"),
    ).toHaveText("AFAQ Fixture Page One", { timeout: 20_000 });

    // 5. Navigate Tab 1 to Page 2 and verify heading + hit counter
    await page.getByTestId("omnibox-input").fill(page2Url);
    await page.getByTestId("omnibox-go-btn").click();
    await expect(
      firstTabIframe.contentFrame().locator("#fixture-heading"),
    ).toHaveText("AFAQ Fixture Page Two", { timeout: 20_000 });
    const initialHitText = await firstTabIframe
      .contentFrame()
      .locator("#reload-counter")
      .textContent();
    expect(initialHitText).toMatch(/^Hit #\d+$/);

    // 6. Test Back -> Forward -> Reload on Tab 1
    await page.getByTestId("nav-back-btn").click();
    await expect(
      firstTabIframe.contentFrame().locator("#fixture-heading"),
    ).toHaveText("AFAQ Fixture Page One", { timeout: 20_000 });

    await page.getByTestId("nav-forward-btn").click();
    await expect(
      firstTabIframe.contentFrame().locator("#fixture-heading"),
    ).toHaveText("AFAQ Fixture Page Two", { timeout: 20_000 });

    const beforeReloadHit = await firstTabIframe
      .contentFrame()
      .locator("#reload-counter")
      .textContent();
    await page.getByTestId("nav-reload-btn").click();
    await expect(
      firstTabIframe.contentFrame().locator("#reload-counter"),
    ).not.toHaveText(beforeReloadHit ?? "", { timeout: 20_000 });

    // 7. Save Page 2 to Bookmarks via Star button
    await page.getByTestId("bookmark-star-btn").click();
    await expect(page.getByTestId("bookmark-star-btn")).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // 8. Open Tab 2 and navigate to Page 1 simultaneously
    await page.getByTestId("new-tab-btn").click();
    await expect(page.locator("[data-testid^='browser-tab-']")).toHaveCount(2);

    await page.getByTestId("omnibox-input").fill(page1Url);
    await page.getByTestId("omnibox-go-btn").click();
    const secondTabIframe = page.locator("iframe[data-testid^='proxy-iframe-']").nth(1);
    await expect(
      secondTabIframe.contentFrame().locator("#fixture-heading"),
    ).toHaveText("AFAQ Fixture Page One", { timeout: 20_000 });

    // Wait briefly for debounced IndexedDB session persistence
    await page.waitForTimeout(400);

    // 9. Reload the entire application and verify IndexedDB restores BOTH tabs & saved bookmark
    await page.reload();
    await expect(page.getByTestId("engine-status-pill")).toHaveAttribute(
      "data-engine-status",
      "ready",
      { timeout: 25_000 },
    );
    await expect(page.locator("[data-testid^='browser-tab-']")).toHaveCount(2);

    await page.getByTestId("toggle-bookmarks-btn").click();
    await expect(page.getByTestId("bookmarks-list")).toContainText(page2Url);
    await page.getByTestId("close-bookmarks-drawer").click();

    // 10. Download a real file through Scramjet proxy and verify exact file bytes
    const downloadPromise = page.waitForEvent("download", { timeout: 20_000 });
    await page.getByTestId("omnibox-input").fill(downloadUrl);
    await page.getByTestId("omnibox-go-btn").click();

    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("sample-notes.txt");
    const savedPath = join(tempRoot, "downloaded-sample-notes.txt");
    await download.saveAs(savedPath);
    const downloadedBytes = readFileSync(savedPath, "utf8");
    expect(downloadedBytes).toBe(EXPECTED_DOWNLOAD_CONTENT);

    // Verify completed download appears in Downloads Manager
    await page.getByTestId("toggle-downloads-btn").click();
    await expect(page.getByTestId("downloads-list")).toContainText(
      "sample-notes.txt",
    );
    await expect(page.getByTestId("download-item-completed")).toBeVisible();
  });

  test("registers and signs in with a 5-digit numeric username/PIN (including Arabic keypad digits) and boots proxy browser", async ({
    page,
  }) => {
    const code = "30405";
    const pin = "70809";
    const arabicCode = "٣٠٤٠٥";
    const arabicPin = "٧٠٨٠٩";

    // 1. Register strictly 5-digit user via Auth UI
    await page.goto(`${webBaseUrl}/ar/auth`);
    await page.getByTestId("tab-sign-up").click();
    await page.locator("#auth-name").fill("طالب خمس أرقام");
    await page.locator("#auth-email").fill(code);
    await page.locator("#auth-password").fill(pin);
    await page.getByTestId("auth-submit-btn").click();

    await expect(page.getByTestId("auth-signout-btn")).toBeVisible({
      timeout: 15_000,
    });
    // UI must display the clean 5-digit code (not the internal @afaq.local suffix)
    await expect(page.locator("main")).toContainText(code);
    await expect(page.locator("main")).not.toContainText(`${code}@afaq.local`);

    // 2. Sign out and sign back in using Arabic-Indic numerals (Galaxy Tab A11 Arabic keypad)
    await page.getByTestId("auth-signout-btn").click();
    await expect(page.getByTestId("auth-submit-btn")).toBeVisible({
      timeout: 15_000,
    });

    await page.locator("#auth-email").fill(arabicCode);
    await page.locator("#auth-password").fill(arabicPin);
    await page.getByTestId("auth-submit-btn").click();

    await expect(page.getByTestId("auth-open-browser-link")).toBeVisible({
      timeout: 15_000,
    });

    // 3. One-tap into Proxy Browser and confirm Scramjet v2 + Wisp ticket reaches ready state
    await page.getByTestId("auth-open-browser-link").click();
    await expect(page).toHaveURL(/\/ar\/browser/);
    await expect(page.getByTestId("engine-status-pill")).toHaveAttribute(
      "data-engine-status",
      "ready",
      { timeout: 25_000 },
    );
  });
});
