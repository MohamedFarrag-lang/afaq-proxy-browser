# Phase 0 — Foundation Engineering Documentation

## Scope Delivered
Phase 0 establishes the modular `pnpm` monorepo foundation, design system, internationalization (`ar` RTL / `en` LTR), self-hosted typography (`COOP/COEP`-compatible), fail-closed gateway skeleton, automated test harnesses, and open-source licensing baseline.

## Workspace Packages

| Package | Path | Responsibility |
| :--- | :--- | :--- |
| `@afaq/shared` | `packages/shared` | Supported locales (`ar`, `en`), text direction helpers, theme preference resolution, Zod health schemas, and the platform module registry. |
| `@afaq/db` | `packages/db` | Strict `DATABASE_URL` validation for Neon/PostgreSQL with zero-secret error messages and redacted startup diagnostics. |
| `@afaq/gateway` | `apps/gateway` | Fastify HTTP server (`/health`), Pino logger with automatic redaction of credentials and URLs, and fail-closed `ws` WebSocket upgrade enforcement (`Origin` + path checks). |
| `@afaq/web` | `apps/web` | Next.js App Router frontend with Tailwind CSS v4, `next-intl` locale routing via `src/proxy.ts`, self-hosted Fontsource typography, Dark/Light/System theme provider, reusable overflow-safe UI primitives, and `/api/health`. |

## Security & Quality Foundations Active in Phase 0
- **Cross-Origin Isolation & Security Headers (`apps/web/next.config.ts`):** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `poweredByHeader: false`.
- **Zero External Asset Leakage:** Fonts (`IBM Plex Sans Arabic`, `Plus Jakarta Sans`, `JetBrains Mono`) and icons (`lucide-react`) are bundled locally so `COEP` remains intact and client IPs are not leaked to font CDNs.
- **Zero-PII Gateway Logging:** `apps/gateway/src/logger.ts` redacts `authorization`, `cookie`, `password`, `token`, `ticket`, `passphrase`, `apiKey`, `secret`, `targetUrl`, and strips query strings from logged paths.
- **Fail-Closed WebSocket Surface:** `apps/gateway/src/server.ts` rejects unauthorized origins with `403` and unknown upgrade paths with `404`.
- **Licensing Baseline:** Full GNU AGPL-3.0 text in `LICENSE` plus dependency inventory in `THIRD_PARTY_NOTICES.md`.
