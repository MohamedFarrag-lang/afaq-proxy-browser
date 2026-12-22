import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  accounts,
  closeSharedDatabase,
  eq,
  getDb,
  runMigrations,
  users,
} from "@afaq/db";
import { verifyWispTicket } from "@afaq/shared";
import { GET as getAdminStatus } from "@/app/api/admin/status/route";
import { POST as postAuth } from "@/app/api/auth/[...all]/route";
import { POST as postProxyTicket } from "@/app/api/proxy/ticket/route";
import { resetAuthCacheForTesting } from "@/lib/auth";
import { resetRateLimitersForTesting } from "@/lib/rate-limit";

const PG_BIN_DIR = "/usr/lib/postgresql/18/bin";
const INITDB_BIN = join(PG_BIN_DIR, "initdb");
const PG_CTL_BIN = join(PG_BIN_DIR, "pg_ctl");
const PSQL_BIN = "/usr/bin/psql";

const TEST_AUTH_SECRET = "phase1-test-better-auth-secret-32chars-minimum!!";
const TEST_WISP_SECRET = "phase1-test-wisp-ticket-secret-32chars-minimum!!";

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

function collectRawSetCookies(response: Response): string[] {
  const getSetCookie = (
    response.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  return getSetCookie
    ? getSetCookie.call(response.headers)
    : [response.headers.get("set-cookie") ?? ""].filter(Boolean);
}

describe("Phase 1 Real PostgreSQL Integration: Auth, RBAC, Wisp Tickets & Rate Limiting", () => {
  const tempRoot = join(
    tmpdir(),
    `afaq-pg-int-${process.pid}-${Date.now().toString(36)}`,
  );
  const dataDir = join(tempRoot, "data");
  const socketDir = join(tempRoot, "run");
  const logFile = join(tempRoot, "postgres.log");

  let pgStarted = false;
  let originalEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    if (!existsSync(INITDB_BIN) || !existsSync(PG_CTL_BIN)) {
      throw new Error(
        `Local PostgreSQL 18 binaries not found at ${PG_BIN_DIR}`,
      );
    }

    mkdirSync(socketDir, { recursive: true });
    const port = await allocateFreePort();

    execFileSync(INITDB_BIN, [
      "-D",
      dataDir,
      "-U",
      "afaq_test",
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
      `-h 127.0.0.1 -p ${port} -k ${socketDir}`,
      "start",
    ]);
    pgStarted = true;

    execFileSync(PSQL_BIN, [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "afaq_test",
      "-d",
      "postgres",
      "-c",
      "CREATE DATABASE afaq_test;",
    ]);

    const databaseUrl = `postgresql://afaq_test@127.0.0.1:${port}/afaq_test`;

    originalEnv = {
      DATABASE_URL: process.env.DATABASE_URL,
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
      WISP_TICKET_SECRET: process.env.WISP_TICKET_SECRET,
      AUTH_RATE_LIMIT_MAX: process.env.AUTH_RATE_LIMIT_MAX,
      AUTH_RATE_LIMIT_WINDOW_MS: process.env.AUTH_RATE_LIMIT_WINDOW_MS,
      TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    };

    process.env.DATABASE_URL = databaseUrl;
    process.env.BETTER_AUTH_SECRET = TEST_AUTH_SECRET;
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    process.env.WISP_TICKET_SECRET = TEST_WISP_SECRET;
    process.env.AUTH_RATE_LIMIT_MAX = "4";
    process.env.AUTH_RATE_LIMIT_WINDOW_MS = "60000";
    delete process.env.TURNSTILE_SECRET_KEY;

    resetAuthCacheForTesting();
    resetRateLimitersForTesting();
    await runMigrations(databaseUrl);
  });

  afterAll(async () => {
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
        // Ignore teardown stop error if process already exited.
      }
    }
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it("returns 401 Unauthorized for unauthenticated requests to Admin and Proxy Ticket APIs", async () => {
    const adminRes = await getAdminStatus(
      new Request("http://localhost:3000/api/admin/status"),
    );
    expect(adminRes.status).toBe(401);

    const ticketRes = await postProxyTicket(
      new Request("http://localhost:3000/api/proxy/ticket", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.10" },
      }),
    );
    expect(ticketRes.status).toBe(401);
  });

  it("enforces password hashing, HttpOnly/SameSite cookies, RBAC (403 user / 200 admin), signed Wisp tickets, and ban enforcement", async () => {
    const plainPassword = "StrongStudentPassword!2026";
    const signUpRes = await postAuth(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.20",
        },
        body: JSON.stringify({
          name: "Student One",
          email: "student@example.com",
          password: plainPassword,
        }),
      }),
    );

    expect(signUpRes.status).toBe(200);

    // Verify cookie security attributes (HttpOnly + SameSite=Lax)
    const rawCookies = collectRawSetCookies(signUpRes);
    expect(rawCookies.length).toBeGreaterThan(0);
    expect(rawCookies.some((c) => /httponly/i.test(c))).toBe(true);
    expect(rawCookies.some((c) => /samesite=lax/i.test(c))).toBe(true);

    const userCookie = extractCookieHeader(signUpRes);
    expect(userCookie.length).toBeGreaterThan(0);

    // Verify password is stored hashed in PostgreSQL accounts table (never plaintext)
    const db = getDb();
    const [createdUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, "student@example.com"))
      .limit(1);
    expect(createdUser).toBeDefined();
    expect(createdUser!.role).toBe("user");

    const [createdAccount] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.userId, createdUser!.id))
      .limit(1);
    expect(createdAccount?.password).toBeTruthy();
    expect(createdAccount?.password).not.toBe(plainPassword);
    expect(createdAccount?.password?.length).toBeGreaterThan(40);

    // Regular user MUST receive 403 Forbidden on Admin route
    const userAdminRes = await getAdminStatus(
      new Request("http://localhost:3000/api/admin/status", {
        headers: { cookie: userCookie },
      }),
    );
    expect(userAdminRes.status).toBe(403);
    expect(await userAdminRes.json()).toMatchObject({
      error: "admin_role_required",
    });

    // Regular authenticated user CAN obtain a valid 120s HMAC-SHA256 Wisp ticket
    const ticketRes = await postProxyTicket(
      new Request("http://localhost:3000/api/proxy/ticket", {
        method: "POST",
        headers: {
          cookie: userCookie,
          "x-forwarded-for": "198.51.100.20",
        },
      }),
    );
    expect(ticketRes.status).toBe(200);
    const ticketBody = (await ticketRes.json()) as {
      ticket: string;
      ttlSeconds: number;
    };
    expect(ticketBody.ttlSeconds).toBe(120);

    const verifiedTicket = await verifyWispTicket(
      ticketBody.ticket,
      TEST_WISP_SECRET,
    );
    expect(verifiedTicket.valid).toBe(true);
    if (verifiedTicket.valid) {
      expect(verifiedTicket.payload.sub).toBe(createdUser!.id);
      expect(verifiedTicket.payload.role).toBe("user");
    }

    // Create and promote an admin account, verify 200 OK on Admin route
    const adminSignUpRes = await postAuth(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.21",
        },
        body: JSON.stringify({
          name: "Platform Admin",
          email: "admin@example.com",
          password: "StrongAdminPassword!2026",
        }),
      }),
    );
    expect(adminSignUpRes.status).toBe(200);
    const adminCookie = extractCookieHeader(adminSignUpRes);

    await db
      .update(users)
      .set({ role: "admin" })
      .where(eq(users.email, "admin@example.com"));

    const adminOkRes = await getAdminStatus(
      new Request("http://localhost:3000/api/admin/status", {
        headers: { cookie: adminCookie },
      }),
    );
    expect(adminOkRes.status).toBe(200);
    expect(await adminOkRes.json()).toMatchObject({
      status: "ok",
      actor: { role: "admin" },
      summary: { usersCount: 2 },
    });

    // Banning the regular user immediately blocks Wisp ticket issuance with 403
    await db
      .update(users)
      .set({ banned: true, banReason: "abuse test" })
      .where(eq(users.id, createdUser!.id));

    const bannedTicketRes = await postProxyTicket(
      new Request("http://localhost:3000/api/proxy/ticket", {
        method: "POST",
        headers: {
          cookie: userCookie,
          "x-forwarded-for": "198.51.100.20",
        },
      }),
    );
    expect(bannedTicketRes.status).toBe(403);
    expect(await bannedTicketRes.json()).toMatchObject({
      error: "account_banned",
    });
  });

  it("triggers 429 Too Many Requests with Retry-After on repeated failed sign-in attempts", async () => {
    const attackerIp = "203.0.113.77";

    // Limit is configured to 4 requests per 60s window in beforeAll
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await postAuth(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": attackerIp,
          },
          body: JSON.stringify({
            email: "student@example.com",
            password: "WrongPasswordAttempt123!",
          }),
        }),
      );
      expect(response.status).toBe(401);
    }

    // 5th rapid attempt MUST be rejected with 429 Too Many Requests
    const rateLimited = await postAuth(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": attackerIp,
        },
        body: JSON.stringify({
          email: "student@example.com",
          password: "WrongPasswordAttempt123!",
        }),
      }),
    );

    expect(rateLimited.status).toBe(429);
    expect(Number(rateLimited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(rateLimited.headers.get("x-ratelimit-remaining")).toBe("0");
    expect(await rateLimited.json()).toMatchObject({
      error: "rate_limit_exceeded",
    });
  });
});
