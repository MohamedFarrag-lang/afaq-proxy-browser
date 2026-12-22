import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  DEFAULT_SEARCH_ENGINE,
  isSafeWebUrl,
  isSearchEngineId,
  type SearchEngineId,
} from "./omnibox";

export const BROWSER_DB_NAME = "afaq_browser_v1";
export const BROWSER_DB_VERSION = 2;

export type ProxyTransportId = "libcurl" | "epoxy";

export const ACCENT_PRESETS = ["emerald", "ocean", "amber", "violet"] as const;
export type AccentPreset = (typeof ACCENT_PRESETS)[number];

export const UI_DENSITIES = ["comfortable", "compact"] as const;
export type UiDensity = (typeof UI_DENSITIES)[number];

export const FONT_SCALES = ["sm", "md", "lg"] as const;
export type FontScale = (typeof FONT_SCALES)[number];

export const SHORTCUT_CATEGORIES = ["media", "education", "custom"] as const;
export type ShortcutCategory = (typeof SHORTCUT_CATEGORIES)[number];

export const SHORTCUT_ACCENTS = [
  "teal",
  "rose",
  "indigo",
  "amber",
  "emerald",
  "slate",
] as const;
export type ShortcutAccent = (typeof SHORTCUT_ACCENTS)[number];

export const APPEARANCE_STORAGE_KEY = "afaq.appearance";

export interface BookmarkFolder {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
}

export interface BookmarkItem {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly folderId: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface QuickShortcut {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly url: string;
  readonly category: ShortcutCategory;
  readonly accent: ShortcutAccent;
  readonly order: number;
  readonly isDefault: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface PersistedTab {
  readonly id: string;
  readonly title: string;
  readonly url: string | null;
  readonly history: readonly string[];
  readonly historyIndex: number;
}

export interface PersistedSessionState {
  readonly id: "active_session";
  readonly tabs: readonly PersistedTab[];
  readonly activeTabId: string | null;
  readonly updatedAt: number;
}

export type DownloadStatus =
  | "in_progress"
  | "completed"
  | "blocked_size"
  | "failed";

export interface DownloadRecord {
  readonly id: string;
  readonly filename: string;
  readonly sourceUrl: string;
  readonly mimeType: string;
  readonly bytesReceived: number;
  readonly totalBytes: number | null;
  readonly status: DownloadStatus;
  readonly errorMessage?: string;
  readonly startedAt: number;
  readonly completedAt?: number;
}

export interface BrowserPreferences {
  readonly searchEngine: SearchEngineId;
  readonly restoreSession: boolean;
  readonly transport: ProxyTransportId;
  readonly maxDownloadMb: number;
  readonly blockTrackers: boolean;
  readonly stripReferer: boolean;
  readonly clearOnExit: boolean;
  readonly accentPreset: AccentPreset;
  readonly density: UiDensity;
  readonly fontScale: FontScale;
}

export const DEFAULT_BROWSER_PREFERENCES: BrowserPreferences = {
  searchEngine: DEFAULT_SEARCH_ENGINE,
  restoreSession: true,
  transport: "libcurl",
  maxDownloadMb: 100,
  blockTrackers: true,
  stripReferer: true,
  clearOnExit: false,
  accentPreset: "emerald",
  density: "comfortable",
  fontScale: "md",
};

export const DEFAULT_FOLDER_ID = "default";

export const DEFAULT_QUICK_SHORTCUTS: readonly Omit<
  QuickShortcut,
  "createdAt" | "updatedAt"
>[] = [
  {
    id: "default-youtube",
    title: "YouTube",
    subtitle: "Video & Educational Channels",
    url: "https://www.youtube.com/",
    category: "media",
    accent: "rose",
    order: 0,
    isDefault: true,
  },
  {
    id: "default-tiktok",
    title: "TikTok",
    subtitle: "Short-Form Video Feed",
    url: "https://www.tiktok.com/",
    category: "media",
    accent: "slate",
    order: 1,
    isDefault: true,
  },
  {
    id: "default-qureo",
    title: "QUREO",
    subtitle: "Programming Learning Portal",
    url: "https://qureo.jp/",
    category: "education",
    accent: "indigo",
    order: 2,
    isDefault: true,
  },
  {
    id: "default-mdn",
    title: "MDN Web Docs",
    subtitle: "HTML, CSS & JavaScript Reference",
    url: "https://developer.mozilla.org/",
    category: "education",
    accent: "teal",
    order: 3,
    isDefault: true,
  },
  {
    id: "default-khan",
    title: "Khan Academy",
    subtitle: "Free Math & Computing Courses",
    url: "https://www.khanacademy.org/",
    category: "education",
    accent: "emerald",
    order: 4,
    isDefault: true,
  },
  {
    id: "default-w3schools",
    title: "W3Schools",
    subtitle: "Interactive Coding Tutorials",
    url: "https://www.w3schools.com/",
    category: "education",
    accent: "amber",
    order: 5,
    isDefault: true,
  },
];

interface AfaqBrowserDBSchema extends DBSchema {
  bookmarks: {
    key: string;
    value: BookmarkItem;
    indexes: {
      "by-folder": string;
      "by-updated": number;
    };
  };
  bookmark_folders: {
    key: string;
    value: BookmarkFolder;
  };
  quick_shortcuts: {
    key: string;
    value: QuickShortcut;
    indexes: {
      "by-order": number;
    };
  };
  session_state: {
    key: string;
    value: PersistedSessionState;
  };
  downloads: {
    key: string;
    value: DownloadRecord;
    indexes: {
      "by-started": number;
    };
  };
  preferences: {
    key: string;
    value: {
      readonly key: string;
      readonly value: unknown;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<AfaqBrowserDBSchema>> | null = null;

export function getBrowserDb(): Promise<IDBPDatabase<AfaqBrowserDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<AfaqBrowserDBSchema>(
      BROWSER_DB_NAME,
      BROWSER_DB_VERSION,
      {
        upgrade(db) {
          if (!db.objectStoreNames.contains("bookmarks")) {
            const store = db.createObjectStore("bookmarks", { keyPath: "id" });
            store.createIndex("by-folder", "folderId");
            store.createIndex("by-updated", "updatedAt");
          }
          if (!db.objectStoreNames.contains("bookmark_folders")) {
            db.createObjectStore("bookmark_folders", { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains("quick_shortcuts")) {
            const store = db.createObjectStore("quick_shortcuts", {
              keyPath: "id",
            });
            store.createIndex("by-order", "order");
          }
          if (!db.objectStoreNames.contains("session_state")) {
            db.createObjectStore("session_state", { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains("downloads")) {
            const store = db.createObjectStore("downloads", { keyPath: "id" });
            store.createIndex("by-started", "startedAt");
          }
          if (!db.objectStoreNames.contains("preferences")) {
            db.createObjectStore("preferences", { keyPath: "key" });
          }
        },
      },
    );
  }
  return dbPromise;
}

export async function closeBrowserDbForTesting(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
}

/* =========================== Bookmarks & Folders =========================== */

export async function listBookmarkFolders(): Promise<BookmarkFolder[]> {
  const db = await getBrowserDb();
  const folders = await db.getAll("bookmark_folders");
  return folders.sort((a, b) => a.createdAt - b.createdAt);
}

export async function upsertBookmarkFolder(
  folder: BookmarkFolder,
): Promise<BookmarkFolder> {
  const cleanName = folder.name.trim().slice(0, 60);
  if (!cleanName) {
    throw new Error("Folder name cannot be empty");
  }
  const db = await getBrowserDb();
  const next: BookmarkFolder = { ...folder, name: cleanName };
  await db.put("bookmark_folders", next);
  return next;
}

export async function deleteBookmarkFolder(folderId: string): Promise<void> {
  if (folderId === DEFAULT_FOLDER_ID) return;
  const db = await getBrowserDb();
  const tx = db.transaction(["bookmark_folders", "bookmarks"], "readwrite");
  const bookmarksInFolder = await tx
    .objectStore("bookmarks")
    .index("by-folder")
    .getAll(folderId);
  for (const item of bookmarksInFolder) {
    await tx.objectStore("bookmarks").put({
      ...item,
      folderId: DEFAULT_FOLDER_ID,
      updatedAt: Date.now(),
    });
  }
  await tx.objectStore("bookmark_folders").delete(folderId);
  await tx.done;
}

export async function listBookmarks(): Promise<BookmarkItem[]> {
  const db = await getBrowserDb();
  const items = await db.getAll("bookmarks");
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function upsertBookmark(
  item: BookmarkItem,
): Promise<BookmarkItem> {
  if (!isSafeWebUrl(item.url)) {
    throw new Error("Bookmark URL must be a safe http:// or https:// URL");
  }
  const db = await getBrowserDb();
  const sanitized: BookmarkItem = {
    ...item,
    title: item.title.trim().slice(0, 120) || item.url,
    folderId: item.folderId || DEFAULT_FOLDER_ID,
  };
  await db.put("bookmarks", sanitized);
  return sanitized;
}

export async function deleteBookmark(id: string): Promise<void> {
  const db = await getBrowserDb();
  await db.delete("bookmarks", id);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseExportedBookmarks(
  decoded: unknown,
): { folders: BookmarkFolder[]; bookmarks: BookmarkItem[] } | null {
  if (!isRecord(decoded) || decoded.version !== 1) return null;
  if (!Array.isArray(decoded.folders) || !Array.isArray(decoded.bookmarks)) {
    return null;
  }
  if (decoded.folders.length > 200 || decoded.bookmarks.length > 2_000) {
    return null;
  }

  const folders: BookmarkFolder[] = [];
  for (const raw of decoded.folders) {
    if (
      !isRecord(raw) ||
      typeof raw.id !== "string" ||
      raw.id.length < 1 ||
      raw.id.length > 64 ||
      typeof raw.name !== "string" ||
      raw.name.length < 1 ||
      raw.name.length > 60 ||
      typeof raw.createdAt !== "number" ||
      !Number.isInteger(raw.createdAt) ||
      raw.createdAt < 0
    ) {
      return null;
    }
    folders.push({ id: raw.id, name: raw.name, createdAt: raw.createdAt });
  }

  const bookmarks: BookmarkItem[] = [];
  for (const raw of decoded.bookmarks) {
    if (
      !isRecord(raw) ||
      typeof raw.id !== "string" ||
      raw.id.length < 1 ||
      raw.id.length > 64 ||
      typeof raw.title !== "string" ||
      raw.title.length < 1 ||
      raw.title.length > 120 ||
      typeof raw.url !== "string" ||
      !isSafeWebUrl(raw.url) ||
      typeof raw.folderId !== "string" ||
      raw.folderId.length < 1 ||
      raw.folderId.length > 64 ||
      typeof raw.createdAt !== "number" ||
      !Number.isInteger(raw.createdAt) ||
      raw.createdAt < 0 ||
      typeof raw.updatedAt !== "number" ||
      !Number.isInteger(raw.updatedAt) ||
      raw.updatedAt < 0
    ) {
      return null;
    }
    bookmarks.push({
      id: raw.id,
      title: raw.title,
      url: raw.url,
      folderId: raw.folderId,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    });
  }

  return { folders, bookmarks };
}

export async function exportBookmarksJson(): Promise<string> {
  const [folders, bookmarks] = await Promise.all([
    listBookmarkFolders(),
    listBookmarks(),
  ]);
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      folders,
      bookmarks,
    },
    null,
    2,
  );
}

export async function importBookmarksJson(
  rawJson: string,
): Promise<{ importedFolders: number; importedBookmarks: number }> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid JSON bookmark file");
  }

  const parsed = parseExportedBookmarks(decoded);
  if (!parsed) {
    throw new Error("Bookmark file failed schema or URL safety validation");
  }

  const db = await getBrowserDb();
  const tx = db.transaction(["bookmark_folders", "bookmarks"], "readwrite");
  for (const folder of parsed.folders) {
    await tx.objectStore("bookmark_folders").put(folder);
  }
  for (const item of parsed.bookmarks) {
    await tx.objectStore("bookmarks").put(item);
  }
  await tx.done;

  return {
    importedFolders: parsed.folders.length,
    importedBookmarks: parsed.bookmarks.length,
  };
}

/* ============================= Quick Access ================================ */

async function seedDefaultShortcutsIfNeeded(
  db: IDBPDatabase<AfaqBrowserDBSchema>,
): Promise<void> {
  const meta = await db.get("preferences", "shortcuts_initialized");
  if (meta?.value === true) return;

  const existing = await db.getAll("quick_shortcuts");
  if (existing.length === 0) {
    const now = Date.now();
    const tx = db.transaction(["quick_shortcuts", "preferences"], "readwrite");
    for (const def of DEFAULT_QUICK_SHORTCUTS) {
      await tx.objectStore("quick_shortcuts").put({
        ...def,
        createdAt: now,
        updatedAt: now,
      });
    }
    await tx
      .objectStore("preferences")
      .put({ key: "shortcuts_initialized", value: true });
    await tx.done;
    return;
  }

  await db.put("preferences", { key: "shortcuts_initialized", value: true });
}

export async function listQuickShortcuts(): Promise<QuickShortcut[]> {
  const db = await getBrowserDb();
  await seedDefaultShortcutsIfNeeded(db);
  const all = await db.getAll("quick_shortcuts");
  return all.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export async function upsertQuickShortcut(
  shortcut: QuickShortcut,
): Promise<QuickShortcut> {
  if (!isSafeWebUrl(shortcut.url)) {
    throw new Error("Shortcut URL must be a safe http:// or https:// URL");
  }
  const cleanTitle = shortcut.title.trim().slice(0, 60);
  if (!cleanTitle) {
    throw new Error("Shortcut title cannot be empty");
  }

  const db = await getBrowserDb();
  await seedDefaultShortcutsIfNeeded(db);
  const sanitized: QuickShortcut = {
    ...shortcut,
    title: cleanTitle,
    subtitle: shortcut.subtitle.trim().slice(0, 90),
    category: (SHORTCUT_CATEGORIES as readonly string[]).includes(
      shortcut.category,
    )
      ? shortcut.category
      : "custom",
    accent: (SHORTCUT_ACCENTS as readonly string[]).includes(shortcut.accent)
      ? shortcut.accent
      : "teal",
  };
  await db.put("quick_shortcuts", sanitized);
  return sanitized;
}

export async function deleteQuickShortcut(id: string): Promise<void> {
  const db = await getBrowserDb();
  await db.delete("quick_shortcuts", id);
}

export async function reorderQuickShortcuts(
  orderedIds: readonly string[],
): Promise<QuickShortcut[]> {
  const db = await getBrowserDb();
  const existing = await db.getAll("quick_shortcuts");
  const map = new Map(existing.map((item) => [item.id, item]));
  const now = Date.now();

  const tx = db.transaction("quick_shortcuts", "readwrite");
  let index = 0;
  for (const id of orderedIds) {
    const item = map.get(id);
    if (!item) continue;
    await tx.objectStore("quick_shortcuts").put({
      ...item,
      order: index,
      updatedAt: now,
    });
    map.delete(id);
    index += 1;
  }
  for (const leftover of map.values()) {
    await tx.objectStore("quick_shortcuts").put({
      ...leftover,
      order: index,
      updatedAt: now,
    });
    index += 1;
  }
  await tx.done;

  return listQuickShortcuts();
}

export async function resetQuickShortcutsToDefaults(): Promise<QuickShortcut[]> {
  const db = await getBrowserDb();
  const now = Date.now();
  const tx = db.transaction(["quick_shortcuts", "preferences"], "readwrite");
  await tx.objectStore("quick_shortcuts").clear();
  for (const def of DEFAULT_QUICK_SHORTCUTS) {
    await tx.objectStore("quick_shortcuts").put({
      ...def,
      createdAt: now,
      updatedAt: now,
    });
  }
  await tx
    .objectStore("preferences")
    .put({ key: "shortcuts_initialized", value: true });
  await tx.done;
  return listQuickShortcuts();
}

/* ============================= Session & Downloads ========================= */

export async function saveSessionState(
  tabs: readonly PersistedTab[],
  activeTabId: string | null,
): Promise<void> {
  const db = await getBrowserDb();
  await db.put("session_state", {
    id: "active_session",
    tabs: tabs.map((tab) => ({
      ...tab,
      url: tab.url && isSafeWebUrl(tab.url) ? tab.url : null,
      history: tab.history.filter(isSafeWebUrl),
    })),
    activeTabId,
    updatedAt: Date.now(),
  });
}

export async function loadSessionState(): Promise<PersistedSessionState | null> {
  const db = await getBrowserDb();
  const state = await db.get("session_state", "active_session");
  return state ?? null;
}

export async function clearSessionState(): Promise<void> {
  const db = await getBrowserDb();
  await db.delete("session_state", "active_session");
}

export async function listDownloads(): Promise<DownloadRecord[]> {
  const db = await getBrowserDb();
  const records = await db.getAll("downloads");
  return records.sort((a, b) => b.startedAt - a.startedAt);
}

export async function upsertDownload(record: DownloadRecord): Promise<void> {
  const db = await getBrowserDb();
  await db.put("downloads", record);
}

export async function clearDownloads(): Promise<void> {
  const db = await getBrowserDb();
  await db.clear("downloads");
}

/* ============================== Preferences ================================ */

export function normalizeBrowserPreferences(value: unknown): BrowserPreferences {
  if (!isRecord(value)) return DEFAULT_BROWSER_PREFERENCES;

  const searchEngine =
    typeof value.searchEngine === "string" && isSearchEngineId(value.searchEngine)
      ? value.searchEngine
      : DEFAULT_SEARCH_ENGINE;

  const restoreSession =
    typeof value.restoreSession === "boolean"
      ? value.restoreSession
      : DEFAULT_BROWSER_PREFERENCES.restoreSession;

  const transport: ProxyTransportId =
    value.transport === "epoxy" ? "epoxy" : "libcurl";

  const maxDownloadMb =
    typeof value.maxDownloadMb === "number" &&
    Number.isInteger(value.maxDownloadMb) &&
    value.maxDownloadMb >= 10 &&
    value.maxDownloadMb <= 500
      ? value.maxDownloadMb
      : DEFAULT_BROWSER_PREFERENCES.maxDownloadMb;

  const blockTrackers =
    typeof value.blockTrackers === "boolean"
      ? value.blockTrackers
      : DEFAULT_BROWSER_PREFERENCES.blockTrackers;

  const stripReferer =
    typeof value.stripReferer === "boolean"
      ? value.stripReferer
      : DEFAULT_BROWSER_PREFERENCES.stripReferer;

  const clearOnExit =
    typeof value.clearOnExit === "boolean"
      ? value.clearOnExit
      : DEFAULT_BROWSER_PREFERENCES.clearOnExit;

  const accentPreset: AccentPreset =
    typeof value.accentPreset === "string" &&
    (ACCENT_PRESETS as readonly string[]).includes(value.accentPreset)
      ? (value.accentPreset as AccentPreset)
      : DEFAULT_BROWSER_PREFERENCES.accentPreset;

  const density: UiDensity =
    typeof value.density === "string" &&
    (UI_DENSITIES as readonly string[]).includes(value.density)
      ? (value.density as UiDensity)
      : DEFAULT_BROWSER_PREFERENCES.density;

  const fontScale: FontScale =
    typeof value.fontScale === "string" &&
    (FONT_SCALES as readonly string[]).includes(value.fontScale)
      ? (value.fontScale as FontScale)
      : DEFAULT_BROWSER_PREFERENCES.fontScale;

  return {
    searchEngine,
    restoreSession,
    transport,
    maxDownloadMb,
    blockTrackers,
    stripReferer,
    clearOnExit,
    accentPreset,
    density,
    fontScale,
  };
}

export async function loadBrowserPreferences(): Promise<BrowserPreferences> {
  const db = await getBrowserDb();
  const row = await db.get("preferences", "browser");
  if (!row) return DEFAULT_BROWSER_PREFERENCES;
  return normalizeBrowserPreferences(row.value);
}

export async function saveBrowserPreferences(
  prefs: BrowserPreferences,
): Promise<BrowserPreferences> {
  const validated = normalizeBrowserPreferences(prefs);
  const db = await getBrowserDb();
  await db.put("preferences", { key: "browser", value: validated });
  syncAppearanceToLocalCache(validated);
  return validated;
}

export function applyAppearanceToDocument(prefs: {
  readonly accentPreset: AccentPreset;
  readonly density: UiDensity;
  readonly fontScale: FontScale;
}): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.accent = prefs.accentPreset;
  root.dataset.density = prefs.density;
  root.dataset.fontScale = prefs.fontScale;
}

export function syncAppearanceToLocalCache(prefs: BrowserPreferences): void {
  if (typeof window === "undefined") return;
  applyAppearanceToDocument(prefs);
  try {
    window.localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({
        accentPreset: prefs.accentPreset,
        density: prefs.density,
        fontScale: prefs.fontScale,
      }),
    );
  } catch {
    // Ignore restricted storage contexts.
  }
}

export async function clearAllBrowserData(options?: {
  clearSession?: boolean;
  clearBookmarks?: boolean;
  clearDownloads?: boolean;
  clearShortcuts?: boolean;
  clearPreferences?: boolean;
}): Promise<string[]> {
  const db = await getBrowserDb();
  const clearedStores: string[] = [];
  const {
    clearSession = true,
    clearBookmarks = false,
    clearDownloads: wipeDownloads = true,
    clearShortcuts = false,
    clearPreferences = false,
  } = options ?? {};

  if (clearSession) {
    await db.clear("session_state");
    clearedStores.push("session_state");
  }
  if (clearBookmarks) {
    await db.clear("bookmarks");
    await db.clear("bookmark_folders");
    clearedStores.push("bookmarks", "bookmark_folders");
  }
  if (wipeDownloads) {
    await db.clear("downloads");
    clearedStores.push("downloads");
  }
  if (clearShortcuts) {
    await db.clear("quick_shortcuts");
    await db.delete("preferences", "shortcuts_initialized");
    clearedStores.push("quick_shortcuts");
  }
  if (clearPreferences) {
    await db.delete("preferences", "browser");
    clearedStores.push("preferences");
    syncAppearanceToLocalCache(DEFAULT_BROWSER_PREFERENCES);
  }

  return clearedStores;
}
