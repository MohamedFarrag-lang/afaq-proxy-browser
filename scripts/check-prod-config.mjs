#!/usr/bin/env node
import { pathToFileURL } from "node:url";

/**
 * Validates production environment variables & topology compliance
 * before deploying Afaq (Go / No-Go Rule 10 helper).
 *
 * Supports two production deployment modes via DEPLOYMENT_MODE:
 * - "cloudflare" (default): Enforces Orange-Cloud app.<domain> + Grey-Cloud wisp.<domain> separation.
 * - "direct-ip": Single-host VPS reverse-proxy deployment (e.g. https://<SERVER_IP>/ on port 443)
 *   without Cloudflare proxy, allowing GATEWAY_PUBLIC_URL=same-origin or same-host wss://<SERVER_IP>.
 */
export function validateProductionEnv(env = process.env) {
  const errors = [];
  const warnings = [];

  const deploymentMode = (env.DEPLOYMENT_MODE ?? "cloudflare")
    .trim()
    .toLowerCase();
  const isDirectIpMode = deploymentMode === "direct-ip";
  if (deploymentMode !== "cloudflare" && !isDirectIpMode) {
    errors.push(
      `Unsupported DEPLOYMENT_MODE "${deploymentMode}". Expected "cloudflare" or "direct-ip".`,
    );
  }

  const appUrlRaw = (env.NEXT_PUBLIC_APP_URL ?? "").trim();
  const betterAuthUrlRaw = (env.BETTER_AUTH_URL ?? "").trim();
  const gatewayPublicRaw = (
    env.GATEWAY_PUBLIC_URL ??
    env.NEXT_PUBLIC_GATEWAY_URL ??
    ""
  ).trim();
  const allowedOriginsRaw = (env.ALLOWED_ORIGINS ?? "").trim();
  const dbUrlRaw = (env.DATABASE_URL ?? "").trim();
  const authSecret = (env.BETTER_AUTH_SECRET ?? "").trim();
  const wispSecret = (env.WISP_TICKET_SECRET ?? "").trim();
  const internalKey = (env.GATEWAY_INTERNAL_KEY ?? "").trim();

  // 1. Secret strength & separation
  if (authSecret.length < 32 || authSecret.includes("replace-with")) {
    errors.push("BETTER_AUTH_SECRET must be a random string of at least 32 characters.");
  }
  if (wispSecret.length < 32 || wispSecret.includes("replace-with")) {
    errors.push("WISP_TICKET_SECRET must be a random string of at least 32 characters.");
  }
  if (internalKey.length < 32 || internalKey.includes("replace-with")) {
    errors.push("GATEWAY_INTERNAL_KEY must be a random string of at least 32 characters.");
  }
  if (authSecret && wispSecret && authSecret === wispSecret) {
    errors.push("WISP_TICKET_SECRET must be distinct from BETTER_AUTH_SECRET.");
  }
  if (internalKey && (internalKey === authSecret || internalKey === wispSecret)) {
    errors.push("GATEWAY_INTERNAL_KEY must be distinct from auth and Wisp secrets.");
  }

  // 2. Database TLS requirement (remote databases must enforce sslmode=require; local VPS loopback allowed in direct-ip mode)
  if (!dbUrlRaw.startsWith("postgres://") && !dbUrlRaw.startsWith("postgresql://")) {
    errors.push("DATABASE_URL must be a valid PostgreSQL connection string.");
  } else {
    let isLoopbackDb = false;
    try {
      const parsedDb = new URL(dbUrlRaw);
      isLoopbackDb = ["localhost", "127.0.0.1", "::1"].includes(
        parsedDb.hostname.toLowerCase(),
      );
    } catch {
      // Fall through to sslmode check
    }
    if (!/sslmode=require/i.test(dbUrlRaw) && !(isDirectIpMode && isLoopbackDb)) {
      errors.push("Production DATABASE_URL must enforce TLS (sslmode=require).");
    }
  }

  // 3. HTTPS & WSS transport + topology compliance
  let appHost = "";
  let gatewayHost = "";

  try {
    const appUrl = new URL(appUrlRaw);
    if (appUrl.protocol !== "https:") {
      errors.push("NEXT_PUBLIC_APP_URL must use https:// in production.");
    }
    if (["localhost", "127.0.0.1", "::1"].includes(appUrl.hostname)) {
      errors.push("NEXT_PUBLIC_APP_URL must not point to a loopback address in production.");
    }
    appHost = appUrl.hostname.toLowerCase();
  } catch {
    errors.push("NEXT_PUBLIC_APP_URL must be a valid https:// URL.");
  }

  if (betterAuthUrlRaw !== appUrlRaw) {
    warnings.push("BETTER_AUTH_URL should match NEXT_PUBLIC_APP_URL for consistent cookie origins.");
  }

  if (isDirectIpMode && gatewayPublicRaw === "same-origin") {
    gatewayHost = appHost;
  } else {
    try {
      const gwUrl = new URL(gatewayPublicRaw);
      if (gwUrl.protocol !== "wss:") {
        errors.push("GATEWAY_PUBLIC_URL / NEXT_PUBLIC_GATEWAY_URL must use wss:// in production.");
      }
      if (["localhost", "127.0.0.1", "::1"].includes(gwUrl.hostname)) {
        errors.push("GATEWAY_PUBLIC_URL must not point to a loopback address in production.");
      }
      gatewayHost = gwUrl.hostname.toLowerCase();
    } catch {
      errors.push(
        isDirectIpMode
          ? 'GATEWAY_PUBLIC_URL must be "same-origin" or a valid wss:// URL in direct-ip mode.'
          : "GATEWAY_PUBLIC_URL / NEXT_PUBLIC_GATEWAY_URL must be a valid wss:// URL.",
      );
    }
  }

  if (!isDirectIpMode && appHost && gatewayHost && appHost === gatewayHost) {
    errors.push(
      "Cloudflare Compliance: Wisp gateway hostname MUST be separate from app hostname (app.<domain> on Orange-Cloud; wisp.<domain> on Grey-Cloud DNS-Only).",
    );
  }

  // 4. Strict ALLOWED_ORIGINS
  const origins = allowedOriginsRaw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length === 0) {
    errors.push("ALLOWED_ORIGINS must specify the exact production app origin.");
  }
  for (const origin of origins) {
    if (origin === "*" || origin.includes("*")) {
      errors.push("ALLOWED_ORIGINS must never contain wildcard entries.");
    }
    if (!origin.startsWith("https://")) {
      errors.push(`ALLOWED_ORIGINS entry "${origin}" must use https:// in production.`);
    }
  }

  // 5. Cloudflare Turnstile check (only applicable when serving on a domain; optional on direct IP)
  if (!isDirectIpMode && (!env.TURNSTILE_SECRET_KEY?.trim() || !env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim())) {
    warnings.push(
      "Cloudflare Turnstile keys (TURNSTILE_SECRET_KEY + NEXT_PUBLIC_TURNSTILE_SITE_KEY) are recommended to protect /api/auth/* in production.",
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const result = validateProductionEnv(process.env);
  if (result.warnings.length > 0) {
    console.warn("Warnings:");
    for (const w of result.warnings) console.warn(`  - ${w}`);
  }
  if (!result.ok) {
    console.error("Production pre-flight check FAILED:");
    for (const err of result.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log("Production environment & Cloudflare topology checks PASSED.");
}
