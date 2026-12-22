import { Writable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { HealthStatusSchema } from "@afaq/shared";
import { loadGatewayConfig } from "./config.js";
import { createGatewayLogger } from "./logger.js";
import { createGatewayServer, type GatewayRuntime } from "./server.js";

describe("@afaq/gateway foundation", () => {
  let runtime: GatewayRuntime | undefined;

  afterEach(async () => {
    if (runtime) {
      await runtime.close();
      runtime = undefined;
    }
  });

  it("redacts passwords, tokens, cookies, and browsing URLs in Pino logs", () => {
    const lines: string[] = [];
    const capture = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });

    const logger = createGatewayLogger("info", capture);
    logger.info(
      {
        password: "secret-password",
        token: "jwt-secret-token",
        targetUrl: "https://private.example.org/secret",
        nested: {
          passphrase: "file-transfer-pin",
          apiKey: "gemini-key-123",
        },
        req: {
          method: "GET",
          url: "/wisp?ticket=sensitive-ticket-value",
          headers: {
            authorization: "Bearer super-secret",
            cookie: "session=abc123",
          },
        },
      },
      "audit test event",
    );

    const serialized = lines.join("\n");
    expect(serialized).toContain("[REDACTED]");
    expect(serialized).not.toContain("secret-password");
    expect(serialized).not.toContain("jwt-secret-token");
    expect(serialized).not.toContain("https://private.example.org/secret");
    expect(serialized).not.toContain("file-transfer-pin");
    expect(serialized).not.toContain("gemini-key-123");
    expect(serialized).not.toContain("Bearer super-secret");
    expect(serialized).not.toContain("session=abc123");
    expect(serialized).not.toContain("sensitive-ticket-value");
  });

  it("serves validated /health payload over HTTP", async () => {
    const config = loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "0",
      LOG_LEVEL: "silent",
    });
    runtime = createGatewayServer(config);

    const response = await runtime.app.inject({
      method: "GET",
      url: "/health",
    });

    expect(response.statusCode).toBe(200);
    const parsed = HealthStatusSchema.safeParse(response.json());
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.service).toBe("afaq-gateway");
    }
  });

  it("enforces Origin validation and fail-closed routing on WebSocket upgrades", async () => {
    const config = loadGatewayConfig({
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "0",
      ALLOWED_ORIGINS: "http://localhost:3000",
      LOG_LEVEL: "silent",
    });
    runtime = createGatewayServer(config);
    const address = await runtime.app.listen({ host: "127.0.0.1", port: 0 });
    const wsBase = address.replace(/^http/, "ws");

    // 1. Disallowed origin must be rejected with 403
    const forbiddenStatus = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws/health`, {
        headers: { origin: "https://evil.example" },
      });
      ws.once("unexpected-response", (_req, res) => {
        resolve(res.statusCode ?? 0);
      });
      ws.once("open", () => reject(new Error("Should not allow evil origin")));
    });
    expect(forbiddenStatus).toBe(403);

    // 2. Allowed origin on unknown path must be rejected with 404
    const notFoundStatus = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws/unknown`, {
        headers: { origin: "http://localhost:3000" },
      });
      ws.once("unexpected-response", (_req, res) => {
        resolve(res.statusCode ?? 0);
      });
      ws.once("open", () => reject(new Error("Should not allow unimplemented path")));
    });
    expect(notFoundStatus).toBe(404);

    // 3. Allowed origin on /ws/health succeeds cleanly
    const healthMessage = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws/health`, {
        headers: { origin: "http://localhost:3000" },
      });
      ws.once("message", (data) => resolve(data.toString()));
      ws.once("error", reject);
    });
    expect(JSON.parse(healthMessage)).toMatchObject({
      type: "health",
      status: "ok",
    });
  });
});
