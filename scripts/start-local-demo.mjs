#!/usr/bin/env node
/**
 * One-command local launcher for trying Afaq locally with zero manual setup.
 * - Starts a local persistent PostgreSQL 18 cluster in .local-dev/pgdata (unless DATABASE_URL is set)
 * - Runs Drizzle SQL migrations
 * - Starts apps/gateway (Wisp) on 127.0.0.1:4000 and apps/web (Next.js) on 127.0.0.1:3000
 * - Seeds ready-to-test Demo Admin & Demo Student accounts on first launch
 *
 * Usage:
 *   pnpm run start:local
 *   node scripts/start-local-demo.mjs --smoke-test
 */
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createNetServer, connect as netConnect } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const LOCAL_DEV_DIR = join(REPO_ROOT, ".local-dev");
const PG_BIN_DIR = "/usr/lib/postgresql/18/bin";
const INITDB_BIN = join(PG_BIN_DIR, "initdb");
const PG_CTL_BIN = join(PG_BIN_DIR, "pg_ctl");
const PSQL_BIN = "/usr/bin/psql";

const SMOKE_TEST = process.argv.includes("--smoke-test");

const DEMO_ADMIN = {
  code: "10001",
  name: "مشرف أفق (10001)",
  email: "10001@afaq.local",
  password: "55001",
};

const DEMO_STUDENT = {
  code: "20002",
  name: "طالب أفق (20002)",
  email: "20002@afaq.local",
  password: "55002",
};

function allocateFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createNetServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to allocate port"));
        return;
      }
      const { port } = addr;
      srv.close(() => resolvePort(port));
    });
    srv.on("error", reject);
  });
}

async function waitForTcpPort(port, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const open = await new Promise((res) => {
      const s = netConnect({ host: "127.0.0.1", port }, () => {
        s.end();
        res(true);
      });
      s.once("error", () => {
        s.destroy();
        res(false);
      });
    });
    if (open) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for 127.0.0.1:${port}`);
}

function loadOrCreateLocalSecrets() {
  mkdirSync(LOCAL_DEV_DIR, { recursive: true });
  const secretsPath = join(LOCAL_DEV_DIR, "dev-secrets.json");
  if (existsSync(secretsPath)) {
    return JSON.parse(readFileSync(secretsPath, "utf8"));
  }
  const generated = {
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    WISP_TICKET_SECRET: randomBytes(32).toString("hex"),
    GATEWAY_INTERNAL_KEY: randomBytes(32).toString("hex"),
  };
  writeFileSync(secretsPath, JSON.stringify(generated, null, 2), { mode: 0o600 });
  return generated;
}

async function seedDemoAccount(webBaseUrl, user) {
  const res = await fetch(`${webBaseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: webBaseUrl,
    },
    body: JSON.stringify({
      name: user.name,
      email: user.email,
      password: user.password,
    }),
  });
  return res.status;
}

async function main() {
  const nextBuildId = join(REPO_ROOT, "apps/web/.next/BUILD_ID");
  const gatewayDist = join(REPO_ROOT, "apps/gateway/dist/index.js");
  if (!existsSync(nextBuildId) || !existsSync(gatewayDist)) {
    console.error("Build artifacts missing. Please run `pnpm build` first.");
    process.exit(1);
  }

  const secrets = loadOrCreateLocalSecrets();
  const webPort = SMOKE_TEST
    ? await allocateFreePort()
    : Number(process.env.LOCAL_WEB_PORT ?? "3000");
  const gwPort = SMOKE_TEST
    ? await allocateFreePort()
    : Number(process.env.LOCAL_GATEWAY_PORT ?? "4000");
  const pgPort = SMOKE_TEST
    ? await allocateFreePort()
    : Number(process.env.LOCAL_PG_PORT ?? "5439");

  const pgBaseDir = SMOKE_TEST
    ? join(LOCAL_DEV_DIR, `smoke-pg-${process.pid}`)
    : join(LOCAL_DEV_DIR, "pg");
  const pgDataDir = join(pgBaseDir, "data");
  const pgSocketDir = join(pgBaseDir, "run");
  const pgLogFile = join(pgBaseDir, "postgres.log");

  let startedLocalPg = false;
  let databaseUrl = process.env.DATABASE_URL?.trim() || "";

  if (!databaseUrl) {
    if (!existsSync(INITDB_BIN) || !existsSync(PG_CTL_BIN)) {
      console.error(
        `Local PostgreSQL 18 not found at ${PG_BIN_DIR}. Provide DATABASE_URL in .env to connect to an external/Neon PostgreSQL instance.`,
      );
      process.exit(1);
    }

    mkdirSync(pgSocketDir, { recursive: true });
    const firstInit = !existsSync(join(pgDataDir, "PG_VERSION"));
    if (firstInit) {
      execFileSync(INITDB_BIN, [
        "-D",
        pgDataDir,
        "-U",
        "afaq_local",
        "--auth=trust",
        "--encoding=UTF8",
        "--no-instructions",
      ]);
    }

    // Start local Postgres cluster (ignore if already running on non-smoke path)
    let alreadyRunning = false;
    try {
      execFileSync(PG_CTL_BIN, ["-D", pgDataDir, "status"], { stdio: "ignore" });
      alreadyRunning = true;
    } catch {
      alreadyRunning = false;
    }

    if (!alreadyRunning) {
      execFileSync(PG_CTL_BIN, [
        "-D",
        pgDataDir,
        "-l",
        pgLogFile,
        "-o",
        `-h 127.0.0.1 -p ${pgPort} -k ${pgSocketDir}`,
        "start",
      ]);
      startedLocalPg = true;
    }

    if (firstInit) {
      execFileSync(PSQL_BIN, [
        "-h",
        "127.0.0.1",
        "-p",
        String(pgPort),
        "-U",
        "afaq_local",
        "-d",
        "postgres",
        "-c",
        "CREATE DATABASE afaq_local;",
      ]);
    }

    databaseUrl = `postgresql://afaq_local@127.0.0.1:${pgPort}/afaq_local`;
  }

  // Run Drizzle SQL migrations cleanly
  const dbMod = await import(
    pathToFileURL(join(REPO_ROOT, "packages/db/dist/index.js")).href
  );
  await dbMod.runMigrations(databaseUrl);

  const webBaseUrl = `http://127.0.0.1:${webPort}`;
  const gatewayHttpUrl = `http://127.0.0.1:${gwPort}`;
  const gatewayWsUrl = `ws://127.0.0.1:${gwPort}`;

  const allowedOrigins = [
    webBaseUrl,
    `http://localhost:${webPort}`,
  ].join(",");

  const sharedEnv = {
    ...process.env,
    NODE_ENV: "production",
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || secrets.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: webBaseUrl,
    NEXT_PUBLIC_APP_URL: webBaseUrl,
    WISP_TICKET_SECRET: process.env.WISP_TICKET_SECRET || secrets.WISP_TICKET_SECRET,
    GATEWAY_INTERNAL_KEY:
      process.env.GATEWAY_INTERNAL_KEY || secrets.GATEWAY_INTERNAL_KEY,
    GATEWAY_INTERNAL_URL: gatewayHttpUrl,
    GATEWAY_PUBLIC_URL: gatewayWsUrl,
    NEXT_PUBLIC_GATEWAY_URL: gatewayWsUrl,
    GATEWAY_HOST: "127.0.0.1",
    GATEWAY_PORT: String(gwPort),
    ALLOWED_ORIGINS: allowedOrigins,
    LOG_LEVEL: SMOKE_TEST ? "silent" : "info",
  };

  // Start apps/gateway
  const gatewayProc = spawn(process.execPath, [gatewayDist], {
    cwd: join(REPO_ROOT, "apps/gateway"),
    env: sharedEnv,
    stdio: SMOKE_TEST ? "ignore" : "inherit",
  });

  // Start apps/web (Next.js production server)
  const nextBin = join(REPO_ROOT, "apps/web/node_modules/.bin/next");
  const webProc = spawn(
    nextBin,
    ["start", "-H", "127.0.0.1", "-p", String(webPort)],
    {
      cwd: join(REPO_ROOT, "apps/web"),
      env: sharedEnv,
      stdio: SMOKE_TEST ? "ignore" : "inherit",
    },
  );

  let shuttingDown = false;
  async function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    if (!webProc.killed) webProc.kill("SIGTERM");
    if (!gatewayProc.killed) gatewayProc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
    if (startedLocalPg) {
      try {
        execFileSync(PG_CTL_BIN, ["-D", pgDataDir, "-m", "fast", "stop"], {
          stdio: "ignore",
        });
      } catch {
        // Ignore stop error
      }
    }
    if (SMOKE_TEST) {
      const { rmSync } = await import("node:fs");
      rmSync(pgBaseDir, { recursive: true, force: true });
    }
    process.exit(code);
  }

  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));

  await Promise.all([waitForTcpPort(gwPort), waitForTcpPort(webPort)]);

  // Seed Demo Admin & Demo Student accounts idempotently
  await seedDemoAccount(webBaseUrl, DEMO_ADMIN);
  await seedDemoAccount(webBaseUrl, DEMO_STUDENT);

  // Promote demo admin in PostgreSQL
  if (existsSync(PSQL_BIN) && databaseUrl.includes("127.0.0.1")) {
    execFileSync(PSQL_BIN, [
      databaseUrl,
      "-c",
      `UPDATE users SET role = 'admin' WHERE email = '${DEMO_ADMIN.email}';`,
    ], { stdio: "ignore" });
  }

  if (SMOKE_TEST) {
    try {
      const healthRes = await fetch(`${webBaseUrl}/api/health`);
      if (healthRes.status !== 200) {
        throw new Error(`Health failed: ${healthRes.status}`);
      }

      const signInRes = await fetch(`${webBaseUrl}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: webBaseUrl,
        },
        body: JSON.stringify({
          email: DEMO_ADMIN.email,
          password: DEMO_ADMIN.password,
        }),
      });
      if (signInRes.status !== 200) {
        throw new Error(
          `Demo Admin sign-in failed: ${signInRes.status} ${await signInRes.text()}`,
        );
      }
      const setCookies = signInRes.headers.getSetCookie?.() ?? [
        signInRes.headers.get("set-cookie") ?? "",
      ];
      const cookieHeader = setCookies
        .map((c) => c.split(";")[0]?.trim())
        .filter(Boolean)
        .join("; ");

      const metricsRes = await fetch(`${webBaseUrl}/api/admin/metrics`, {
        headers: { cookie: cookieHeader },
      });
      if (metricsRes.status !== 200) {
        throw new Error(`Admin metrics failed: ${metricsRes.status}`);
      }
      const metricsJson = await metricsRes.json();
      if (!metricsJson.gateway?.reachable) {
        throw new Error("Local gateway not reachable from local web app");
      }

      // Also verify 5-digit Student account signs in and receives 403 on /api/admin/metrics
      const studentSignInRes = await fetch(
        `${webBaseUrl}/api/auth/sign-in/email`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: webBaseUrl,
          },
          body: JSON.stringify({
            email: DEMO_STUDENT.email,
            password: DEMO_STUDENT.password,
          }),
        },
      );
      if (studentSignInRes.status !== 200) {
        throw new Error(
          `Demo Student sign-in failed: ${studentSignInRes.status}`,
        );
      }
      const studentCookies = (
        studentSignInRes.headers.getSetCookie?.() ?? [
          studentSignInRes.headers.get("set-cookie") ?? "",
        ]
      )
        .map((c) => c.split(";")[0]?.trim())
        .filter(Boolean)
        .join("; ");
      const studentAdminRes = await fetch(`${webBaseUrl}/api/admin/metrics`, {
        headers: { cookie: studentCookies },
      });
      if (studentAdminRes.status !== 403) {
        throw new Error(
          `Expected 403 for Demo Student on /api/admin/metrics, got ${studentAdminRes.status}`,
        );
      }

      console.log(
        `Local demo smoke-test PASSED (web=${webBaseUrl}, gateway=${gatewayHttpUrl}, admin=${DEMO_ADMIN.code}, student=${DEMO_STUDENT.code}, users=${metricsJson.platform.totalUsers}, gatewayOnline=true).`,
      );
      await shutdown(0);
    } catch (err) {
      console.error("Local demo smoke-test FAILED:", err);
      await shutdown(1);
    }
    return;
  }

  console.log("\n==============================================================");
  console.log("  Afaq (أفق) Local Platform is RUNNING!");
  console.log("==============================================================");
  console.log(`  App (Arabic RTL):  ${webBaseUrl}/ar`);
  console.log(`  Proxy Browser:     ${webBaseUrl}/ar/browser`);
  console.log(`  Settings:          ${webBaseUrl}/ar/settings`);
  console.log(`  Admin Dashboard:   ${webBaseUrl}/ar/admin`);
  console.log(`  Wisp Gateway:      ${gatewayWsUrl}`);
  console.log("--------------------------------------------------------------");
  console.log(`  Demo Admin:   ${DEMO_ADMIN.code}  /  ${DEMO_ADMIN.password}`);
  console.log(`  Demo Student: ${DEMO_STUDENT.code}  /  ${DEMO_STUDENT.password}`);
  console.log("--------------------------------------------------------------");
  console.log("  Galaxy Tab A11 USB Test Tip:");
  console.log(`    adb reverse tcp:${webPort} tcp:${webPort} && adb reverse tcp:${gwPort} tcp:${gwPort}`);
  console.log(`    Then open http://localhost:${webPort}/ar on Tab A11 Chrome`);
  console.log("  Press Ctrl+C to stop Web, Gateway, and local PostgreSQL cleanly.");
  console.log("==============================================================\n");
}

main().catch((err) => {
  console.error("Failed to start local Afaq demo:", err);
  process.exit(1);
});
