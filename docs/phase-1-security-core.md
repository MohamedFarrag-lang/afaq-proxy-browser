# Phase 1 — Database, Authentication & Security Core Engineering Documentation

## Scope Delivered
Phase 1 establishes the persistent relational layer (Drizzle ORM for both local PostgreSQL and Neon serverless), RBAC authentication (Better Auth + Admin plugin + optional Cloudflare Turnstile), the shared SSRF/DNS/Port & Wisp Ticket security library, sliding-window rate limiting, and strict HTTP security headers (`CSP`, `HSTS`, `COOP/COEP`).

## 1. Database Schema (`packages/db`)
Nine PostgreSQL tables defined in `packages/db/src/schema.ts` and materialized into `packages/db/drizzle/0000_fine_jocasta.sql`:
- **Auth & RBAC:** `users`, `sessions`, `accounts`, `verifications`
- **Quotas & Privacy-Preserving Telemetry:** `user_quotas`, `usage_daily_aggregates` (aggregate byte/session counts only — zero browsing URLs)
- **Operations & Governance:** `system_policies`, `error_events`, `audit_logs`

`createDatabaseClient()` automatically selects `@neondatabase/serverless` (`drizzle-orm/neon-http`) for `*.neon.tech` URIs and `pg` (`drizzle-orm/node-postgres`) for standard/local PostgreSQL URIs.

## 2. Shared Security Core (`packages/shared/src/security`)
- **SSRF / CIDR Validator (`ssrf.ts`):**
  - Blocks all RFC 1918 private networks, loopback (`127.0.0.0/8`, `::1`), CGNAT (`100.64.0.0/10`), link-local and cloud metadata (`169.254.0.0/16`), multicast, documentation/test/benchmarking/reserved IPv4 ranges, ULA (`fc00::/7`), link-local IPv6 (`fe80::/10`), NAT64, 6to4, Teredo, and all IPv4-mapped IPv6 addresses (`::ffff:0:0/96`).
  - Enforces port allowlist (`80`, `443`) and rejects raw IPs, obfuscated numeric/octal/hex IPs, `localhost`, internal TLDs (`.local`, `.internal`, `.home.arpa`, `.lan`), and policy-blocked domains.
- **Signed Wisp Tickets (`wisp-ticket.ts`):**
  - HMAC-SHA256 signed, constant-time verified (`timingSafeEqual`), strictly capped at `<= 120s` TTL, bound to `userId`, `role`, unique `jti`, and enforced `limits`, with revocation and ban verification hooks.
- **Sliding-Window Rate Limiter (`rate-limiter.ts`):**
  - Memory-bounded sliding window emitting `Retry-After` and `X-RateLimit-*` headers.

## 3. Authentication, RBAC & Rate-Limited Endpoints (`apps/web`)
- `POST/GET /api/auth/[...all]` — Better Auth handler (scrypt password hashing, `HttpOnly + SameSite=Lax` cookies, Admin RBAC plugin, optional Cloudflare Turnstile via `TURNSTILE_SECRET_KEY`) wrapped with `SlidingWindowRateLimiter` (`429 Too Many Requests` on abuse).
- `POST /api/proxy/ticket` — Rate-limited, session-authenticated endpoint issuing 120s HMAC-SHA256 Wisp tickets using each user's `user_quotas` row (`401` unauthenticated, `403` banned).
- `GET /api/admin/status` — Strictly RBAC-guarded admin endpoint (`401` unauthenticated, `403` non-admin/banned, `200` admin).
- **Security Headers (`apps/web/next.config.ts`):** `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Embedder-Policy`, and `Permissions-Policy`.
