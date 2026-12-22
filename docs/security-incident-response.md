# Security Incident Response Playbook — Afaq (أفق)

## 1. Severity Classification

| Severity | Examples | Target Response |
| :--- | :--- | :--- |
| **SEV-1 (Critical)** | Open-proxy bypass, SSRF bypass to internal network, leaked `WISP_TICKET_SECRET` / `BETTER_AUTH_SECRET` / `GATEWAY_INTERNAL_KEY`, unauthorized admin privilege escalation | Immediate (< 15 min) |
| **SEV-2 (High)** | Sustained abuse from compromised user account, DoS / WebSocket flood exhausting gateway resources, high-severity CVE in dependency | < 1 hour |
| **SEV-3 (Medium)** | Repeated failed sign-in brute-force attempts (already throttled by 429 + Turnstile), isolated error spikes in `error_events` | < 24 hours |

---

## 2. Emergency Containment Procedures

### A. Compromised or Abusive User Account
1. Open **Admin Dashboard** (`/ar/admin` or `/en/admin`) -> **Users**.
2. Locate the account by email and click **Ban Now** (with reason).
   - Immediately sets `users.banned = true`, deletes all `sessions` rows in PostgreSQL, calls `apps/gateway` `POST /internal/revoke` (`mode: "ban"`), disconnects all active Wisp WebSockets with code `4003`, rejects unexpired tickets, and writes an immutable entry in `audit_logs`.
3. If the Admin UI is unavailable, revoke directly against the gateway internal API:
   ```bash
   curl -X POST "$GATEWAY_INTERNAL_URL/internal/revoke" \
     -H "Content-Type: application/json" \
     -H "X-Gateway-Internal-Key: $GATEWAY_INTERNAL_KEY" \
     -d '{"userId":"<TARGET_USER_ID>","mode":"ban","reason":"emergency_containment"}'
   ```

### B. Suspected Secret Compromise (Zero-Trust Rotation)
Generate fresh 256-bit secrets using `openssl rand -hex 32`:
1. **`WISP_TICKET_SECRET` compromised:**
   - Rotate `WISP_TICKET_SECRET` simultaneously on `apps/web` and `apps/gateway` and restart both services.
   - Because tickets expire in at most **120 seconds** and restarting `apps/gateway` terminates all live WebSockets, attacker access ends immediately.
2. **`BETTER_AUTH_SECRET` compromised:**
   - Rotate `BETTER_AUTH_SECRET` on `apps/web`, restart `apps/web`, and truncate active sessions in PostgreSQL (`DELETE FROM sessions;`) to force clean re-authentication.
3. **`GATEWAY_INTERNAL_KEY` compromised:**
   - Rotate `GATEWAY_INTERNAL_KEY` on both `apps/gateway` and `apps/web`, restart both, and verify `/internal/*` is unreachable from public networks (Caddy/firewall rule returning `404`).

### C. Blocking an Abusive Destination Domain Immediately
1. Admin Dashboard -> **Limits & Policies** -> add domain to **Blocked Domains Denylist** -> click **Save & Sync Gateway**.
2. Confirm the **Gateway Synced** badge appears; new streams to the domain and its subdomains are blocked immediately.

### D. Post-Incident Review
1. Inspect `audit_logs` and sanitized `error_events` (zero PII) to construct an accurate timeline.
2. Add a regression test in `packages/shared/src/security/` or `apps/gateway/src/preprod-security-load.test.ts` covering the attack vector before resuming normal operations.
3. Run `pnpm audit --audit-level=high`, `pnpm test`, and `pnpm test:e2e` before re-deploying.
