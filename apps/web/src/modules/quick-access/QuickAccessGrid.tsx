"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Edit3,
  Globe,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/cn";
import {
  SEARCH_ENGINES,
  isSafeWebUrl,
  resolveOmniboxInput,
  type SearchEngineId,
} from "@/modules/browser/omnibox";
import {
  SHORTCUT_ACCENTS,
  SHORTCUT_CATEGORIES,
  type QuickShortcut,
  type ShortcutAccent,
  type ShortcutCategory,
} from "@/modules/browser/storage";

interface QuickAccessGridProps {
  readonly shortcuts: readonly QuickShortcut[];
  readonly searchEngine: SearchEngineId;
  readonly onOpenUrl: (url: string) => void;
  readonly onSaveShortcut: (shortcut: QuickShortcut) => Promise<void>;
  readonly onDeleteShortcut: (id: string) => Promise<void>;
  readonly onReorderShortcuts: (orderedIds: readonly string[]) => Promise<void>;
  readonly onResetDefaults: () => Promise<void>;
}

const ACCENT_STYLES: Record<ShortcutAccent, string> = {
  teal: "bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/25",
  rose: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/25",
  indigo:
    "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/25",
  amber:
    "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/25",
  emerald:
    "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
  slate:
    "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/25",
};

function ShortcutIcon({ shortcut }: { readonly shortcut: QuickShortcut }) {
  if (shortcut.category === "media") {
    return <Play className="h-5 w-5" aria-hidden="true" />;
  }
  if (shortcut.category === "education") {
    return <BookOpen className="h-5 w-5" aria-hidden="true" />;
  }
  const initial = shortcut.title.trim().charAt(0).toUpperCase();
  if (initial) {
    return (
      <span className="text-base font-bold" aria-hidden="true">
        {initial}
      </span>
    );
  }
  return <Globe className="h-5 w-5" aria-hidden="true" />;
}

export function QuickAccessGrid({
  shortcuts,
  searchEngine,
  onOpenUrl,
  onSaveShortcut,
  onDeleteShortcut,
  onReorderShortcuts,
  onResetDefaults,
}: QuickAccessGridProps) {
  const t = useTranslations("quickAccess");
  const locale = useLocale();
  const isRtl = locale === "ar";
  const EarlierIcon = isRtl ? ArrowRight : ArrowLeft;
  const LaterIcon = isRtl ? ArrowLeft : ArrowRight;

  const [heroQuery, setHeroQuery] = useState("");
  const [heroError, setHeroError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | ShortcutCategory>("all");
  const [manageMode, setManageMode] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState<ShortcutCategory>("custom");
  const [accent, setAccent] = useState<ShortcutAccent>("teal");
  const [formError, setFormError] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const engineLabel = SEARCH_ENGINES[searchEngine].label;

  const visibleShortcuts = useMemo(() => {
    if (filter === "all") return shortcuts;
    return shortcuts.filter((item) => item.category === filter);
  }, [filter, shortcuts]);

  function handleHeroSearchSubmit(event: FormEvent) {
    event.preventDefault();
    setHeroError(null);
    const resolved = resolveOmniboxInput(heroQuery, searchEngine);
    if (resolved.kind === "empty") return;
    if (resolved.kind === "blocked") {
      setHeroError(t("unsafeUrl"));
      return;
    }
    onOpenUrl(resolved.url);
    setHeroQuery("");
  }

  function openAddForm() {
    setEditingId(null);
    setTitle("");
    setSubtitle("");
    setUrl("");
    setCategory("custom");
    setAccent("teal");
    setFormError(null);
    setShowForm(true);
  }

  function openEditForm(item: QuickShortcut) {
    setEditingId(item.id);
    setTitle(item.title);
    setSubtitle(item.subtitle);
    setUrl(item.url);
    setCategory(item.category);
    setAccent(item.accent);
    setFormError(null);
    setShowForm(true);
  }

  async function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    const cleanTitle = title.trim();
    const rawUrl = url.trim();
    const normalizedUrl =
      rawUrl.startsWith("http://") || rawUrl.startsWith("https://")
        ? rawUrl
        : `https://${rawUrl}`;

    if (!cleanTitle) {
      setFormError(t("titleRequired"));
      return;
    }
    if (!isSafeWebUrl(normalizedUrl)) {
      setFormError(t("unsafeUrl"));
      return;
    }

    const existing = editingId
      ? shortcuts.find((item) => item.id === editingId)
      : undefined;
    const now = Date.now();

    await onSaveShortcut({
      id: existing?.id ?? `shortcut-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      subtitle: subtitle.trim() || new URL(normalizedUrl).hostname,
      url: normalizedUrl,
      category,
      accent,
      order: existing?.order ?? shortcuts.length,
      isDefault: existing?.isDefault ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    setShowForm(false);
    setEditingId(null);
  }

  async function moveShortcut(id: string, delta: -1 | 1) {
    const ids = shortcuts.map((item) => item.id);
    const idx = ids.indexOf(id);
    if (idx < 0) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= ids.length) return;
    const swapped = [...ids];
    const current = swapped[idx]!;
    swapped[idx] = swapped[targetIdx]!;
    swapped[targetIdx] = current;
    await onReorderShortcuts(swapped);
  }

  async function handleDropOnCard(targetId: string) {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }
    const ids = shortcuts.map((item) => item.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) {
      setDraggedId(null);
      return;
    }
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    if (moved) {
      next.splice(toIdx, 0, moved);
      await onReorderShortcuts(next);
    }
    setDraggedId(null);
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-5" data-testid="quick-access-section">
      {/* New Tab Central Search bound to real Default Search Engine */}
      <form
        onSubmit={handleHeroSearchSubmit}
        className="w-full space-y-2"
        data-testid="newtab-search-form"
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex min-w-0 flex-1 items-center">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3.5 h-4 w-4 text-[var(--fg-muted)]"
            />
            <Input
              value={heroQuery}
              onChange={(e) => {
                setHeroQuery(e.target.value);
                if (heroError) setHeroError(null);
              }}
              inputMode="search"
              enterKeyHint="search"
              placeholder={t("searchPlaceholder", { engine: engineLabel })}
              aria-label={t("searchLabel")}
              data-testid="newtab-search-input"
              className="min-h-11 ps-10 pe-24"
            />
            <span
              data-testid="newtab-active-engine"
              className="pointer-events-none absolute end-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)]"
            >
              {engineLabel}
            </span>
          </div>
          <Button
            type="submit"
            className="min-h-11 shrink-0 px-5"
            data-testid="newtab-search-submit"
          >
            {t("searchSubmit")}
          </Button>
        </div>
        {heroError && (
          <p role="alert" className="text-xs text-red-500">
            {heroError}
          </p>
        )}
      </form>

      {/* Quick Access Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="truncate text-sm font-bold text-[var(--fg-primary)]">
            {t("heading")}
          </h2>
          <Badge variant="neutral">{shortcuts.length}</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={manageMode ? "primary" : "secondary"}
            onClick={() => setManageMode((cur) => !cur)}
            data-testid="quick-access-manage-btn"
            className="min-h-10"
          >
            {manageMode ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{manageMode ? t("doneManaging") : t("manage")}</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={openAddForm}
            data-testid="quick-access-add-btn"
            className="min-h-10"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("addShortcut")}</span>
          </Button>

          {manageMode && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void onResetDefaults()}
              data-testid="quick-access-reset-btn"
              className="min-h-10"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("resetDefaults")}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("categoriesLabel")}>
        {(["all", ...SHORTCUT_CATEGORIES] as const).map((cat) => (
          <Button
            key={cat}
            size="sm"
            variant={filter === cat ? "primary" : "secondary"}
            aria-pressed={filter === cat}
            data-testid={`shortcut-filter-${cat}`}
            onClick={() => setFilter(cat)}
            className="min-h-9"
          >
            {t(`categories.${cat}`)}
          </Button>
        ))}
      </div>

      {/* Add / Edit Shortcut Form */}
      {showForm && (
        <Card elevated className="p-4" data-testid="shortcut-form-card">
          <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--fg-primary)]">
                {editingId ? t("editShortcutTitle") : t("addShortcutTitle")}
              </h3>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowForm(false)}
                aria-label={t("cancel")}
                className="min-h-9 min-w-9 px-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="shortcut-title"
                  className="block text-xs font-medium text-[var(--fg-secondary)]"
                >
                  {t("fields.title")}
                </label>
                <Input
                  id="shortcut-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("placeholders.title")}
                  data-testid="shortcut-title-input"
                  className="min-h-11"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="shortcut-subtitle"
                  className="block text-xs font-medium text-[var(--fg-secondary)]"
                >
                  {t("fields.subtitle")}
                </label>
                <Input
                  id="shortcut-subtitle"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder={t("placeholders.subtitle")}
                  data-testid="shortcut-subtitle-input"
                  className="min-h-11"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <label
                  htmlFor="shortcut-url"
                  className="block text-xs font-medium text-[var(--fg-secondary)]"
                >
                  {t("fields.url")}
                </label>
                <Input
                  id="shortcut-url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.edu"
                  inputMode="url"
                  dir="ltr"
                  data-testid="shortcut-url-input"
                  className="min-h-11 font-mono-code text-xs"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="shortcut-category"
                  className="block text-xs font-medium text-[var(--fg-secondary)]"
                >
                  {t("fields.category")}
                </label>
                <select
                  id="shortcut-category"
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as ShortcutCategory)
                  }
                  data-testid="shortcut-category-select"
                  className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--fg-primary)]"
                >
                  {SHORTCUT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {t(`categories.${cat}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {SHORTCUT_ACCENTS.map((itemAccent) => (
                  <button
                    key={itemAccent}
                    type="button"
                    aria-label={itemAccent}
                    aria-pressed={accent === itemAccent}
                    onClick={() => setAccent(itemAccent)}
                    className={cn(
                      "h-8 w-8 rounded-lg border text-xs font-bold cursor-pointer",
                      ACCENT_STYLES[itemAccent],
                      accent === itemAccent &&
                        "ring-2 ring-[var(--ring-focus)] ring-offset-2 ring-offset-[var(--bg-elevated)]",
                    )}
                  >
                    {accent === itemAccent ? "✓" : ""}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowForm(false)}
                  className="min-h-10"
                >
                  {t("cancel")}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  data-testid="shortcut-save-btn"
                  className="min-h-10 px-4"
                >
                  {editingId ? t("saveChanges") : t("createShortcut")}
                </Button>
              </div>
            </div>

            {formError && (
              <p role="alert" className="text-xs text-red-500">
                {formError}
              </p>
            )}
          </form>
        </Card>
      )}

      {/* Overflow-Proof Responsive Shortcut Cards Grid (Mobile + Tab A11 + Desktop) */}
      {visibleShortcuts.length === 0 ? (
        <Card className="py-8 text-center text-xs text-[var(--fg-muted)]">
          {t("empty")}
        </Card>
      ) : (
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
          data-testid="quick-access-grid"
        >
          {visibleShortcuts.map((item) => {
            const globalIndex = shortcuts.findIndex((s) => s.id === item.id);
            const canMoveEarlier = globalIndex > 0;
            const canMoveLater =
              globalIndex >= 0 && globalIndex < shortcuts.length - 1;

            return (
              <div
                key={item.id}
                draggable={manageMode}
                onDragStart={() => setDraggedId(item.id)}
                onDragOver={(e) => {
                  if (manageMode) e.preventDefault();
                }}
                onDrop={() => {
                  if (manageMode) void handleDropOnCard(item.id);
                }}
                data-testid={`quick-shortcut-card-${item.id}`}
                className={cn(
                  "flex min-w-0 max-w-full flex-col justify-between gap-2 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 transition-colors hover:border-[var(--accent-primary)]/40",
                  draggedId === item.id && "opacity-60",
                )}
              >
                <button
                  type="button"
                  onClick={() => onOpenUrl(item.url)}
                  data-testid={`quick-shortcut-open-${item.id}`}
                  className="flex min-w-0 w-full items-center gap-3 text-start cursor-pointer min-h-11"
                >
                  <div
                    className={cn(
                      "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border",
                      ACCENT_STYLES[item.accent],
                    )}
                  >
                    <ShortcutIcon shortcut={item} />
                  </div>
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <p className="truncate text-sm font-bold text-[var(--fg-primary)]">
                      {item.title}
                    </p>
                    <p className="truncate text-xs text-[var(--fg-secondary)]">
                      {item.subtitle}
                    </p>
                  </div>
                </button>

                {manageMode && (
                  <div className="flex items-center justify-between gap-1 border-t border-[var(--border-subtle)] pt-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={!canMoveEarlier}
                        aria-label={t("moveEarlier")}
                        data-testid={`shortcut-move-prev-${item.id}`}
                        onClick={() => void moveShortcut(item.id, -1)}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] disabled:opacity-40 cursor-pointer"
                      >
                        <EarlierIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={!canMoveLater}
                        aria-label={t("moveLater")}
                        data-testid={`shortcut-move-next-${item.id}`}
                        onClick={() => void moveShortcut(item.id, 1)}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] disabled:opacity-40 cursor-pointer"
                      >
                        <LaterIcon className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={t("edit")}
                        data-testid={`shortcut-edit-${item.id}`}
                        onClick={() => openEditForm(item)}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] hover:border-[var(--accent-primary)] cursor-pointer"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={t("delete")}
                        data-testid={`shortcut-delete-${item.id}`}
                        onClick={() => void onDeleteShortcut(item.id)}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-red-500 hover:border-red-500/40 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
