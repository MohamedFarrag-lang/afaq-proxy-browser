"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Languages,
  Monitor,
  Moon,
  Palette,
  Search,
  Shield,
  Sun,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  getAlternateLocale,
  isSupportedLocale,
  type AppLocale,
  type ThemePreference,
} from "@afaq/shared";
import { Link, usePathname } from "@/i18n/navigation";
import { useTheme } from "@/components/theme/ThemeProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import {
  SEARCH_ENGINES,
  SEARCH_ENGINE_IDS,
  type SearchEngineId,
} from "@/modules/browser/omnibox";
import {
  FULL_WIPE_OPTIONS,
  wipeBrowsingData,
  type WipeBrowsingDataOptions,
  type WipeBrowsingDataReport,
} from "@/modules/browser/privacy";
import {
  ACCENT_PRESETS,
  DEFAULT_BROWSER_PREFERENCES,
  FONT_SCALES,
  UI_DENSITIES,
  clearSessionState,
  loadBrowserPreferences,
  saveBrowserPreferences,
  type AccentPreset,
  type BrowserPreferences,
  type FontScale,
  type ProxyTransportId,
  type UiDensity,
} from "@/modules/browser/storage";

function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  testId,
}: {
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly label: string;
  readonly description: string;
  readonly testId: string;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold text-[var(--fg-primary)]">
          {label}
        </p>
        <p className="mt-0.5 break-words text-xs leading-5 text-[var(--fg-secondary)]">
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors cursor-pointer",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
          checked
            ? "border-transparent bg-[var(--accent-primary)]"
            : "border-[var(--border-strong)] bg-[var(--bg-surface)]",
        )}
      >
        <span
          className={cn(
            "inline-block h-6 w-6 rounded-full bg-white shadow transition-transform",
            checked
              ? "translate-x-7 rtl:-translate-x-7"
              : "translate-x-1 rtl:-translate-x-1",
          )}
        />
      </button>
    </div>
  );
}

export function SettingsWorkspace() {
  const t = useTranslations("settings");
  const rawLocale = useLocale();
  const locale: AppLocale = isSupportedLocale(rawLocale) ? rawLocale : "ar";
  const isRtl = locale === "ar";
  const nextLocale = getAlternateLocale(locale);
  const pathname = usePathname();
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const { preference: themePref, setPreference: setThemePref } = useTheme();

  const [prefs, setPrefs] = useState<BrowserPreferences>(
    DEFAULT_BROWSER_PREFERENCES,
  );
  const [loaded, setLoaded] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const [wipeTargets, setWipeTargets] = useState<WipeBrowsingDataOptions>({
    cacheStorage: true,
    proxyCookiesAndStorage: true,
    sessionTabs: true,
    bookmarks: false,
    downloads: true,
    shortcuts: false,
    preferences: false,
  });
  const [wiping, setWiping] = useState(false);
  const [wipeReport, setWipeReport] = useState<WipeBrowsingDataReport | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    void loadBrowserPreferences().then((loadedPrefs) => {
      if (!active) return;
      setPrefs(loadedPrefs);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  async function updatePrefs(patch: Partial<BrowserPreferences>) {
    const next: BrowserPreferences = { ...prefs, ...patch };
    setPrefs(next);
    const saved = await saveBrowserPreferences(next);
    setPrefs(saved);

    // If user disables tab restoration, immediately clear stored session tabs
    if (patch.restoreSession === false) {
      await clearSessionState();
    }

    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  }

  async function runWipe(options: WipeBrowsingDataOptions) {
    setWiping(true);
    setWipeReport(null);
    try {
      const report = await wipeBrowsingData(options);
      setWipeReport(report);
      if (options.preferences) {
        setPrefs(DEFAULT_BROWSER_PREFERENCES);
      }
    } finally {
      setWiping(false);
    }
  }

  const themeOptions: ReadonlyArray<{
    readonly id: ThemePreference;
    readonly label: string;
    readonly icon: typeof Sun;
  }> = [
    { id: "light", label: t("appearance.themes.light"), icon: Sun },
    { id: "dark", label: t("appearance.themes.dark"), icon: Moon },
    { id: "system", label: t("appearance.themes.system"), icon: Monitor },
  ];

  const wipeKeys: ReadonlyArray<keyof WipeBrowsingDataOptions> = [
    "cacheStorage",
    "proxyCookiesAndStorage",
    "sessionTabs",
    "bookmarks",
    "downloads",
    "shortcuts",
    "preferences",
  ];

  return (
    <main
      className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
      data-testid="settings-workspace"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/browser"
            className="mb-2 inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
          >
            <BackIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t("backToBrowser")}</span>
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--fg-primary)] sm:text-3xl">
            {t("title")}
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            {t("subtitle")}
          </p>
        </div>

        {savedNotice && (
          <Badge variant="accent" data-testid="settings-saved-badge">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("saved")}</span>
          </Badge>
        )}
      </div>

      {/* 1. Search Engine & Session Restoration */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <Search
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[var(--fg-primary)]">
            {t("search.heading")}
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
          {SEARCH_ENGINE_IDS.map((engineId: SearchEngineId) => {
            const active = prefs.searchEngine === engineId;
            return (
              <button
                key={engineId}
                type="button"
                disabled={!loaded}
                aria-pressed={active}
                data-testid={`settings-engine-${engineId}`}
                onClick={() => void updatePrefs({ searchEngine: engineId })}
                className={cn(
                  "flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-start text-sm font-medium transition-colors cursor-pointer",
                  active
                    ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] hover:border-[var(--border-strong)]",
                )}
              >
                <span className="truncate">{SEARCH_ENGINES[engineId].label}</span>
                {active && (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        <ToggleSwitch
          checked={prefs.restoreSession}
          onChange={(next) => void updatePrefs({ restoreSession: next })}
          label={t("search.restoreTabsLabel")}
          description={t("search.restoreTabsDesc")}
          testId="settings-restore-tabs-toggle"
        />

        <ToggleSwitch
          checked={prefs.clearOnExit}
          onChange={(next) => void updatePrefs({ clearOnExit: next })}
          label={t("search.clearOnExitLabel")}
          description={t("search.clearOnExitDesc")}
          testId="settings-clear-on-exit-toggle"
        />
      </Card>

      {/* 2. Privacy & Proxy Transport */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <Shield
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[var(--fg-primary)]">
            {t("privacy.heading")}
          </h2>
        </div>

        <ToggleSwitch
          checked={prefs.blockTrackers}
          onChange={(next) => void updatePrefs({ blockTrackers: next })}
          label={t("privacy.blockTrackersLabel")}
          description={t("privacy.blockTrackersDesc")}
          testId="settings-block-trackers-toggle"
        />

        <ToggleSwitch
          checked={prefs.stripReferer}
          onChange={(next) => void updatePrefs({ stripReferer: next })}
          label={t("privacy.stripRefererLabel")}
          description={t("privacy.stripRefererDesc")}
          testId="settings-strip-referer-toggle"
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
            <p className="text-sm font-semibold text-[var(--fg-primary)]">
              {t("privacy.transportLabel")}
            </p>
            <p className="text-xs text-[var(--fg-secondary)]">
              {t("privacy.transportDesc")}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              {(["libcurl", "epoxy"] as const).map((id: ProxyTransportId) => (
                <Button
                  key={id}
                  size="sm"
                  variant={prefs.transport === id ? "primary" : "secondary"}
                  aria-pressed={prefs.transport === id}
                  data-testid={`settings-transport-${id}`}
                  onClick={() => void updatePrefs({ transport: id })}
                  className="min-h-11"
                >
                  {id}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="max-download-range"
                className="text-sm font-semibold text-[var(--fg-primary)]"
              >
                {t("privacy.maxDownloadLabel")}
              </label>
              <Badge variant="accent">{prefs.maxDownloadMb} MB</Badge>
            </div>
            <p className="text-xs text-[var(--fg-secondary)]">
              {t("privacy.maxDownloadDesc")}
            </p>
            <input
              id="max-download-range"
              type="range"
              min={10}
              max={500}
              step={10}
              value={prefs.maxDownloadMb}
              onChange={(e) =>
                void updatePrefs({
                  maxDownloadMb: Number.parseInt(e.target.value, 10),
                })
              }
              data-testid="settings-max-download-range"
              className="mt-2 h-6 w-full accent-[var(--accent-primary)] cursor-pointer"
            />
          </div>
        </div>
      </Card>

      {/* 3. Real Browsing Data Wipe */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <Trash2
            className="h-4 w-4 shrink-0 text-red-500"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[var(--fg-primary)]">
            {t("wipe.heading")}
          </h2>
        </div>
        <p className="text-xs leading-6 text-[var(--fg-secondary)]">
          {t("wipe.description")}
        </p>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {wipeKeys.map((key) => (
            <label
              key={key}
              className="flex min-h-11 items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm text-[var(--fg-primary)] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={wipeTargets[key]}
                onChange={(e) =>
                  setWipeTargets((prev) => ({
                    ...prev,
                    [key]: e.target.checked,
                  }))
                }
                data-testid={`wipe-checkbox-${key}`}
                className="h-5 w-5 accent-[var(--accent-primary)]"
              />
              <span className="min-w-0 truncate text-xs font-medium">
                {t(`wipe.targets.${key}`)}
              </span>
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Button
            variant="outline"
            disabled={wiping}
            onClick={() => void runWipe(wipeTargets)}
            data-testid="wipe-selected-btn"
            className="min-h-11"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t("wipe.clearSelected")}</span>
          </Button>

          <Button
            variant="primary"
            disabled={wiping}
            onClick={() => void runWipe(FULL_WIPE_OPTIONS)}
            data-testid="wipe-all-btn"
            className="min-h-11 bg-red-600 text-white hover:bg-red-700"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t("wipe.clearAll")}</span>
          </Button>
        </div>

        {wipeReport && (
          <div
            role="status"
            data-testid="wipe-report-banner"
            className="rounded-xl border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] p-3.5 text-xs text-[var(--accent-primary)]"
          >
            <p className="font-semibold">{t("wipe.completedHeading")}</p>
            <p className="mt-1">
              {t("wipe.completedSummary", {
                caches: wipeReport.cachesDeleted,
                stores: wipeReport.clearedIndexedDbStores.length,
              })}
            </p>
          </div>
        )}
      </Card>

      {/* 4. Appearance & Language Customization */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <Palette
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[var(--fg-primary)]">
            {t("appearance.heading")}
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Theme */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--fg-secondary)]">
              {t("appearance.themeLabel")}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {themeOptions.map((option) => {
                const Icon = option.icon;
                const active = themePref === option.id;
                return (
                  <Button
                    key={option.id}
                    size="sm"
                    variant={active ? "primary" : "secondary"}
                    aria-pressed={active}
                    data-testid={`settings-theme-${option.id}`}
                    onClick={() => setThemePref(option.id)}
                    className="min-h-11"
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{option.label}</span>
                  </Button>
                );
              })}
            </div>
          </div>

          {/* Accent Color Preset */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--fg-secondary)]">
              {t("appearance.accentLabel")}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ACCENT_PRESETS.map((preset: AccentPreset) => (
                <Button
                  key={preset}
                  size="sm"
                  variant={prefs.accentPreset === preset ? "primary" : "secondary"}
                  aria-pressed={prefs.accentPreset === preset}
                  data-testid={`settings-accent-${preset}`}
                  onClick={() => void updatePrefs({ accentPreset: preset })}
                  className="min-h-11"
                >
                  {t(`appearance.accents.${preset}`)}
                </Button>
              ))}
            </div>
          </div>

          {/* Font Scale (Great for Galaxy Tab A11 readability) */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--fg-secondary)]">
              {t("appearance.fontScaleLabel")}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {FONT_SCALES.map((scale: FontScale) => (
                <Button
                  key={scale}
                  size="sm"
                  variant={prefs.fontScale === scale ? "primary" : "secondary"}
                  aria-pressed={prefs.fontScale === scale}
                  data-testid={`settings-font-${scale}`}
                  onClick={() => void updatePrefs({ fontScale: scale })}
                  className="min-h-11"
                >
                  {t(`appearance.fontScales.${scale}`)}
                </Button>
              ))}
            </div>
          </div>

          {/* Density + Language */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--fg-secondary)]">
              {t("appearance.densityAndLangLabel")}
            </p>
            <div className="flex flex-wrap gap-2">
              {UI_DENSITIES.map((d: UiDensity) => (
                <Button
                  key={d}
                  size="sm"
                  variant={prefs.density === d ? "primary" : "secondary"}
                  aria-pressed={prefs.density === d}
                  data-testid={`settings-density-${d}`}
                  onClick={() => void updatePrefs({ density: d })}
                  className="min-h-11 flex-1"
                >
                  {t(`appearance.densities.${d}`)}
                </Button>
              ))}
              <Link
                href={pathname}
                locale={nextLocale}
                data-testid="settings-locale-switch"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--fg-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Languages className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t("appearance.switchLanguage")}</span>
              </Link>
            </div>
          </div>
        </div>
      </Card>
    </main>
  );
}
