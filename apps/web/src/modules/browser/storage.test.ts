import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  BROWSER_DB_NAME,
  DEFAULT_BROWSER_PREFERENCES,
  DEFAULT_FOLDER_ID,
  clearAllBrowserData,
  closeBrowserDbForTesting,
  deleteBookmark,
  deleteBookmarkFolder,
  deleteQuickShortcut,
  exportBookmarksJson,
  importBookmarksJson,
  listBookmarkFolders,
  listBookmarks,
  listDownloads,
  listQuickShortcuts,
  loadBrowserPreferences,
  loadSessionState,
  reorderQuickShortcuts,
  resetQuickShortcutsToDefaults,
  saveBrowserPreferences,
  saveSessionState,
  upsertBookmark,
  upsertBookmarkFolder,
  upsertDownload,
  upsertQuickShortcut,
} from "./storage";

describe("IndexedDB Local Browser Storage (Bookmarks, Folders, Session Restore, Downloads, Prefs)", () => {
  afterEach(async () => {
    await closeBrowserDbForTesting();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(BROWSER_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });

  it("supports full bookmarks & folders CRUD, safe export/import, and rejects unsafe javascript: imports", async () => {
    await upsertBookmarkFolder({
      id: "study",
      name: "مواقع تعليمية",
      createdAt: 1000,
    });

    await upsertBookmark({
      id: "bm-1",
      title: "MDN Web Docs",
      url: "https://developer.mozilla.org/",
      folderId: "study",
      createdAt: 1000,
      updatedAt: 2000,
    });

    // Reject unsafe javascript: bookmark directly
    await expect(
      upsertBookmark({
        id: "bm-bad",
        title: "XSS",
        url: "javascript:alert(1)",
        folderId: DEFAULT_FOLDER_ID,
        createdAt: 1000,
        updatedAt: 2000,
      }),
    ).rejects.toThrow(/safe http/);

    const exported = await exportBookmarksJson();
    expect(exported).toContain("MDN Web Docs");

    // Delete folder moves its bookmarks safely back to DEFAULT_FOLDER_ID
    await deleteBookmarkFolder("study");
    const afterFolderDelete = await listBookmarks();
    expect(afterFolderDelete[0]?.folderId).toBe(DEFAULT_FOLDER_ID);

    // Wipe and re-import exported JSON cleanly
    await clearAllBrowserData({ clearBookmarks: true });
    expect(await listBookmarks()).toHaveLength(0);

    const imported = await importBookmarksJson(exported);
    expect(imported).toEqual({ importedFolders: 1, importedBookmarks: 1 });
    expect(await listBookmarkFolders()).toHaveLength(1);
    expect(await listBookmarks()).toHaveLength(1);

    // Reject malicious bookmark JSON containing file:// or javascript:
    const maliciousJson = JSON.stringify({
      version: 1,
      folders: [],
      bookmarks: [
        {
          id: "evil",
          title: "Evil",
          url: "file:///etc/passwd",
          folderId: "default",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    await expect(importBookmarksJson(maliciousJson)).rejects.toThrow(/validation/);

    await deleteBookmark("bm-1");
    expect(await listBookmarks()).toHaveLength(0);
  });

  it("persists and restores multi-tab sessions, downloads, and browser preferences", async () => {
    await saveSessionState(
      [
        {
          id: "tab-1",
          title: "Page One",
          url: "https://example.com/one",
          history: ["https://example.com/one", "https://example.com/two"],
          historyIndex: 1,
        },
        {
          id: "tab-2",
          title: "New Tab",
          url: null,
          history: [],
          historyIndex: -1,
        },
      ],
      "tab-1",
    );

    const restored = await loadSessionState();
    expect(restored?.activeTabId).toBe("tab-1");
    expect(restored?.tabs).toHaveLength(2);
    expect(restored?.tabs[0]?.historyIndex).toBe(1);

    await upsertDownload({
      id: "dl-1",
      filename: "lesson-notes.txt",
      sourceUrl: "https://example.com/lesson-notes.txt",
      mimeType: "text/plain",
      bytesReceived: 128,
      totalBytes: 128,
      status: "completed",
      startedAt: 1000,
      completedAt: 1200,
    });
    expect(await listDownloads()).toHaveLength(1);

    const savedPrefs = await saveBrowserPreferences({
      ...DEFAULT_BROWSER_PREFERENCES,
      searchEngine: "google",
      restoreSession: false,
      transport: "epoxy",
      maxDownloadMb: 50,
      blockTrackers: false,
      stripReferer: false,
      accentPreset: "ocean",
      density: "compact",
      fontScale: "lg",
    });
    expect(savedPrefs.searchEngine).toBe("google");
    expect(savedPrefs.accentPreset).toBe("ocean");
    expect(await loadBrowserPreferences()).toEqual(savedPrefs);
  });

  it("seeds default Quick Access shortcuts and supports custom CRUD, reordering, and reset", async () => {
    const seeded = await listQuickShortcuts();
    expect(seeded.length).toBeGreaterThanOrEqual(6);
    expect(seeded.some((s) => s.title === "YouTube")).toBe(true);
    expect(seeded.some((s) => s.title === "TikTok")).toBe(true);

    // Reject unsafe javascript: shortcut
    await expect(
      upsertQuickShortcut({
        id: "bad-1",
        title: "XSS",
        subtitle: "bad",
        url: "javascript:alert(1)",
        category: "custom",
        accent: "rose",
        order: 99,
        isDefault: false,
        createdAt: 1,
        updatedAt: 1,
      }),
    ).rejects.toThrow(/safe http/);

    await upsertQuickShortcut({
      id: "custom-1",
      title: "My Study Site",
      subtitle: "Physics notes",
      url: "https://study.example.org/",
      category: "custom",
      accent: "indigo",
      order: seeded.length,
      isDefault: false,
      createdAt: 100,
      updatedAt: 100,
    });

    const afterAdd = await listQuickShortcuts();
    expect(afterAdd.some((s) => s.id === "custom-1")).toBe(true);

    // Move custom-1 to the front via reorder
    const reordered = await reorderQuickShortcuts([
      "custom-1",
      ...afterAdd.filter((s) => s.id !== "custom-1").map((s) => s.id),
    ]);
    expect(reordered[0]?.id).toBe("custom-1");

    await deleteQuickShortcut("custom-1");
    expect((await listQuickShortcuts()).some((s) => s.id === "custom-1")).toBe(
      false,
    );

    const reset = await resetQuickShortcutsToDefaults();
    expect(reset[0]?.id).toBe("default-youtube");
  });
});
