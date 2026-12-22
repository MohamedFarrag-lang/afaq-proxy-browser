# Third-Party Open-Source Notices

This project (**Afaq — Integrated Web Proxy Browser Platform**) is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** (see `LICENSE`), ensuring full compliance with upstream copyleft components integrated across the platform phases.

Below is the complete inventory of third-party open-source dependencies actively integrated into **Afaq v1** across `apps/web`, `apps/gateway`, `packages/shared`, and `packages/db`, along with their upstream licenses.

---

## Active Dependencies (Afaq v1)

| Package | Upstream Repository / Project | License | Role |
| :--- | :--- | :--- | :--- |
| `next` | Vercel (`vercel/next.js`) | MIT | Full-stack React App Router framework |
| `react`, `react-dom` | Meta (`facebook/react`) | MIT | UI rendering library |
| `next-intl` | Jan Amann (`amannn/next-intl`) | MIT | Arabic (RTL) & English (LTR) internationalization |
| `tailwindcss`, `@tailwindcss/postcss` | Tailwind Labs (`tailwindlabs/tailwindcss`) | MIT | Utility-first CSS framework |
| `lucide-react` | Lucide Contributors (`lucide-icons/lucide`) | ISC | Crisp vector iconography (bundled locally) |
| `@fontsource/ibm-plex-sans-arabic` | IBM Plex / Fontsource | OFL-1.1 | Self-hosted Arabic UI typeface (COEP-safe) |
| `@fontsource/plus-jakarta-sans` | Tokotype / Fontsource | OFL-1.1 | Self-hosted Latin UI typeface (COEP-safe) |
| `@fontsource/jetbrains-mono` | JetBrains / Fontsource | OFL-1.1 | Self-hosted monospace typeface (COEP-safe) |
| `fastify` | Fastify (`fastify/fastify`) | MIT | High-performance Node.js HTTP server for gateway |
| `ws` | websockets (`websockets/ws`) | MIT | Node.js WebSocket server implementation |
| `pino` | Pino (`pinojs/pino`) | MIT | Low-overhead structured JSON logger with redaction |
| `zod` | Colin McDonnell (`colinhacks/zod`) | MIT | Runtime schema validation |
| `typescript` | Microsoft (`microsoft/TypeScript`) | Apache-2.0 | Static type checker |
| `vitest` | Vitest (`vitest-dev/vitest`) | MIT | Unit & integration test runner |
| `@playwright/test` | Microsoft (`microsoft/playwright`) | Apache-2.0 | Automated cross-viewport E2E test runner |
| `eslint`, `typescript-eslint` | OpenJS / typescript-eslint | MIT | Static code analysis & linting |
| `drizzle-orm`, `drizzle-kit` | Drizzle Team (`drizzle-team/drizzle-orm`) | Apache-2.0 | Type-safe PostgreSQL ORM & SQL migrations (Phase 1) |
| `@neondatabase/serverless` | Neon (`neondatabase/serverless`) | MIT | Neon PostgreSQL serverless driver (Phase 1) |
| `pg` | node-postgres (`brianc/node-postgres`) | MIT | Local & standard PostgreSQL TCP driver (Phase 1) |
| `better-auth` | Better Auth (`better-auth/better-auth`) | MIT | Session auth, password hashing, Admin RBAC & Turnstile plugin (Phase 1) |
| `@mercuryworkshop/wisp-js` | Mercury Workshop (`wisp-js`) | **LGPL-3.0** | Wisp protocol server & binary packet layer wrapped by hardened gateway (Phase 2) |
| `@mercuryworkshop/scramjet` | Mercury Workshop (`MercuryWorkshop/scramjet`) | **AGPL-3.0** | Interception-based WebAssembly HTML/CSS/JS rewriter & fetch engine (Phase 3) |
| `@mercuryworkshop/scramjet-controller` | Mercury Workshop (`MercuryWorkshop/scramjet`) | **AGPL-3.0** | Service Worker & iframe frame controller for Scramjet v2 (Phase 3) |
| `@mercuryworkshop/proxy-transports` | Mercury Workshop (`proxy-transports`) | MIT | Unified proxy transport interface (Phase 3) |
| `@mercuryworkshop/libcurl-transport` (`libcurl.js`) | `ading2210/libcurl.js` / Mercury Workshop | **LGPL-3.0** | Primary WASM TLS 1.3 + HTTP/2 Wisp client transport (Phase 3) |
| `@mercuryworkshop/epoxy-transport` (`epoxy-tls`) | Mercury Workshop (`epoxy-tls`) | **AGPL-3.0** | Secondary Rust WASM TLS Wisp transport (Phase 3) |
| `idb` | Jake Archibald (`jakearchibald/idb`) | ISC | Lightweight typed IndexedDB wrapper for local-first storage (Phase 3) |

---

## Reference Specifications

| Specification | Upstream Project | License | Role |
| :--- | :--- | :--- | :--- |
| `wisp-protocol` (specification) | Mercury Workshop (`wisp-protocol`) | **CC-BY-4.0** | Active Reference (Phase 2+) |

All original copyright notices and license texts of third-party packages are preserved in their respective distributions and `node_modules` packages.
