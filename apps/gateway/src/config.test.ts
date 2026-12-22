import { describe, expect, it } from "vitest";
import { loadGatewayConfig } from "./config.js";

describe("loadGatewayConfig", () => {
  it("defaults safely to loopback 127.0.0.1:4000 in local environments", () => {
    const cfg = loadGatewayConfig({});
    expect(cfg.host).toBe("127.0.0.1");
    expect(cfg.port).toBe(4000);
  });

  it("binds 0.0.0.0 and respects Render's injected PORT when RENDER is set", () => {
    const cfg = loadGatewayConfig({
      RENDER: "true",
      PORT: "10000",
      ALLOWED_ORIGINS: "https://afaq-web.vercel.app",
    });
    expect(cfg.host).toBe("0.0.0.0");
    expect(cfg.port).toBe(10000);
    expect(cfg.allowedOrigins).toEqual(["https://afaq-web.vercel.app"]);
  });

  it("prefers explicit GATEWAY_HOST and GATEWAY_PORT over Render PORT fallback", () => {
    const cfg = loadGatewayConfig({
      RENDER: "true",
      PORT: "10000",
      GATEWAY_HOST: "127.0.0.1",
      GATEWAY_PORT: "4123",
    });
    expect(cfg.host).toBe("127.0.0.1");
    expect(cfg.port).toBe(4123);
  });
});
