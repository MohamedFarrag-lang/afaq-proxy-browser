import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(process.cwd(), "../..");

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (
      /\.(ts|tsx|mts)$/.test(entry) &&
      !entry.endsWith(".test.ts") &&
      !entry.endsWith(".test.tsx")
    ) {
      results.push(full);
    }
  }
  return results;
}

describe("Phase 8 Pre-Production Compliance Audit: Licenses, Static Zero-PII & Production Env Validator", () => {
  it("verifies GNU AGPL-3.0 LICENSE and complete THIRD_PARTY_NOTICES.md copyleft disclosures", () => {
    const licenseText = readFileSync(join(REPO_ROOT, "LICENSE"), "utf8");
    expect(licenseText).toContain("GNU AFFERO GENERAL PUBLIC LICENSE");
    expect(licenseText).toContain("Version 3, 19 November 2007");

    const noticesText = readFileSync(
      join(REPO_ROOT, "THIRD_PARTY_NOTICES.md"),
      "utf8",
    );
    for (const pkg of [
      "@mercuryworkshop/scramjet",
      "@mercuryworkshop/wisp-js",
      "@mercuryworkshop/libcurl-transport",
      "@mercuryworkshop/epoxy-transport",
      "better-auth",
      "drizzle-orm",
      "next",
      "fastify",
    ]) {
      expect(noticesText, `Missing notice for ${pkg}`).toContain(pkg);
    }
  });

  it("ensures zero raw console.log statements exist in production web or gateway source files", () => {
    const files = [
      ...collectSourceFiles(join(REPO_ROOT, "apps/web/src")),
      ...collectSourceFiles(join(REPO_ROOT, "apps/gateway/src")),
    ];
    const offending: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      if (/\bconsole\.log\s*\(/.test(content)) {
        offending.push(file);
      }
    }
    expect(offending).toEqual([]);
  });

  it("validates production environment & Cloudflare Orange-Cloud / Grey-Cloud separation", async () => {
    const mod = (await import(
      pathToFileURL(join(REPO_ROOT, "scripts/check-prod-config.mjs")).href
    )) as {
      validateProductionEnv(env: Record<string, string>): {
        ok: boolean;
        errors: string[];
        warnings: string[];
      };
    };

    // Invalid config: same hostname for app and wisp, reused secrets, ws://, missing sslmode
    const bad = mod.validateProductionEnv({
      NEXT_PUBLIC_APP_URL: "https://afaq.example.com",
      BETTER_AUTH_URL: "https://afaq.example.com",
      GATEWAY_PUBLIC_URL: "ws://afaq.example.com",
      ALLOWED_ORIGINS: "*",
      DATABASE_URL: "postgresql://user:pass@ep-db.neon.tech/db",
      BETTER_AUTH_SECRET: "same-secret-value-at-least-32-characters-long!!",
      WISP_TICKET_SECRET: "same-secret-value-at-least-32-characters-long!!",
      GATEWAY_INTERNAL_KEY: "short",
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(5);

    // Valid Cloudflare-compliant production config
    const good = mod.validateProductionEnv({
      NEXT_PUBLIC_APP_URL: "https://app.afaq.example.com",
      BETTER_AUTH_URL: "https://app.afaq.example.com",
      GATEWAY_PUBLIC_URL: "wss://wisp.afaq.example.com",
      ALLOWED_ORIGINS: "https://app.afaq.example.com",
      DATABASE_URL: "postgresql://user:pass@ep-db.neon.tech/afaq?sslmode=require",
      BETTER_AUTH_SECRET: "a".repeat(64),
      WISP_TICKET_SECRET: "b".repeat(64),
      GATEWAY_INTERNAL_KEY: "c".repeat(64),
      TURNSTILE_SECRET_KEY: "turnstile-secret-live",
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAA_site_key",
    });
    expect(good.ok).toBe(true);
    expect(good.errors).toEqual([]);
    expect(good.warnings).toEqual([]);

    // Valid Direct Single-IP HTTPS deployment (port 443 reverse proxy with same-origin Wisp)
    const directIpGood = mod.validateProductionEnv({
      DEPLOYMENT_MODE: "direct-ip",
      NEXT_PUBLIC_APP_URL: "https://203.0.113.42",
      BETTER_AUTH_URL: "https://203.0.113.42",
      GATEWAY_PUBLIC_URL: "same-origin",
      ALLOWED_ORIGINS: "https://203.0.113.42",
      DATABASE_URL: "postgresql://afaq:pass@127.0.0.1:5432/afaq",
      BETTER_AUTH_SECRET: "a".repeat(64),
      WISP_TICKET_SECRET: "b".repeat(64),
      GATEWAY_INTERNAL_KEY: "c".repeat(64),
    });
    expect(directIpGood.ok).toBe(true);
    expect(directIpGood.errors).toEqual([]);

    // Direct IP still rejects insecure http://, remote non-TLS DB, and wildcard origins
    const directIpBad = mod.validateProductionEnv({
      DEPLOYMENT_MODE: "direct-ip",
      NEXT_PUBLIC_APP_URL: "http://203.0.113.42",
      BETTER_AUTH_URL: "http://203.0.113.42",
      GATEWAY_PUBLIC_URL: "same-origin",
      ALLOWED_ORIGINS: "*",
      DATABASE_URL: "postgresql://user:pass@ep-db.neon.tech/afaq",
      BETTER_AUTH_SECRET: "a".repeat(64),
      WISP_TICKET_SECRET: "b".repeat(64),
      GATEWAY_INTERNAL_KEY: "c".repeat(64),
    });
    expect(directIpBad.ok).toBe(false);
    expect(directIpBad.errors.length).toBeGreaterThanOrEqual(3);

    // Valid 100% Free Stack (Vercel Free + Render Free + Neon PostgreSQL Free, zero credit card)
    const freeStackGood = mod.validateProductionEnv({
      NEXT_PUBLIC_APP_URL: "https://afaq-web.vercel.app",
      BETTER_AUTH_URL: "https://afaq-web.vercel.app",
      GATEWAY_PUBLIC_URL: "wss://afaq-wisp-gateway.onrender.com",
      GATEWAY_INTERNAL_URL: "https://afaq-wisp-gateway.onrender.com",
      ALLOWED_ORIGINS: "https://afaq-web.vercel.app",
      DATABASE_URL:
        "postgresql://neondb_owner:secret@ep-free-123456-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require",
      BETTER_AUTH_SECRET: "a".repeat(64),
      WISP_TICKET_SECRET: "b".repeat(64),
      GATEWAY_INTERNAL_KEY: "c".repeat(64),
    });
    expect(freeStackGood.ok).toBe(true);
    expect(freeStackGood.errors).toEqual([]);
  });

  it("verifies free-tier deployment manifests (render.yaml & apps/web/vercel.json) are valid", () => {
    const renderYaml = readFileSync(join(REPO_ROOT, "render.yaml"), "utf8");
    expect(renderYaml).toContain("plan: free");
    expect(renderYaml).toContain("healthCheckPath: /health");
    expect(renderYaml).toContain("GATEWAY_HOST");
    expect(renderYaml).toContain("0.0.0.0");

    const vercelJson = JSON.parse(
      readFileSync(join(REPO_ROOT, "apps/web/vercel.json"), "utf8"),
    ) as { framework?: string; installCommand?: string; buildCommand?: string };
    expect(vercelJson.framework).toBe("nextjs");
    expect(vercelJson.installCommand).toContain("pnpm install --frozen-lockfile");
    expect(vercelJson.buildCommand).toContain("@afaq/web build");
  });
});
