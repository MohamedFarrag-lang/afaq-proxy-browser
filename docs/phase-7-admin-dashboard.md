# Phase 7 — Unit 6: Admin Dashboard Engineering Documentation

## Scope Delivered
Phase 7 delivers the RBAC-protected `/[locale]/admin` dashboard with all 5 core administrative operational areas plus an immutable Audit Log viewer, real-time synchronization with `apps/gateway`, immediate runtime policy enforcement, zero-PII error sanitization, and full **Samsung Galaxy Tab A11** tablet ergonomics.

> Note: Phases 5 (WebRTC File Transfer UI) and 6 (QUREO Assistant UI) are intentionally deferred to Version 2 per project prioritization, while their shared quota policies (`maxTransferMb`, `dailyQureoRequests`) and runtime enforcement guards (`/api/policies/check`, `/api/policies/limits`) are active immediately in Version 1.

## Architecture & Key Modules

1. **RBAC Enforcement (Defense-in-Depth):**
   - Server page guard in `apps/web/src/app/[locale]/admin/page.tsx` invokes `requireAdminSession(await headers())` and returns zero administrative data for non-admins (clean `401` sign-in prompt or `403` Access Denied screen).
   - Every `/api/admin/*` route enforces `requireAdminSession(request.headers)` with `Cache-Control: no-store`.

2. **User Management & Live Gateway Revocation:**
   - `GET /api/admin/users` & `PATCH /api/admin/users/[userId]`: search, role/status filtering, role toggling (with self-demotion/self-ban protection), per-user quota overrides (`user_quotas`), instant session revocation, and ban/unban.
   - Banning a user deletes all active PostgreSQL `sessions` rows and calls `apps/gateway` `POST /internal/revoke` (`mode: "ban"`), immediately terminating live Wisp WebSockets (`4003`) and blocking any unexpired Wisp tickets.
   - Session revocation (`mode: "sessions_only"`) terminates live WebSockets and rejects all tickets issued at or before the revocation timestamp (`iat <= cutoffSec`) without permanently banning the account.

3. **Live Gateway Telemetry (`GET /api/admin/metrics`):**
   - Queries `apps/gateway` `GET /internal/metrics` via constant-time `X-Gateway-Internal-Key`, measuring probe RTT (`probeLatencyMs`) and exposing active WebSockets, active users, active/opened/blocked streams (grouped by reason), memory (RSS & Heap), real CPU percentage (`process.cpuUsage()` delta), Event Loop P95 latency, traffic bytes, and synced blocked domain count.

4. **Privacy-Preserving Usage Aggregates (`GET /api/admin/usage`):**
   - Aggregates `usage_daily_aggregates` across 7/14/30-day windows and renders zero-dependency, COEP-safe responsive SVG bar charts. No browsing URLs or page contents are stored.

5. **Sanitized Error Monitoring (`GET` / `DELETE /api/admin/errors`):**
   - `sanitizeErrorMessage()` strips URLs, Bearer tokens, query secrets, JWTs, and emails before deduplicated SHA-256 insertion into `error_events`. Admins can filter by source/text and delete single, expired, or all error records.

6. **Dynamic Policies & Immediate Enforcement (`GET` / `PUT /api/admin/policies`, `/api/policies/check`):**
   - Updates `system_policies` (`global_limits` & `blocked_domains`), syncs blocked domains live to `apps/gateway` (`POST /internal/policies`), and immediately enforces updated caps across `/api/proxy/ticket` and `/api/policies/check` (`413` oversized transfer, `429` QUREO daily quota exceeded, `403` blocked destination domain).

7. **Immutable Audit Trail (`GET /api/admin/audit`):**
   - Every administrative mutation writes a sanitized record to `audit_logs` (`user.banned`, `user.unbanned`, `user.sessions_revoked`, `user.role_updated`, `user.quota_updated`, `user.quota_reset`, `policies.updated`, `errors.purged_*`).
