"use client";

import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Download,
  Edit3,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { isSafeWebUrl } from "../omnibox";
import {
  DEFAULT_FOLDER_ID,
  exportBookmarksJson,
  importBookmarksJson,
  type BookmarkFolder,
  type BookmarkItem,
} from "../storage";

interface BookmarksDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly bookmarks: readonly BookmarkItem[];
  readonly folders: readonly BookmarkFolder[];
  readonly activeUrl: string | null;
  readonly activeTitle: string;
  readonly onOpenUrl: (url: string) => void;
  readonly onSaveBookmark: (item: BookmarkItem) => Promise<void>;
  readonly onDeleteBookmark: (id: string) => Promise<void>;
  readonly onCreateFolder: (name: string) => Promise<void>;
  readonly onRenameFolder: (id: string, name: string) => Promise<void>;
  readonly onDeleteFolder: (id: string) => Promise<void>;
  readonly onRefreshAll: () => Promise<void>;
}

export function BookmarksDrawer({
  open,
  onClose,
  bookmarks,
  folders,
  activeUrl,
  activeTitle,
  onOpenUrl,
  onSaveBookmark,
  onDeleteBookmark,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onRefreshAll,
}: BookmarksDrawerProps) {
  const t = useTranslations("browser.bookmarks");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFolder, setSelectedFolder] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formUrl, setFormUrl] = useState("");
  const [formFolderId, setFormFolderId] = useState<string>(DEFAULT_FOLDER_ID);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderValue, setRenameFolderValue] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredBookmarks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookmarks.filter((item) => {
      if (selectedFolder !== "all" && item.folderId !== selectedFolder) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q)
      );
    });
  }, [bookmarks, search, selectedFolder]);

  if (!open) return null;

  async function handleSaveForm(event: FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    const trimmedUrl = formUrl.trim();
    if (!isSafeWebUrl(trimmedUrl)) {
      setErrorMsg(t("unsafeUrl"));
      return;
    }

    const now = Date.now();
    const existing = editingId
      ? bookmarks.find((b) => b.id === editingId)
      : undefined;

    await onSaveBookmark({
      id: existing?.id ?? `bm-${now}-${Math.random().toString(36).slice(2, 7)}`,
      title: formTitle.trim() || trimmedUrl,
      url: trimmedUrl,
      folderId: formFolderId || DEFAULT_FOLDER_ID,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    setEditingId(null);
    setFormTitle("");
    setFormUrl("");
    setFeedback(t("saved"));
  }

  async function handleAddFolder(event: FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    const clean = newFolderName.trim();
    if (!clean) return;
    await onCreateFolder(clean);
    setNewFolderName("");
  }

  async function handleExport() {
    const json = await exportBookmarksJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "afaq-bookmarks.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setFeedback(t("exported"));
  }

  async function handleImportChange(event: ChangeEvent<HTMLInputElement>) {
    setErrorMsg(null);
    setFeedback(null);
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = await importBookmarksJson(text);
      await onRefreshAll();
      setFeedback(
        t("imported", {
          count: result.importedBookmarks,
        }),
      );
    } catch {
      setErrorMsg(t("importError"));
    } finally {
      event.target.value = "";
    }
  }

  return (
    <aside
      aria-label={t("title")}
      data-testid="bookmarks-drawer"
      className="flex h-full w-full max-w-sm shrink-0 flex-col border-s border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Star className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="truncate text-sm font-bold text-[var(--fg-primary)]">
            {t("title")}
          </h2>
          <Badge variant="neutral">{bookmarks.length}</Badge>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={onClose}
          aria-label={t("close")}
          data-testid="close-bookmarks-drawer"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {/* Add / Edit Bookmark Form */}
        <form
          onSubmit={(e) => void handleSaveForm(e)}
          className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--fg-primary)]">
              {editingId ? t("editHeading") : t("addHeading")}
            </p>
            {activeUrl && !editingId && (
              <button
                type="button"
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                onClick={() => {
                  setFormTitle(activeTitle);
                  setFormUrl(activeUrl);
                }}
              >
                {t("useCurrentTab")}
              </button>
            )}
          </div>

          <Input
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            placeholder={t("titlePlaceholder")}
            data-testid="bookmark-title-input"
            className="h-9 text-xs"
          />
          <Input
            value={formUrl}
            onChange={(e) => setFormUrl(e.target.value)}
            placeholder="https://example.com"
            data-testid="bookmark-url-input"
            className="h-9 text-xs"
            dir="ltr"
          />
          <div className="flex items-center gap-2">
            <select
              value={formFolderId}
              onChange={(e) => setFormFolderId(e.target.value)}
              aria-label={t("folderLabel")}
              className="h-9 min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--fg-primary)]"
            >
              <option value={DEFAULT_FOLDER_ID}>{t("defaultFolder")}</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
            <Button
              type="submit"
              size="sm"
              data-testid="bookmark-save-btn"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{editingId ? t("update") : t("add")}</span>
            </Button>
          </div>
          {editingId && (
            <Button
              size="sm"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setEditingId(null);
                setFormTitle("");
                setFormUrl("");
              }}
            >
              {t("cancelEdit")}
            </Button>
          )}
        </form>

        {/* Folders CRUD */}
        <div className="space-y-2">
          <form onSubmit={(e) => void handleAddFolder(e)} className="flex gap-2">
            <Input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder={t("newFolderPlaceholder")}
              data-testid="bookmark-folder-input"
              className="h-8 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              data-testid="bookmark-folder-add-btn"
              aria-label={t("createFolder")}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </Button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={selectedFolder === "all" ? "primary" : "secondary"}
              onClick={() => setSelectedFolder("all")}
            >
              {t("allFolders")}
            </Button>
            <Button
              size="sm"
              variant={
                selectedFolder === DEFAULT_FOLDER_ID ? "primary" : "secondary"
              }
              onClick={() => setSelectedFolder(DEFAULT_FOLDER_ID)}
            >
              {t("defaultFolder")}
            </Button>
            {folders.map((folder) => (
              <div
                key={folder.id}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-xs"
              >
                {renamingFolderId === folder.id ? (
                  <input
                    value={renameFolderValue}
                    onChange={(e) => setRenameFolderValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (renameFolderValue.trim()) {
                          void onRenameFolder(folder.id, renameFolderValue.trim());
                        }
                        setRenamingFolderId(null);
                      }
                    }}
                    onBlur={() => setRenamingFolderId(null)}
                    className="w-20 rounded bg-[var(--bg-surface)] px-1 text-xs text-[var(--fg-primary)]"
                    autoFocus
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setSelectedFolder(folder.id)}
                    className={`max-w-28 truncate font-medium cursor-pointer ${
                      selectedFolder === folder.id
                        ? "text-[var(--accent-primary)]"
                        : "text-[var(--fg-primary)]"
                    }`}
                  >
                    {folder.name}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={t("renameFolder")}
                  className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)] cursor-pointer"
                  onClick={() => {
                    setRenamingFolderId(folder.id);
                    setRenameFolderValue(folder.name);
                  }}
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={t("deleteFolder")}
                  className="text-[var(--fg-muted)] hover:text-red-500 cursor-pointer"
                  onClick={() => {
                    if (selectedFolder === folder.id) {
                      setSelectedFolder("all");
                    }
                    void onDeleteFolder(folder.id);
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Search + Export / Import */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 start-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="h-8 ps-8 text-xs"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void handleExport()}
            title={t("export")}
            aria-label={t("export")}
            data-testid="bookmarks-export-btn"
          >
            <Download className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            title={t("import")}
            aria-label={t("import")}
            data-testid="bookmarks-import-btn"
          >
            <Upload className="h-3.5 w-3.5" />
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportChange(e)}
            className="hidden"
          />
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs text-red-500">
            {errorMsg}
          </p>
        )}
        {feedback && (
          <p role="status" className="text-xs text-[var(--accent-primary)]">
            {feedback}
          </p>
        )}

        {/* Bookmark List */}
        {filteredBookmarks.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--fg-muted)]">
            {t("empty")}
          </p>
        ) : (
          <ul className="space-y-2" data-testid="bookmarks-list">
            {filteredBookmarks.map((item) => (
              <li
                key={item.id}
                data-testid={`bookmark-item-${item.id}`}
                className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5"
              >
                <button
                  type="button"
                  onClick={() => onOpenUrl(item.url)}
                  className="min-w-0 flex-1 text-start cursor-pointer"
                >
                  <p className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                    {item.title}
                  </p>
                  <p
                    className="truncate font-mono-code text-[11px] text-[var(--fg-muted)]"
                    dir="ltr"
                  >
                    {item.url}
                  </p>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={t("edit")}
                    onClick={() => {
                      setEditingId(item.id);
                      setFormTitle(item.title);
                      setFormUrl(item.url);
                      setFormFolderId(item.folderId);
                    }}
                    className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={t("delete")}
                    onClick={() => void onDeleteBookmark(item.id)}
                    className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
