"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Download,
  Globe,
  Home,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  RotateCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Star,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/cn";
import {
  ScramjetBrowserEngine,
  type EngineSnapshot,
  type ManagedProxyFrame,
} from "../engine";
import {
  DEFAULT_SEARCH_ENGINE,
  SEARCH_ENGINES,
  SEARCH_ENGINE_IDS,
  isSearchEngineId,
  resolveOmniboxInput,
  type SearchEngineId,
} from "../omnibox";
import {
  DEFAULT_BROWSER_PREFERENCES,
  DEFAULT_FOLDER_ID,
  applyAppearanceToDocument,
  clearDownloads,
  clearSessionState,
  deleteBookmark,
  deleteBookmarkFolder,
  deleteQuickShortcut,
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
  type BookmarkFolder,
  type BookmarkItem,
  type BrowserPreferences,
  type DownloadRecord,
  type PersistedTab,
  type ProxyTransportId,
  type QuickShortcut,
} from "../storage";
import { QuickAccessGrid } from "@/modules/quick-access/QuickAccessGrid";
import { BookmarksDrawer } from "./BookmarksDrawer";
import { DownloadsDrawer } from "./DownloadsDrawer";

interface BrowserTab extends PersistedTab {
  readonly isLoading: boolean;
}

type SideDrawer = "none" | "bookmarks" | "downloads";

function createEmptyTab(defaultTitle: string): BrowserTab {
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: defaultTitle,
    url: null,
    history: [],
    historyIndex: -1,
    isLoading: false,
  };
}

function deriveShortTitle(url: string, fallback: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname + (parsed.pathname !== "/" ? parsed.pathname : "");
  } catch {
    return fallback;
  }
}

export function ProxyBrowserWorkspace() {
  const t = useTranslations("browser");
  const locale = useLocale();
  const isRtl = locale === "ar";
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const ForwardIcon = isRtl ? ArrowLeft : ArrowRight;

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const omniboxInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<ScramjetBrowserEngine | null>(null);
  const iframeMapRef = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const managedFramesRef = useRef<Map<string, ManagedProxyFrame>>(new Map());
  const pendingNavUrlRef = useRef<Map<string, string>>(new Map());
  const pendingHistoryNavRef = useRef<Map<string, "back" | "forward" | "reload">>(
    new Map(),
  );
  const prefsRef = useRef<BrowserPreferences>(DEFAULT_BROWSER_PREFERENCES);

  const [hydrated, setHydrated] = useState(false);
  const [prefs, setPrefs] = useState<BrowserPreferences>(
    DEFAULT_BROWSER_PREFERENCES,
  );
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [
    createEmptyTab(t("newTab")),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0]!.id);
  const [omniboxDraft, setOmniboxDraft] = useState<{
    readonly tabId: string;
    readonly urlSnapshot: string | null;
    readonly value: string;
  } | null>(null);
  const [omniboxAlert, setOmniboxAlert] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [folders, setFolders] = useState<BookmarkFolder[]>([]);
  const [shortcuts, setShortcuts] = useState<QuickShortcut[]>([]);
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const [blockedTrackersCount, setBlockedTrackersCount] = useState(0);
  const [drawer, setDrawer] = useState<SideDrawer>("none");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [engineSnap, setEngineSnap] = useState<EngineSnapshot>({
    status: "idle",
    transport: "libcurl",
    swActive: false,
    ticketExpiresAt: null,
    ticketRefreshCount: 0,
    retryAttempt: 0,
    errorMessage: null,
  });

  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0]!,
    [tabs, activeTabId],
  );
  const activeUrl = activeTab.url;

  const omniboxValue =
    omniboxDraft &&
    omniboxDraft.tabId === activeTab.id &&
    omniboxDraft.urlSnapshot === activeUrl
      ? omniboxDraft.value
      : (activeUrl ?? "");

  const activeBookmark = useMemo(() => {
    if (!activeUrl) return null;
    return bookmarks.find((item) => item.url === activeUrl) ?? null;
  }, [activeUrl, bookmarks]);

  const refreshBookmarksAndFolders = useCallback(async () => {
    const [bmList, folderList] = await Promise.all([
      listBookmarks(),
      listBookmarkFolders(),
    ]);
    setBookmarks(bmList);
    setFolders(folderList);
  }, []);

  const handleDownloadUpdate = useCallback((record: DownloadRecord) => {
    setDownloads((prev) => {
      const idx = prev.findIndex((item) => item.id === record.id);
      if (idx === -1) return [record, ...prev];
      const next = [...prev];
      next[idx] = record;
      return next;
    });
    void upsertDownload(record);
  }, []);

  const syncObservedNavigation = useCallback(
    (tabId: string, observedUrl: string, observedTitle?: string) => {
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== tabId) return tab;
          const pendingMode = pendingHistoryNavRef.current.get(tabId);
          pendingHistoryNavRef.current.delete(tabId);

          const title =
            observedTitle && observedTitle.trim().length > 0
              ? observedTitle.trim()
              : deriveShortTitle(observedUrl, tab.title);

          if (pendingMode === "reload" || tab.url === observedUrl) {
            return { ...tab, url: observedUrl, title, isLoading: false };
          }

          if (pendingMode === "back") {
            const nextIdx = Math.max(0, tab.historyIndex - 1);
            return {
              ...tab,
              url: observedUrl,
              title,
              historyIndex: nextIdx,
              isLoading: false,
            };
          }

          if (pendingMode === "forward") {
            const nextIdx = Math.min(tab.history.length - 1, tab.historyIndex + 1);
            return {
              ...tab,
              url: observedUrl,
              title,
              historyIndex: nextIdx,
              isLoading: false,
            };
          }

          const truncated = tab.history.slice(0, tab.historyIndex + 1);
          const nextHistory =
            truncated[truncated.length - 1] === observedUrl
              ? truncated
              : [...truncated, observedUrl];

          return {
            ...tab,
            url: observedUrl,
            title,
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
            isLoading: false,
          };
        }),
      );
    },
    [],
  );

  const ensureAttachedFrame = useCallback(
    (tabId: string): ManagedProxyFrame | null => {
      const existing = managedFramesRef.current.get(tabId);
      if (existing) return existing;

      const engine = engineRef.current;
      const iframe = iframeMapRef.current.get(tabId);
      if (!engine || engine.getSnapshot().status !== "ready" || !iframe) {
        return null;
      }

      const managed = engine.attachFrame(iframe, {
        onUrlObserved: (url) => {
          syncObservedNavigation(tabId, url);
        },
        onDownloadUpdate: handleDownloadUpdate,
        onTrackerBlocked: () => {
          setBlockedTrackersCount((count) => count + 1);
        },
        getMaxDownloadBytes: () => prefsRef.current.maxDownloadMb * 1024 * 1024,
        getPrivacyConfig: () => ({
          blockTrackers: prefsRef.current.blockTrackers,
          stripReferer: prefsRef.current.stripReferer,
        }),
      });

      managedFramesRef.current.set(tabId, managed);
      return managed;
    },
    [handleDownloadUpdate, syncObservedNavigation],
  );

  const navigateTabToUrl = useCallback(
    (tabId: string, targetUrl: string) => {
      setOmniboxAlert(null);
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== tabId) return tab;
          const truncated = tab.history.slice(0, tab.historyIndex + 1);
          const nextHistory =
            truncated[truncated.length - 1] === targetUrl
              ? truncated
              : [...truncated, targetUrl];
          return {
            ...tab,
            url: targetUrl,
            title: deriveShortTitle(targetUrl, t("newTab")),
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
            isLoading: true,
          };
        }),
      );

      if (tabId === activeTabId) {
        setOmniboxDraft(null);
      }

      const frame = ensureAttachedFrame(tabId);
      if (frame) {
        frame.go(targetUrl);
      } else {
        pendingNavUrlRef.current.set(tabId, targetUrl);
      }
    },
    [activeTabId, ensureAttachedFrame, t],
  );

  // 1. Hydrate preferences, bookmarks, downloads, and session from IndexedDB + start non-blocking engine boot
  useEffect(() => {
    let cancelled = false;

    async function hydrateAndBoot() {
      const [loadedPrefs, bmList, folderList, shortcutList, dlList, session] =
        await Promise.all([
          loadBrowserPreferences(),
          listBookmarks(),
          listBookmarkFolders(),
          listQuickShortcuts(),
          listDownloads(),
          loadSessionState(),
        ]);

      if (cancelled) return;

      prefsRef.current = loadedPrefs;
      setPrefs(loadedPrefs);
      applyAppearanceToDocument(loadedPrefs);
      setBookmarks(bmList);
      setFolders(folderList);
      setShortcuts(shortcutList);
      setDownloads(dlList);

      if (
        loadedPrefs.restoreSession &&
        session &&
        session.tabs.length > 0
      ) {
        const restoredTabs: BrowserTab[] = session.tabs.map((tab) => ({
          ...tab,
          isLoading: false,
        }));
        const nextActiveId =
          session.activeTabId &&
          restoredTabs.some((tab) => tab.id === session.activeTabId)
            ? session.activeTabId
            : restoredTabs[0]!.id;

        setTabs(restoredTabs);
        setActiveTabId(nextActiveId);
        setOmniboxDraft(null);

        for (const tab of restoredTabs) {
          if (tab.url) {
            pendingNavUrlRef.current.set(tab.id, tab.url);
          }
        }
      }

      setHydrated(true);

      const engine = new ScramjetBrowserEngine(loadedPrefs.transport);
      engineRef.current = engine;
      engine.subscribe((snap) => {
        if (!cancelled) setEngineSnap(snap);
      });
      void engine.initialize(loadedPrefs.transport);
    }

    void hydrateAndBoot();

    return () => {
      cancelled = true;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // 2. When engine becomes ready or active tab changes, flush any queued navigation cleanly
  useEffect(() => {
    if (engineSnap.status !== "ready") return;
    const pendingUrl = pendingNavUrlRef.current.get(activeTab.id);
    if (!pendingUrl) return;
    const frame = ensureAttachedFrame(activeTab.id);
    if (frame) {
      pendingNavUrlRef.current.delete(activeTab.id);
      frame.go(pendingUrl);
    }
  }, [activeTab.id, engineSnap.status, ensureAttachedFrame, tabs]);

  // 3. Persist tabs session to IndexedDB whenever tabs change (if restoreSession is enabled)
  useEffect(() => {
    if (!hydrated || !prefs.restoreSession) return;
    const timer = window.setTimeout(() => {
      void saveSessionState(
        tabs.map(({ isLoading: _ignored, ...persisted }) => persisted),
        activeTabId,
      );
    }, 150);
    return () => window.clearTimeout(timer);
  }, [activeTabId, hydrated, prefs.restoreSession, tabs]);

  // 3b. Optional Clear Session on Exit privacy behavior
  useEffect(() => {
    if (!prefs.clearOnExit) return;
    const onPageHide = () => {
      void clearSessionState();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [prefs.clearOnExit]);

  // 4. Fullscreen change listener
  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const handleCreateTab = useCallback(() => {
    const nextTab = createEmptyTab(t("newTab"));
    setTabs((prev) => [...prev, nextTab]);
    setActiveTabId(nextTab.id);
    setOmniboxDraft(null);
    setOmniboxAlert(null);
    window.setTimeout(() => omniboxInputRef.current?.focus(), 0);
  }, [t]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      managedFramesRef.current.delete(tabId);
      iframeMapRef.current.delete(tabId);
      pendingNavUrlRef.current.delete(tabId);

      setTabs((prev) => {
        if (prev.length <= 1) {
          const replacement = createEmptyTab(t("newTab"));
          setActiveTabId(replacement.id);
          return [replacement];
        }
        const idx = prev.findIndex((tab) => tab.id === tabId);
        const filtered = prev.filter((tab) => tab.id !== tabId);
        if (tabId === activeTabId) {
          const nextTab = filtered[Math.max(0, idx - 1)] ?? filtered[0]!;
          setActiveTabId(nextTab.id);
        }
        return filtered;
      });
    },
    [activeTabId, t],
  );

  const canGoBack = activeTab.historyIndex > 0;
  const canGoForward =
    activeTab.historyIndex >= 0 &&
    activeTab.historyIndex < activeTab.history.length - 1;

  const handleBack = useCallback(() => {
    if (!canGoBack) return;
    const targetUrl = activeTab.history[activeTab.historyIndex - 1];
    if (!targetUrl) return;

    const frame = ensureAttachedFrame(activeTab.id);
    pendingHistoryNavRef.current.set(activeTab.id, "back");
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? {
              ...tab,
              url: targetUrl,
              title: deriveShortTitle(targetUrl, tab.title),
              historyIndex: tab.historyIndex - 1,
              isLoading: true,
            }
          : tab,
      ),
    );

    if (frame) {
      // If the tab was restored or the frame lacks prior entries, navigate deterministically via go().
      frame.go(targetUrl);
    } else {
      pendingNavUrlRef.current.set(activeTab.id, targetUrl);
    }
  }, [activeTab, canGoBack, ensureAttachedFrame]);

  const handleForward = useCallback(() => {
    if (!canGoForward) return;
    const targetUrl = activeTab.history[activeTab.historyIndex + 1];
    if (!targetUrl) return;

    const frame = ensureAttachedFrame(activeTab.id);
    pendingHistoryNavRef.current.set(activeTab.id, "forward");
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? {
              ...tab,
              url: targetUrl,
              title: deriveShortTitle(targetUrl, tab.title),
              historyIndex: tab.historyIndex + 1,
              isLoading: true,
            }
          : tab,
      ),
    );

    if (frame) {
      frame.go(targetUrl);
    } else {
      pendingNavUrlRef.current.set(activeTab.id, targetUrl);
    }
  }, [activeTab, canGoForward, ensureAttachedFrame]);

  const handleReload = useCallback(() => {
    if (!activeTab.url) return;
    const frame = ensureAttachedFrame(activeTab.id);
    pendingHistoryNavRef.current.set(activeTab.id, "reload");
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id ? { ...tab, isLoading: true } : tab,
      ),
    );
    if (frame) {
      frame.reload();
    } else {
      pendingNavUrlRef.current.set(activeTab.id, activeTab.url);
    }
  }, [activeTab, ensureAttachedFrame]);

  const handleHome = useCallback(() => {
    setOmniboxAlert(null);
    setOmniboxDraft(null);
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? { ...tab, url: null, title: t("newTab"), isLoading: false }
          : tab,
      ),
    );
  }, [activeTab.id, t]);

  // 6. Keyboard shortcuts (Alt+T new tab, Alt+W close tab, Ctrl+L focus omnibox, Alt+Left/Right nav)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "l") {
        event.preventDefault();
        omniboxInputRef.current?.focus();
        omniboxInputRef.current?.select();
      } else if (event.altKey && event.key.toLowerCase() === "t") {
        event.preventDefault();
        handleCreateTab();
      } else if (event.altKey && event.key.toLowerCase() === "w") {
        event.preventDefault();
        handleCloseTab(activeTabId);
      } else if (event.altKey && event.key === "ArrowLeft") {
        event.preventDefault();
        handleBack();
      } else if (event.altKey && event.key === "ArrowRight") {
        event.preventDefault();
        handleForward();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTabId, handleBack, handleCloseTab, handleCreateTab, handleForward]);

  function handleOmniboxSubmit(event: FormEvent) {
    event.preventDefault();
    const resolved = resolveOmniboxInput(omniboxValue, prefs.searchEngine);
    if (resolved.kind === "empty") return;
    if (resolved.kind === "blocked") {
      setOmniboxAlert(
        t("omnibox.blockedScheme", {
          scheme: resolved.scheme ?? "unsafe",
        }),
      );
      return;
    }
    navigateTabToUrl(activeTab.id, resolved.url);
  }

  async function handleSearchEngineChange(nextEngineRaw: string) {
    const nextEngine: SearchEngineId = isSearchEngineId(nextEngineRaw)
      ? nextEngineRaw
      : DEFAULT_SEARCH_ENGINE;
    const nextPrefs: BrowserPreferences = { ...prefs, searchEngine: nextEngine };
    prefsRef.current = nextPrefs;
    setPrefs(nextPrefs);
    await saveBrowserPreferences(nextPrefs);
  }

  async function handleTransportSwitch(nextTransport: ProxyTransportId) {
    const nextPrefs: BrowserPreferences = { ...prefs, transport: nextTransport };
    prefsRef.current = nextPrefs;
    setPrefs(nextPrefs);
    await saveBrowserPreferences(nextPrefs);
    await engineRef.current?.switchTransport(nextTransport);
  }

  async function handleToggleBookmarkStar() {
    if (!activeTab.url) return;
    if (activeBookmark) {
      await deleteBookmark(activeBookmark.id);
    } else {
      const now = Date.now();
      await upsertBookmark({
        id: `bm-${now}-${Math.random().toString(36).slice(2, 7)}`,
        title: activeTab.title || activeTab.url,
        url: activeTab.url,
        folderId: DEFAULT_FOLDER_ID,
        createdAt: now,
        updatedAt: now,
      });
    }
    await refreshBookmarksAndFolders();
  }

  async function handleToggleFullscreen() {
    if (!workspaceRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await workspaceRef.current.requestFullscreen();
    }
  }

  return (
    <div
      ref={workspaceRef}
      data-testid="proxy-browser-workspace"
      className="flex min-h-0 flex-1 flex-col bg-[var(--bg-canvas)]"
    >
      {/* Top Tab Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
        <div
          role="tablist"
          aria-label={t("tabsLabel")}
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto"
        >
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                data-testid={`browser-tab-${tab.id}`}
                data-active={isActive ? "true" : "false"}
                className={cn(
                  "group flex h-9 min-w-[120px] max-w-[220px] shrink-0 items-center justify-between gap-2 rounded-xl border px-3 text-xs transition-colors",
                  isActive
                    ? "border-[var(--accent-primary)]/40 bg-[var(--bg-elevated)] text-[var(--fg-primary)] font-semibold"
                    : "border-transparent bg-transparent text-[var(--fg-secondary)] hover:bg-[var(--bg-elevated)]/60",
                )}
              >
                <button
                  type="button"
                  onClick={() => setActiveTabId(tab.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-start cursor-pointer"
                >
                  {tab.isLoading ? (
                    <Loader2
                      className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Globe
                      className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate">{tab.title}</span>
                </button>
                <button
                  type="button"
                  aria-label={t("closeTab")}
                  data-testid={`close-tab-${tab.id}`}
                  onClick={() => handleCloseTab(tab.id)}
                  className="rounded p-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          <Button
            size="sm"
            variant="ghost"
            onClick={handleCreateTab}
            aria-label={t("newTab")}
            data-testid="new-tab-btn"
            className="h-9 w-9 shrink-0 px-0"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>

        {/* Non-blocking Engine Status Pill */}
        <div
          data-testid="engine-status-pill"
          data-engine-status={engineSnap.status}
          data-sw-active={engineSnap.swActive ? "true" : "false"}
          className="flex shrink-0 items-center gap-1.5"
        >
          {engineSnap.status === "ready" ? (
            <Badge variant="accent">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {t("engine.ready")} · {engineSnap.transport}
              </span>
            </Badge>
          ) : engineSnap.status === "auth_required" ? (
            <Link
              href="/auth"
              data-testid="engine-auth-link"
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-[var(--amber-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--amber-fg)] hover:underline"
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("engine.authRequired")}</span>
            </Link>
          ) : engineSnap.status === "error" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void engineRef.current?.initialize()}
              data-testid="engine-retry-btn"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("engine.retry")}</span>
            </Button>
          ) : (
            <Badge variant="neutral">
              <Loader2
                className="h-3.5 w-3.5 shrink-0 animate-spin"
                aria-hidden="true"
              />
              <span>{t(`engine.${engineSnap.status}`)}</span>
            </Badge>
          )}

          <select
            aria-label={t("engine.transportLabel")}
            value={prefs.transport}
            onChange={(e) =>
              void handleTransportSwitch(
                e.target.value === "epoxy" ? "epoxy" : "libcurl",
              )
            }
            data-testid="transport-select"
            className="hidden h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--fg-primary)] md:block"
          >
            <option value="libcurl">libcurl</option>
            <option value="epoxy">epoxy</option>
          </select>
        </div>
      </div>

      {/* Navigation Toolbar & Smart Omnibox */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            disabled={!canGoBack}
            onClick={handleBack}
            aria-label={t("nav.back")}
            data-testid="nav-back-btn"
            className="h-11 w-11 px-0"
          >
            <BackIcon className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!canGoForward}
            onClick={handleForward}
            aria-label={t("nav.forward")}
            data-testid="nav-forward-btn"
            className="h-11 w-11 px-0"
          >
            <ForwardIcon className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!activeTab.url}
            onClick={handleReload}
            aria-label={t("nav.reload")}
            data-testid="nav-reload-btn"
            className="h-11 w-11 px-0"
          >
            <RotateCw className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={handleHome}
            aria-label={t("nav.home")}
            data-testid="nav-home-btn"
            className="h-11 w-11 px-0"
          >
            <Home className="h-4 w-4" />
          </Button>
        </div>

        <form
          onSubmit={handleOmniboxSubmit}
          className="flex min-w-[200px] flex-1 items-center gap-1.5"
        >
          <select
            aria-label={t("omnibox.searchEngine")}
            value={prefs.searchEngine}
            onChange={(e) => void handleSearchEngineChange(e.target.value)}
            data-testid="search-engine-select"
            className="h-11 shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs font-medium text-[var(--fg-primary)]"
          >
            {SEARCH_ENGINE_IDS.map((id) => (
              <option key={id} value={id}>
                {SEARCH_ENGINES[id].label}
              </option>
            ))}
          </select>

          <div className="relative flex min-w-0 flex-1 items-center">
            <Input
              ref={omniboxInputRef}
              value={omniboxValue}
              onChange={(e) => {
                setOmniboxDraft({
                  tabId: activeTab.id,
                  urlSnapshot: activeUrl,
                  value: e.target.value,
                });
                if (omniboxAlert) setOmniboxAlert(null);
              }}
              inputMode="url"
              enterKeyHint="go"
              placeholder={t("omnibox.placeholder")}
              aria-label={t("omnibox.label")}
              data-testid="omnibox-input"
              dir="ltr"
              className="h-11 pe-10 font-mono-code text-xs"
            />
            {activeTab.url && (
              <button
                type="button"
                aria-label={
                  activeBookmark
                    ? t("bookmarks.removeStar")
                    : t("bookmarks.addStar")
                }
                aria-pressed={Boolean(activeBookmark)}
                data-testid="bookmark-star-btn"
                onClick={() => void handleToggleBookmarkStar()}
                className="absolute end-1 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--fg-muted)] hover:text-[var(--accent-primary)] cursor-pointer"
              >
                <Star
                  className={cn(
                    "h-4 w-4",
                    activeBookmark &&
                      "fill-[var(--accent-primary)] text-[var(--accent-primary)]",
                  )}
                />
              </button>
            )}
          </div>

          <Button type="submit" size="sm" data-testid="omnibox-go-btn" className="h-11 px-4">
            {t("omnibox.go")}
          </Button>
        </form>

        <div className="flex items-center gap-1">
          {blockedTrackersCount > 0 && (
            <Badge variant="accent" data-testid="blocked-trackers-badge">
              {blockedTrackersCount}
            </Badge>
          )}

          <Button
            size="sm"
            variant={drawer === "bookmarks" ? "primary" : "secondary"}
            onClick={() =>
              setDrawer((cur) => (cur === "bookmarks" ? "none" : "bookmarks"))
            }
            aria-label={t("bookmarks.title")}
            data-testid="toggle-bookmarks-btn"
            className="h-11"
          >
            <Star className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">{t("bookmarks.title")}</span>
          </Button>

          <Button
            size="sm"
            variant={drawer === "downloads" ? "primary" : "secondary"}
            onClick={() =>
              setDrawer((cur) => (cur === "downloads" ? "none" : "downloads"))
            }
            aria-label={t("downloads.title")}
            data-testid="toggle-downloads-btn"
            className="h-11"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">{t("downloads.title")}</span>
            {downloads.length > 0 && (
              <span className="rounded-full bg-[var(--bg-canvas)] px-1.5 text-[10px] font-bold text-[var(--fg-primary)]">
                {downloads.length}
              </span>
            )}
          </Button>

          <Link
            href="/settings"
            aria-label={t("nav.settings")}
            data-testid="toolbar-settings-link"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
          >
            <Settings2 className="h-4 w-4" />
          </Link>

          <Button
            size="sm"
            variant="ghost"
            onClick={() => void handleToggleFullscreen()}
            aria-label={t("nav.fullscreen")}
            data-testid="fullscreen-btn"
            className="h-11 w-11 px-0"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Inline Security / Omnibox Alert */}
      {omniboxAlert && (
        <div
          role="alert"
          data-testid="omnibox-alert"
          className="flex items-center justify-between gap-2 border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-500 dark:text-red-400"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{omniboxAlert}</span>
          </div>
          <button
            type="button"
            onClick={() => setOmniboxAlert(null)}
            className="cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Browser Stage + Optional Side Drawer */}
      <div className="relative flex min-h-[65dvh] flex-1 overflow-hidden">
        <div className="relative flex min-w-0 flex-1 flex-col">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            const showFrame = Boolean(tab.url);

            return (
              <div
                key={tab.id}
                className={cn(
                  "relative h-full w-full flex-1 flex-col",
                  isActive ? "flex" : "hidden",
                )}
              >
                <iframe
                  ref={(node) => {
                    if (node) {
                      iframeMapRef.current.set(tab.id, node);
                    } else {
                      iframeMapRef.current.delete(tab.id);
                    }
                  }}
                  title={tab.title}
                  data-testid={`proxy-iframe-${tab.id}`}
                  onLoad={(event) => {
                    const iframeEl = event.currentTarget;
                    const managed = managedFramesRef.current.get(tab.id);
                    let pageTitle: string | undefined;
                    try {
                      pageTitle = iframeEl.contentDocument?.title || undefined;
                    } catch {
                      // Ignore cross-origin title read errors.
                    }
                    const currentUrl = managed?.getCurrentTargetUrl();
                    if (currentUrl) {
                      syncObservedNavigation(tab.id, currentUrl, pageTitle);
                    } else if (pageTitle) {
                      setTabs((prev) =>
                        prev.map((item) =>
                          item.id === tab.id
                            ? { ...item, title: pageTitle, isLoading: false }
                            : item,
                        ),
                      );
                    } else {
                      setTabs((prev) =>
                        prev.map((item) =>
                          item.id === tab.id ? { ...item, isLoading: false } : item,
                        ),
                      );
                    }
                  }}
                  className={cn(
                    "h-full w-full flex-1 border-0 bg-white",
                    showFrame ? "block" : "hidden",
                  )}
                />

                {!showFrame && isActive && (
                  <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center gap-6 overflow-y-auto px-4 py-6 sm:px-6 sm:py-10">
                    <div className="text-center space-y-2 max-w-2xl">
                      <Badge variant="accent">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("newTabPage.badge")}</span>
                      </Badge>
                      <h1 className="text-2xl font-bold text-[var(--fg-primary)] sm:text-3xl">
                        {t("newTabPage.heading")}
                      </h1>
                      <p className="text-sm text-[var(--fg-secondary)]">
                        {t("newTabPage.subtitle")}
                      </p>
                    </div>

                    {engineSnap.status === "auth_required" && (
                      <Card elevated className="w-full border-amber-500/30 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--fg-primary)]">
                              {t("newTabPage.signInTitle")}
                            </p>
                            <p className="text-xs text-[var(--fg-secondary)]">
                              {t("newTabPage.signInDescription")}
                            </p>
                          </div>
                          <Link
                            href="/auth"
                            className="inline-flex min-h-11 items-center rounded-xl bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                          >
                            {t("newTabPage.signInCta")}
                          </Link>
                        </div>
                      </Card>
                    )}

                    <QuickAccessGrid
                      shortcuts={shortcuts}
                      searchEngine={prefs.searchEngine}
                      onOpenUrl={(url) => navigateTabToUrl(tab.id, url)}
                      onSaveShortcut={async (item) => {
                        await upsertQuickShortcut(item);
                        setShortcuts(await listQuickShortcuts());
                      }}
                      onDeleteShortcut={async (id) => {
                        await deleteQuickShortcut(id);
                        setShortcuts(await listQuickShortcuts());
                      }}
                      onReorderShortcuts={async (orderedIds) => {
                        setShortcuts((prev) => {
                          const byId = new Map(prev.map((item) => [item.id, item]));
                          const reordered: QuickShortcut[] = [];
                          orderedIds.forEach((id, idx) => {
                            const found = byId.get(id);
                            if (found) {
                              reordered.push({ ...found, order: idx });
                              byId.delete(id);
                            }
                          });
                          for (const rest of byId.values()) {
                            reordered.push({ ...rest, order: reordered.length });
                          }
                          return reordered;
                        });
                        const updated = await reorderQuickShortcuts(orderedIds);
                        setShortcuts(updated);
                      }}
                      onResetDefaults={async () => {
                        const reset = await resetQuickShortcutsToDefaults();
                        setShortcuts(reset);
                      }}
                    />

                    {bookmarks.length > 0 && (
                      <div className="w-full space-y-2">
                        <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                          {t("newTabPage.savedBookmarks")}
                        </h2>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                          {bookmarks.slice(0, 6).map((bm) => (
                            <button
                              key={bm.id}
                              type="button"
                              onClick={() => navigateTabToUrl(tab.id, bm.url)}
                              className="flex min-h-11 min-w-0 flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-start transition-colors hover:border-[var(--accent-primary)]/40 cursor-pointer"
                            >
                              <span className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                                {bm.title}
                              </span>
                              <span
                                className="mt-0.5 truncate font-mono-code text-[11px] text-[var(--fg-muted)]"
                                dir="ltr"
                              >
                                {bm.url}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <Card elevated className="w-full p-4 text-xs leading-6 text-[var(--fg-secondary)]">
                      <p className="font-semibold text-[var(--fg-primary)]">
                        {t("newTabPage.limitationsTitle")}
                      </p>
                      <p className="mt-1">{t("newTabPage.limitationsBody")}</p>
                    </Card>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Side Drawers: overlay sheet on Mobile & Tab A11 Portrait (<1024px), docked on Landscape/Desktop */}
        {drawer !== "none" && (
          <div className="absolute inset-0 z-20 flex justify-end bg-black/40 lg:static lg:inset-auto lg:z-auto lg:bg-transparent">
            <BookmarksDrawer
              open={drawer === "bookmarks"}
              onClose={() => setDrawer("none")}
              bookmarks={bookmarks}
              folders={folders}
              activeUrl={activeTab.url}
              activeTitle={activeTab.title}
              onOpenUrl={(url) => {
                navigateTabToUrl(activeTab.id, url);
                setDrawer("none");
              }}
              onSaveBookmark={async (item) => {
                await upsertBookmark(item);
                await refreshBookmarksAndFolders();
              }}
              onDeleteBookmark={async (id) => {
                await deleteBookmark(id);
                await refreshBookmarksAndFolders();
              }}
              onCreateFolder={async (name) => {
                await upsertBookmarkFolder({
                  id: `folder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  name,
                  createdAt: Date.now(),
                });
                await refreshBookmarksAndFolders();
              }}
              onRenameFolder={async (id, name) => {
                const existing = folders.find((f) => f.id === id);
                if (!existing) return;
                await upsertBookmarkFolder({ ...existing, name });
                await refreshBookmarksAndFolders();
              }}
              onDeleteFolder={async (id) => {
                await deleteBookmarkFolder(id);
                await refreshBookmarksAndFolders();
              }}
              onRefreshAll={refreshBookmarksAndFolders}
            />

            <DownloadsDrawer
              open={drawer === "downloads"}
              onClose={() => setDrawer("none")}
              downloads={downloads}
              maxDownloadMb={prefs.maxDownloadMb}
              onClearDownloads={async () => {
                await clearDownloads();
                setDownloads([]);
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
