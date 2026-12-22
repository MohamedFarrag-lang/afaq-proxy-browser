# Phase 3 — Unit 1: Web Proxy Browser (Scramjet v2 + Libcurl/Epoxy) Engineering Documentation

## Scope Delivered
Phase 3 integrates the official Scramjet v2 stack (`@mercuryworkshop/scramjet@2.1.0`, `@mercuryworkshop/scramjet-controller@0.1.0`, `@mercuryworkshop/proxy-transports@1.0.2`, `@mercuryworkshop/libcurl-transport@2.0.6`, and `@mercuryworkshop/epoxy-transport@3.0.2`) into `apps/web` with a complete multi-tab browser UI, local-first `IndexedDB` storage, automatic Wisp ticket rotation, and streaming download interception.

## Key Modules Implemented

1. **Automated Asset Synchronization (`apps/web/scripts/copy-scramjet-assets.mjs` & `apps/web/public/sw.js`):**
   - Copies all 8 required Scramjet WASM, Controller, and Transport bundles into `apps/web/public/scramjet/` automatically on `predev` and `prebuild`.
   - `public/sw.js` delegates matching `/~/sj/` fetch events cleanly to `$scramjetController.shouldRoute(event)` / `route(event)`.
   - `apps/web/next.config.ts` serves `/sw.js` with `Service-Worker-Allowed: /` and `Cache-Control: no-cache`, and permits `'wasm-unsafe-eval'` and `frame-ancestors 'self'` for same-origin proxied frames.

2. **Non-Blocking Scramjet Runtime Engine (`apps/web/src/modules/browser/engine.ts`):**
   - Registers `/sw.js` without blocking page render; exposes live status (`registering_sw`, `authenticating`, `loading_engine`, `ready`, `auth_required`, `error`) with exponential-backoff retry.
   - Fetches short-lived 120s HMAC-SHA256 Wisp tickets via `POST /api/proxy/ticket`, connects via path-encoded `/wisp/t/<ticket>/` (compatible with both `LibcurlClient` and `EpoxyTransport`), and silently refreshes & hot-swaps the transport via `controller.setTransport()` at 75% TTL.
   - Taps `$scramjet.Tap.tap(frame.hooks.fetch.response, ...)` to track real document navigations and intercept downloadable files (`Content-Disposition: attachment` or binary MIME types) with streaming progress, configurable MB caps, filename sanitization (anti-traversal & anti-RLO spoofing), and `204 No Content` frame preservation.

3. **Smart Omnibox & Local-First IndexedDB (`omnibox.ts`, `storage.ts`, `downloads.ts`):**
   - Smart Omnibox distinguishes `http`/`https` URLs, bare domains (auto-upgraded to `https://`), and search queries across 5 switchable search engines while blocking `javascript:`, `file:`, `data:`, `vbscript:`, `blob:`, and obfuscated schemes.
   - `IndexedDB` (`afaq_browser_v1` via `idb`) stores bookmarks, folders, safe JSON import/export, active multi-tab sessions, downloads history, and browser preferences strictly on the user's device.

4. **Browser Workspace UI (`apps/web/src/app/[locale]/browser/page.tsx` & `ProxyBrowserWorkspace.tsx`):**
   - Multi-tab bar with keyboard shortcuts (`Alt+T`, `Alt+W`, `Ctrl+L`, `Alt+Left/Right`), Back/Forward/Reload/Home/Fullscreen controls, Bookmarks drawer, Downloads drawer, transport switcher (`libcurl` / `epoxy`), and transparent capability/DRM notices.
