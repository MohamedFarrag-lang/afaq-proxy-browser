# Phase 4 — Unit 2 (Quick Access) & Unit 5 (Settings & Privacy) Engineering Documentation

## Scope Delivered
Phase 4 delivers the Quick Access hub on the New Tab page, a complete Settings & Privacy console with genuine runtime behavior (zero fake toggles), a real selective/full Browsing Data Wipe engine, and dedicated **Samsung Galaxy Tab A11** tablet ergonomics across Portrait (`800x1340`, `533x893` DPR 1.5) and Landscape (`1340x800`, `893x533`) viewports.

## Key Modules Implemented

1. **Quick Access (`apps/web/src/modules/quick-access/QuickAccessGrid.tsx` & `storage.ts` v2):**
   - Upgrades `afaq_browser_v1` IndexedDB schema non-destructively to v2 with a dedicated `quick_shortcuts` object store (`by-order` index).
   - Auto-seeds curated default shortcuts (YouTube, TikTok, QUREO, MDN Web Docs, Khan Academy, W3Schools) once on first launch, with safe local icons/monograms (zero external favicon leaks, COEP-safe).
   - Full CRUD (Add, Edit, Delete, Reset Defaults) + both **touch-friendly step reordering buttons** (for Android tablets like Galaxy Tab A11) and desktop drag-and-drop.
   - New Tab search form bound live to the active Default Search Engine.

2. **Real Settings & Privacy Enforcement (`SettingsWorkspace.tsx`, `trackers.ts`, `privacy.ts`, `engine.ts`):**
   - **Search & Session Restore:** Changing the default search engine immediately updates New Tab and Omnibox search routing; toggling "Restore open tabs" OFF clears saved `session_state` and starts future reloads with a clean single New Tab; "Clear on exit" wipes `session_state` on `pagehide`.
   - **Live Scramjet Privacy Hooks:** `ScramjetBrowserEngine.attachFrame()` taps `$scramjet.Tap.tap(frame.hooks.fetch.request)` to block analytics/tracker domains (`isTrackerHostname()`) with `204` early responses and strip outgoing `Referer` headers in real time.
   - **Real Browsing Data Wipe (`privacy.ts`):** Selectively or completely empties `CacheStorage`, Scramjet's persisted cookie database (`__scramjet_controller`), `sessionStorage`, and Afaq's IndexedDB stores (`session_state`, `bookmarks`, `bookmark_folders`, `downloads`, `quick_shortcuts`, `preferences`).
   - **Appearance & Language:** Live Light/Dark/System theme, 4 Accent presets (`emerald`, `ocean`, `amber`, `violet`), UI density (`comfortable`, `compact`), Font Scale (`sm`, `md`, `lg`), and instant Arabic (`RTL`) ↔ English (`LTR`) switching bootstrapped before paint to avoid FOUC.

3. **Samsung Galaxy Tab A11 Optimization:**
   - Dedicated `tablet-tab-a11` Playwright project (`800x1340`, `hasTouch: true`) plus multi-viewport testing covering `800x1340`, `533x893`, `1340x800`, `893x533`, `1280x800`, and `390x844` in both `RTL` and `LTR`.
   - `>= 44px` (`h-11` / `min-h-11`) touch targets on browser navigation, settings switches, and shortcut management controls.
   - Overlay slide-over drawers on viewports `< 1024px` (Mobile & Tab A11 Portrait), `touch-action: manipulation`, `overscroll-behavior-y: contain`, `100dvh` layout sizing, and mobile/tablet `inputMode` + `enterKeyHint` hints.
