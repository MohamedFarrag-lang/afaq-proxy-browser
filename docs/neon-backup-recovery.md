# Neon PostgreSQL Backup, Branching & Recovery Guide

## 1. Data Inventory (Privacy-by-Design)

Afaq stores **zero browsing history, zero visited URLs, zero bookmarks, and zero file contents** in PostgreSQL (bookmarks, tabs, downloads history, and custom shortcuts stay exclusively in the user's browser `IndexedDB`).

PostgreSQL tables (`packages/db/src/schema.ts`):
- **Identity & Auth:** `users`, `sessions`, `accounts`, `verifications`
- **Quotas & Policies:** `user_quotas`, `system_policies`
- **Privacy-Preserving Telemetry & Security:** `usage_daily_aggregates`, `error_events`, `audit_logs`

---

## 2. Neon Built-In Point-in-Time Recovery (PITR) & Branching

Neon retains continuous WAL history (up to the retention window of your Neon plan, 24h on Free Tier):

1. **Before Every Schema Migration:**
   - Create an instant copy-on-write backup branch from `main` in Neon Console or via Neon CLI:
     ```bash
     neonctl branches create --parent main --name pre-migration-$(date +%Y%m%d-%H%M)
     ```
2. **Instant Point-in-Time Restore (Accidental Deletion / Bad Migration):**
   - Create a recovery branch targeting the exact timestamp prior to the incident:
     ```bash
     neonctl branches create --parent main --timestamp 2026-12-22T05:00:00Z --name recovery-branch
     ```
   - Verify row counts (`users`, `system_policies`, `audit_logs`) on `recovery-branch`, then swap `DATABASE_URL` or promote the branch.

---

## 3. Automated Logical Backups (`pg_dump` — Off-Neon Cold Copy)

For compliance and long-term retention beyond Free Tier PITR windows, run encrypted daily `pg_dump` backups:

```bash
# Export compressed custom-format dump (never commit dumps to Git)
pg_dump "$DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="afaq-backup-$(date -u +%Y%m%dT%H%M%SZ).dump"

# Optional symmetric encryption before off-site storage
gpg --symmetric --cipher-algo AES256 "afaq-backup-*.dump"
```

### Restore Verification Procedure (Test Monthly)
1. Provision a clean temporary Neon branch or local PostgreSQL database.
2. Restore the dump:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-acl \
     --dbname="$TEST_RESTORE_DATABASE_URL" \
     afaq-backup-YYYYMMDDTHHMMSSZ.dump
   ```
3. Verify schema & table integrity:
   ```sql
   SELECT table_name
   FROM information_schema.tables
   WHERE table_schema = 'public'
   ORDER BY table_name;
   ```
4. Confirm `users`, `user_quotas`, `system_policies`, and `audit_logs` counts match expected production totals.
