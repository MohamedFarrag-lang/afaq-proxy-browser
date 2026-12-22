import { expect, test } from "@playwright/test";

test.describe("Phase 8 Pre-Production Security Headers Verification Gate", () => {
  test("enforces all mandatory security and COOP/COEP headers across all app routes, API health, SW, and Scramjet assets", async ({
    request,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop-chromium",
      "HTTP security header audit runs once on desktop-chromium",
    );

    const routes = [
      "/ar",
      "/en",
      "/ar/browser",
      "/ar/settings",
      "/ar/auth",
      "/ar/admin",
      "/api/health",
    ] as const;

    for (const route of routes) {
      const res = await request.get(route);
      expect(res.status(), `Unexpected status on ${route}`).toBe(200);
      const headers = res.headers();

      expect(headers["content-security-policy"], `Missing CSP on ${route}`).toContain(
        "default-src 'self'",
      );
      expect(headers["content-security-policy"]).toContain("'wasm-unsafe-eval'");
      expect(headers["content-security-policy"]).toContain("object-src 'none'");
      expect(headers["content-security-policy"]).toContain("frame-ancestors 'self'");
      expect(headers["strict-transport-security"]).toContain("max-age=31536000");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["referrer-policy"]).toBe("no-referrer");
      expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
      expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
      expect(headers["cross-origin-embedder-policy"]).toBe("credentialless");
      expect(headers["permissions-policy"]).toContain("camera=()");
      expect(headers["x-powered-by"]).toBeUndefined();
    }

    // Service Worker scope & no-cache header
    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["service-worker-allowed"]).toBe("/");
    expect(swRes.headers()["cache-control"]).toContain("no-cache");

    // Scramjet WASM/JS assets CORP header
    for (const assetPath of ["/scramjet/scramjet.js", "/scramjet/scramjet.wasm"]) {
      const sjRes = await request.get(assetPath);
      expect(sjRes.status(), `Missing asset ${assetPath}`).toBe(200);
      expect(sjRes.headers()["cross-origin-resource-policy"]).toBe("same-origin");
    }
  });
});
