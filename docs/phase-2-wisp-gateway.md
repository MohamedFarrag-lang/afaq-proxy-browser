# Phase 2 — Hardened Node.js Wisp Gateway Engineering Documentation

## Scope Delivered
Phase 2 transforms `apps/gateway` into a hardened Wisp proxy server built on `@mercuryworkshop/wisp-js@0.5.4` with multi-layer SSRF prevention, anti-DNS-rebinding IP pinning, mandatory HMAC-SHA256 ticket authentication, per-user concurrency and bandwidth quotas, live revocation, zero-URL logging, and protected internal metrics.

## Security Controls Implemented

1. **Mandatory Upgrade Authentication & Origin Guard (`apps/gateway/src/server.ts`):**
   - Rejects disallowed or missing `Origin` headers with `403 Forbidden`.
   - Enforces per-IP WebSocket upgrade rate limiting (`429 Too Many Requests`).
   - Requires a valid short-lived (`<= 120s`) HMAC-SHA256 Wisp ticket (`?ticket=` or `Authorization: Bearer ...`), rejecting missing/expired/tampered tickets with `401 Unauthorized` and revoked/banned users with `403 Forbidden`.
   - Enforces per-user `maxConcurrentWs` limits (`429 Too Many Requests`).
   - Fail-closed `404 Not Found` on all unknown WebSocket paths.

2. **DNS-Pinning SSRF & Anti-Rebinding Guard (`apps/gateway/src/security/dns-guard.ts` & `src/wisp/pinned-socket.ts`):**
   - Validates destination port (`80`, `443`) and hostname (rejecting direct IPs, obfuscated numeric/octal/hex IPs, `localhost`, internal TLDs, and admin-blocked domains) **before** performing any DNS lookup.
   - Resolves all `A`/`AAAA` records in a single call and validates **every** returned IP through `@afaq/shared`'s `validatePublicIp()`. If any record points to a private, loopback, CGNAT, metadata (`169.254.169.254`), or IPv4-mapped IPv6 address (`::ffff:0:0/96`), the entire stream is rejected (`HostBlocked` `0x48`).
   - Passes the single validated IP and address family directly to `net.Socket().connect({ host: pinnedIp, port, family })` so Node.js never executes a second DNS resolution.

3. **Quota Enforcement & Live Revocation (`apps/gateway/src/wisp/session-registry.ts` & `src/wisp/hardened-wisp.ts`):**
   - Disables UDP streams globally (`HostBlocked`).
   - Enforces per-user aggregate concurrent stream caps (`maxConcurrentStreams`) and daily byte caps (`dailyProxyMb`), closing excess streams with `ConnThrottled` (`0x49`).
   - `POST /internal/revoke` (protected by constant-time `X-Gateway-Internal-Key`) immediately closes all live WebSockets and TCP streams for a banned user or revoked `jti` (`WS close code 4003`).

4. **Zero-URL Logging & Internal Telemetry (`apps/gateway/src/telemetry/metrics.ts`):**
   - Sets upstream `wispLogging.set_level(wispLogging.NONE)` so `@mercuryworkshop/wisp-js` never prints destination hostnames to stdout/stderr.
   - Pino logs only anonymized policy reason codes, user IDs, and connection IDs.
   - `GET /internal/metrics` (protected by `X-Gateway-Internal-Key`) exposes active connections, active/blocked streams by reason, aggregate traffic bytes, memory, and P95 event-loop lag — zero URLs or PII.
