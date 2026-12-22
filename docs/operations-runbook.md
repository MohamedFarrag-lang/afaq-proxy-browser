# Operations Runbook — Afaq (أفق)

## 1. Service Topology & Health Endpoints

| Service | Package | Default Local Port | Health Endpoint | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| Web Application | `apps/web` | `3000` | `GET /api/health` | Next.js UI, Better Auth, RBAC Admin API, Wisp ticket issuer |
| Wisp Gateway | `apps/gateway` | `4000` | `GET /health` & `WS /ws/health` | Hardened Wisp WebSocket proxy, SSRF/DNS-pinning guard, live metrics |
| Database | PostgreSQL / Neon | `5432` (or Neon TLS) | `SELECT 1` | Users, sessions, quotas, policies, daily aggregates, sanitized errors, audit logs |

All internal gateway endpoints (`/internal/metrics`, `/internal/revoke`, `/internal/policies`) require a matching `X-Gateway-Internal-Key` header verified via constant-time `timingSafeEqual` and return `Cache-Control: no-store`.

---

## 2. Bootstrapping the First Production Administrator

New accounts always default to `role = 'user'`. Never create default hardcoded passwords in production.

1. Register the operator account through `/ar/auth` or `/en/auth` with a strong password (`>= 10` characters; 20+ characters recommended for admins).
2. Promote the account via `psql` against your Neon/PostgreSQL database:
   ```sql
   UPDATE users
   SET role = 'admin', updated_at = NOW()
   WHERE email = 'operator@your-domain.example';
   ```
3. Verify access by signing in and visiting `/ar/admin` (or `/en/admin`).

---

## 3. Monitoring & Alerting Thresholds

Monitor `GET /api/admin/metrics` (authenticated admin) or `GET /internal/metrics` (from your private monitoring network):

| Metric | Healthy Range | Warning Threshold | Action |
| :--- | :--- | :--- | :--- |
| `runtime.eventLoopP95Ms` | `< 40 ms` | `> 120 ms` sustained | Inspect `connections.activeWebSockets` and `streams.active`; tighten `maxConcurrentStreams` in Admin Policies |
| `runtime.rssBytes` | `< 512 MB` | `> 75%` of container RAM | Check for heavy concurrent streams; verify idle timeout (`wispIdleTimeoutMs`, default 5m) |
| `runtime.cpuPercent` | `< 65%` | `> 85%` sustained | Scale gateway instance vertically or lower per-user stream concurrency |
| `streams.blockedByReason.ssrf` | Low / sporadic | Sudden spike | Inspect rate-limited users in Admin Dashboard; check for compromised user account and ban if abusive |
| `connections.totalRejected` | Low | Rapid spike | Confirm `ALLOWED_ORIGINS` matches production app domain and verify Cloudflare WAF / Turnstile rules |

---

## 4. Zero-PII Log Policy Verification

- `apps/gateway` uses Pino redaction (`apps/gateway/src/logger.ts`) and disables upstream `wisp-js` console output (`wispLogging.NONE`).
- Passwords, session cookies, `Authorization` headers, `?ticket=` query parameters, `/wisp/t/<ticket>/` path tokens, and target destination URLs/hostnames are strictly excluded or replaced with `[REDACTED]`.
- Operational errors written to `error_events` pass through `sanitizeErrorMessage()` (`packages/shared/src/admin/policies.ts`).

---

## 5. Routine Maintenance

1. **Purge Expired Errors:** Use Admin Dashboard -> **Errors** -> **Purge Expired** (or run scheduled SQL `DELETE FROM error_events WHERE expires_at < NOW();`).
2. **Dependency Security Audits:** Run `pnpm audit --audit-level=high` before every release and apply security patches promptly.
3. **Database Migrations:** Run `pnpm --filter @afaq/db exec tsx src/migrate.ts` (or compiled `node packages/db/dist/migrate.js`) before rolling out a new web release.
