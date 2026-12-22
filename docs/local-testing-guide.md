# Local Testing Guide — Afaq (أفق)

This guide explains how to run and test the complete Afaq platform locally on your machine and on a **Samsung Galaxy Tab A11** tablet before deploying to production.

---

## 1. Quick Start (Single Command)

Ensure dependencies are installed and built once:

```bash
cd /home/mohamed/.gemini/antigravity/scratch/proxy-browser-platform
pnpm build
pnpm run start:local
```

What `pnpm run start:local` does automatically:
1. Initializes and starts a persistent local PostgreSQL 18 database inside `.local-dev/pg/` on port `5439` (ignored by Git; skipped if you pass your own `DATABASE_URL`).
2. Applies all Drizzle SQL migrations (`packages/db/drizzle/`).
3. Generates unique local random secrets inside `.local-dev/dev-secrets.json` (`0600` permissions).
4. Starts the hardened Wisp Gateway (`apps/gateway`) on `ws://127.0.0.1:4000`.
5. Starts the Next.js Web App (`apps/web`) on `http://127.0.0.1:3000`.
6. Seeds two local 5-digit numeric demo accounts on first launch (supports both English `0-9` and Arabic `٠-٩` keypad digits):
   - **Admin:** `10001` / `55001`
   - **Student:** `20002` / `55002`

Press `Ctrl+C` at any time to stop the web app, Wisp gateway, and local PostgreSQL cleanly.

---

## 2. Walkthrough Checklist for Local Testing

1. **Landing & Bilingual Theme Check:**
   - Open `http://127.0.0.1:3000` -> automatically redirects to `/ar` (Arabic RTL).
   - Switch Dark / Light / System themes and toggle `العربية ↔ English`.
2. **Authentication (`/ar/auth`):**
   - Sign in using the 5-digit numeric Student code (`20002` / `55002`) or Admin code (`10001` / `55001`). Standard email accounts are also supported.
   - Arabic-Indic keypad digits (e.g., `١٠٠٠١` / `٥٥٠٠١`) are normalized automatically for Galaxy Tab A11 touch keyboards.
3. **Proxy Browser & Quick Access (`/ar/browser`):**
   - Confirm the status pill turns green (`متصل بأمان · libcurl`).
   - Click Quick Access cards (YouTube, TikTok, QUREO, MDN, Khan Academy, W3Schools) or add/edit/reorder your own custom shortcuts.
   - Open multiple tabs, test Back / Forward / Reload, save bookmarks in folders, reload the page to verify IndexedDB tab restoration.
4. **Settings & Privacy (`/ar/settings`):**
   - Change the default search engine (DuckDuckGo / Google / Bing / Brave), toggle Restore Tabs, toggle Block Trackers & Strip Referer, switch `libcurl ↔ epoxy`, customize accent color / font size / touch density, and test selective or full **Clear Browsing Data**.
5. **Admin Dashboard (`/ar/admin`):**
   - While signed in as Student (`20002`), visiting `/ar/admin` shows **Access Denied (HTTP 403)**.
   - Sign in as Admin (`10001` / `55001`) and open `/ar/admin` to test:
     - **Users:** search, promote/demote role, ban/unban (immediately terminates live Wisp WebSockets), revoke sessions, edit per-user quotas.
     - **Live Performance:** inspect active WebSockets, streams, memory (RSS/Heap), CPU %, Event Loop P95, and RTT directly from `apps/gateway`.
     - **Usage Stats:** view privacy-preserving daily SVG charts (`usage_daily_aggregates`).
     - **Errors:** filter and purge sanitized errors (`error_events`).
     - **Limits & Policies:** update global proxy/transfer/QUREO caps and blocked domains with instant gateway sync.
     - **Audit Log:** inspect every recorded administrative action.

---

## 3. Testing Directly on Samsung Galaxy Tab A11

Because Scramjet v2 relies on **Service Workers** and **COOP/COEP (`SharedArrayBuffer` / WebAssembly)**, Chrome on Android requires a **Secure Context** (`https://` or `http://localhost`). Plain LAN IPs like `http://192.168.1.x:3000` are NOT treated as Secure Contexts by Chrome.

### Recommended Method: USB `adb reverse` (Zero Certificates, Full Service Worker Support)
1. Enable **USB Debugging** on your Samsung Galaxy Tab A11 and connect it via USB.
2. Start Afaq locally on your PC:
   ```bash
   pnpm run start:local
   ```
3. Forward both local ports over USB:
   ```bash
   adb reverse tcp:3000 tcp:3000
   adb reverse tcp:4000 tcp:4000
   ```
4. Open Chrome on your **Galaxy Tab A11** and navigate to:
   - `http://localhost:3000/ar`
5. Test both **Portrait (`800×1340`)** and **Landscape (`1340×800`)** orientations — Service Workers, Scramjet WASM, Quick Access touch reordering, overlay drawers, Settings, and Admin Dashboard work natively!

### Alternative Method: Free Local HTTPS (Wi-Fi)
If you prefer wireless testing without USB, expose `127.0.0.1:3000` and `127.0.0.1:4000` behind a local TLS reverse proxy (e.g., Caddy with local CA or `mkcert`) and set `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL`, `ALLOWED_ORIGINS`, and `GATEWAY_PUBLIC_URL=wss://...` accordingly.
