# Afaq (أفق) — Integrated Web Proxy Browser Platform

An independent, security-first, bilingual (Arabic `RTL` / English `LTR`) Web Proxy Browser platform built as a modular `pnpm` monorepo and optimized across Desktop, Mobile, and **Samsung Galaxy Tab A11**.

## Implemented Modules (Version 1)

- **Unit 1 — Smart Proxy Browser (`/ar/browser`, `/en/browser`):** Scramjet v2 (`libcurl` & `epoxy` WASM TLS transports), smart omnibox, switchable search engines, isolated tabs, local IndexedDB bookmarks/folders/JSON import-export, session restoration, and streaming Service Worker downloads.
- **Unit 2 — Quick Access:** Curated New Tab shortcuts (YouTube, TikTok, educational portals) + full custom shortcut CRUD & touch-friendly reordering persisted in IndexedDB.
- **Unit 5 — Settings & Privacy (`/ar/settings`, `/en/settings`):** Default search engine, session restore & clear-on-exit controls, live Scramjet tracker blocking & Referer stripping, genuine selective/full browsing data wipe (`CacheStorage`, `__scramjet_controller`, `IndexedDB`), theme/accent/font/density customization, and instant Arabic/English switching.
- **Unit 6 — Admin Dashboard (`/ar/admin`, `/en/admin`):** RBAC-protected console (`401`/`403`), user management with instant live Wisp revocation/ban, live `apps/gateway` performance telemetry (WebSockets, streams, memory, CPU %, latency), privacy-preserving usage aggregates, sanitized error monitor, live policy & denylist sync, and immutable `audit_logs`.
- **Hardened Wisp Gateway (`apps/gateway`):** Mandatory HMAC-SHA256 signed tickets (`<= 120s`), strict `Origin` check, exhaustive SSRF & DNS-rebinding IP pinning, port allowlist (`80`/`443`), UDP blocking, per-user concurrency/bandwidth quotas, and Zero-PII Pino redaction.

> Units 3 (Cross-Device WebRTC File Transfer UI) and 4 (QUREO Educational Assistant UI) are planned for **Version 2 (`v2`)**, while their quota enforcement guards are already active in Version 1.

## Quick Local Tryout

```bash
pnpm install
pnpm build
pnpm run start:local
```

Open `http://127.0.0.1:3000/ar` (see [docs/local-testing-guide.md](./docs/local-testing-guide.md) for demo accounts and **Samsung Galaxy Tab A11** USB testing instructions).

## Verification & Pre-Production Commands

```bash
pnpm build            # Build all 4 workspace packages & sync Scramjet assets
pnpm typecheck        # Strict TypeScript check across workspace
pnpm lint             # ESLint across workspace
pnpm test             # Vitest unit, security, load & real PostgreSQL integration tests
pnpm test:e2e         # Playwright E2E across Desktop, Galaxy Tab A11 & Mobile
pnpm audit:deps       # High/critical dependency vulnerability audit
pnpm check:prod-env   # Validate production env & Cloudflare compliance
```

## Engineering & Operations Documentation

- [Local Testing Guide (incl. Galaxy Tab A11)](./docs/local-testing-guide.md)
- [100% Free Cloud Deployment Guide (Neon + Render Free + Vercel Free)](./docs/free-cloud-deployment.md)
- [Pre-Production Go / No-Go Audit Report](./docs/pre-production-gate-report.md)
- [Production Deployment & Cloudflare Compliance Guide](./docs/deployment-guide.md)
- [Operations Runbook](./docs/operations-runbook.md)
- [Neon PostgreSQL Backup & Recovery Guide](./docs/neon-backup-recovery.md)
- [Security Incident Response Playbook](./docs/security-incident-response.md)

## Licensing

This repository is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**. See [LICENSE](./LICENSE) and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
