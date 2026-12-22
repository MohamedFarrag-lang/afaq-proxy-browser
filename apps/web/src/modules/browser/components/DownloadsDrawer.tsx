"use client";

import { AlertTriangle, CheckCircle2, Download, Loader2, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatBytes } from "../downloads";
import type { DownloadRecord } from "../storage";

interface DownloadsDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly downloads: readonly DownloadRecord[];
  readonly maxDownloadMb: number;
  readonly onClearDownloads: () => Promise<void>;
}

export function DownloadsDrawer({
  open,
  onClose,
  downloads,
  maxDownloadMb,
  onClearDownloads,
}: DownloadsDrawerProps) {
  const t = useTranslations("browser.downloads");

  if (!open) return null;

  return (
    <aside
      aria-label={t("title")}
      data-testid="downloads-drawer"
      className="flex h-full w-full max-w-sm shrink-0 flex-col border-s border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Download
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="truncate text-sm font-bold text-[var(--fg-primary)]">
            {t("title")}
          </h2>
          <Badge variant="neutral">{downloads.length}</Badge>
        </div>
        <div className="flex items-center gap-1">
          {downloads.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void onClearDownloads()}
              aria-label={t("clear")}
              data-testid="clear-downloads-btn"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={onClose}
            aria-label={t("close")}
            data-testid="close-downloads-drawer"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs leading-5 text-[var(--fg-secondary)]">
          <p className="font-semibold text-[var(--fg-primary)]">
            {t("capabilitiesHeading")}
          </p>
          <p className="mt-1">{t("capabilitiesNote", { maxMb: maxDownloadMb })}</p>
        </div>

        {downloads.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--fg-muted)]">
            {t("empty")}
          </p>
        ) : (
          <ul className="space-y-2.5" data-testid="downloads-list">
            {downloads.map((item) => {
              const percent =
                item.totalBytes && item.totalBytes > 0
                  ? Math.min(
                      100,
                      Math.round((item.bytesReceived / item.totalBytes) * 100),
                    )
                  : item.status === "completed"
                    ? 100
                    : 0;

              return (
                <li
                  key={item.id}
                  data-testid={`download-item-${item.status}`}
                  className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
                >
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-xs font-semibold text-[var(--fg-primary)]"
                        dir="ltr"
                      >
                        {item.filename}
                      </p>
                      <p className="truncate font-mono-code text-[11px] text-[var(--fg-muted)]">
                        {formatBytes(item.bytesReceived)}
                        {item.totalBytes ? ` / ${formatBytes(item.totalBytes)}` : ""} ·{" "}
                        {item.mimeType}
                      </p>
                    </div>
                    {item.status === "completed" ? (
                      <Badge variant="accent" className="shrink-0">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span>{t("status.completed")}</span>
                      </Badge>
                    ) : item.status === "in_progress" ? (
                      <Badge variant="neutral" className="shrink-0">
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        <span>{percent}%</span>
                      </Badge>
                    ) : (
                      <Badge variant="amber" className="shrink-0">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {item.status === "blocked_size"
                            ? t("status.blockedSize")
                            : t("status.failed")}
                        </span>
                      </Badge>
                    )}
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-150"
                      style={{ width: `${percent}%` }}
                    />
                  </div>

                  {item.errorMessage && (
                    <p className="text-[11px] text-amber-500">
                      {item.errorMessage}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
