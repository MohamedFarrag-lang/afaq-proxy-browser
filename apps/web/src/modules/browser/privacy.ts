import {
  DEFAULT_BROWSER_PREFERENCES,
  clearAllBrowserData,
  syncAppearanceToLocalCache,
} from "./storage";

export const SCRAMJET_COOKIE_DB_NAME = "__scramjet_controller";

export interface WipeBrowsingDataOptions {
  readonly cacheStorage: boolean;
  readonly proxyCookiesAndStorage: boolean;
  readonly sessionTabs: boolean;
  readonly bookmarks: boolean;
  readonly downloads: boolean;
  readonly shortcuts: boolean;
  readonly preferences: boolean;
}

export const FULL_WIPE_OPTIONS: WipeBrowsingDataOptions = {
  cacheStorage: true,
  proxyCookiesAndStorage: true,
  sessionTabs: true,
  bookmarks: true,
  downloads: true,
  shortcuts: true,
  preferences: true,
};

export interface WipeBrowsingDataReport {
  readonly cachesDeleted: number;
  readonly clearedIndexedDbStores: readonly string[];
  readonly proxyCookieDbCleared: boolean;
  readonly completedAt: string;
}

async function deleteIndexedDbByName(dbName: string): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  return new Promise<boolean>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(dbName);
      request.onsuccess = () => resolve(true);
      request.onerror = () => resolve(false);
      request.onblocked = () => resolve(true);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Executes genuine selective or full wiping of CacheStorage, Scramjet's
 * persisted proxy cookie jar (__scramjet_controller), and Afaq IndexedDB stores.
 */
export async function wipeBrowsingData(
  options: WipeBrowsingDataOptions,
): Promise<WipeBrowsingDataReport> {
  let cachesDeleted = 0;
  let proxyCookieDbCleared = false;

  if (options.cacheStorage && typeof caches !== "undefined") {
    const keys = await caches.keys();
    const results = await Promise.all(keys.map((key) => caches.delete(key)));
    cachesDeleted = results.filter(Boolean).length;
  }

  if (options.proxyCookiesAndStorage) {
    proxyCookieDbCleared = await deleteIndexedDbByName(SCRAMJET_COOKIE_DB_NAME);
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.clear();
      } catch {
        // Ignore restricted sessionStorage contexts.
      }
      try {
        const channel = new BroadcastChannel("__scramjet_controller_channel");
        channel.postMessage({ updatedAt: Date.now(), cleared: true });
        channel.close();
      } catch {
        // BroadcastChannel optional in non-browser unit tests.
      }
    }
  }

  const clearedIndexedDbStores = await clearAllBrowserData({
    clearSession: options.sessionTabs,
    clearBookmarks: options.bookmarks,
    clearDownloads: options.downloads,
    clearShortcuts: options.shortcuts,
    clearPreferences: options.preferences,
  });

  if (options.preferences) {
    syncAppearanceToLocalCache(DEFAULT_BROWSER_PREFERENCES);
  }

  return {
    cachesDeleted,
    clearedIndexedDbStores,
    proxyCookieDbCleared,
    completedAt: new Date().toISOString(),
  };
}
