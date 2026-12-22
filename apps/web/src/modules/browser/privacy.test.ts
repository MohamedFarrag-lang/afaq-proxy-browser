import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  BROWSER_DB_NAME,
  DEFAULT_BROWSER_PREFERENCES,
  DEFAULT_FOLDER_ID,
  closeBrowserDbForTesting,
  listBookmarks,
  listDownloads,
  loadSessionState,
  saveBrowserPreferences,
  saveSessionState,
  upsertBookmark,
  upsertDownload,
} from "./storage";
import { FULL_WIPE_OPTIONS, wipeBrowsingData } from "./privacy";

describe("Real Browsing Data Wipe Engine", () => {
  afterEach(async () => {
    await closeBrowserDbForTesting();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(BROWSER_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });

  it("selectively wipes requested IndexedDB stores without touching unchecked stores", async () => {
    await saveSessionState(
      [
        {
          id: "t1",
          title: "Test",
          url: "https://example.com/",
          history: ["https://example.com/"],
          historyIndex: 0,
        },
      ],
      "t1",
    );
    await upsertBookmark({
      id: "bm-keep",
      title: "Keep Me",
      url: "https://developer.mozilla.org/",
      folderId: DEFAULT_FOLDER_ID,
      createdAt: 1,
      updatedAt: 1,
    });
    await upsertDownload({
      id: "dl-1",
      filename: "notes.txt",
      sourceUrl: "https://example.com/notes.txt",
      mimeType: "text/plain",
      bytesReceived: 10,
      totalBytes: 10,
      status: "completed",
      startedAt: 1,
    });

    const report = await wipeBrowsingData({
      cacheStorage: false,
      proxyCookiesAndStorage: false,
      sessionTabs: true,
      bookmarks: false,
      downloads: true,
      shortcuts: false,
      preferences: false,
    });

    expect(report.clearedIndexedDbStores).toEqual(["session_state", "downloads"]);
    expect(await loadSessionState()).toBeNull();
    expect(await listDownloads()).toHaveLength(0);
    // Bookmarks remained untouched
    expect(await listBookmarks()).toHaveLength(1);
  });

  it("executes a full instant wipe clearing all IndexedDB stores and proxy cookie jar", async () => {
    await saveBrowserPreferences({
      ...DEFAULT_BROWSER_PREFERENCES,
      searchEngine: "google",
      restoreSession: false,
    });
    await upsertBookmark({
      id: "bm-wipe",
      title: "Wipe Me",
      url: "https://example.com/",
      folderId: DEFAULT_FOLDER_ID,
      createdAt: 1,
      updatedAt: 1,
    });

    const report = await wipeBrowsingData(FULL_WIPE_OPTIONS);
    expect(report.proxyCookieDbCleared).toBe(true);
    expect(report.clearedIndexedDbStores).toContain("bookmarks");
    expect(report.clearedIndexedDbStores).toContain("quick_shortcuts");
    expect(report.clearedIndexedDbStores).toContain("preferences");
    expect(await listBookmarks()).toHaveLength(0);
  });
});
