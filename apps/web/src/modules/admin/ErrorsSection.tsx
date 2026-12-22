"use client";

import { useCallback, useEffect, useState } from "react";
import { Bug, RefreshCw, Search, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import type { AdminErrorsResponse } from "./types";

interface ErrorsSectionProps {
  readonly onNotify: (message: string, variant?: "success" | "error") => void;
  readonly onActionComplete?: () => void;
}

export function ErrorsSection({
  onNotify,
  onActionComplete,
}: ErrorsSectionProps) {
  const t = useTranslations("admin.errors");
  const [source, setSource] = useState("all");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<AdminErrorsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadErrors = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (source !== "all") params.set("source", source);
      if (search.trim()) params.set("search", search.trim());
      const res = await fetch(`/api/admin/errors?${params.toString()}`, {
        cache: "no-store",
        credentials: "include",
      });
      if (res.ok) {
        setData((await res.json()) as AdminErrorsResponse);
      }
    } finally {
      setLoading(false);
    }
  }, [search, source]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadErrors();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadErrors]);

  async function purge(query: string, message: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/errors?${query}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        onNotify(t("purgeError"), "error");
        return;
      }
      onNotify(message, "success");
      await loadErrors();
      onActionComplete?.();
    } finally {
      setBusy(false);
    }
  }

  const events = data?.events ?? [];

  return (
    <div className="flex flex-col gap-4" data-testid="admin-section-errors">
      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchLabel")}
              data-testid="admin-errors-search"
              className="min-h-11 ps-10"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("sourceFilterLabel")}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              data-testid="admin-errors-source-filter"
              className="min-h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--fg-primary)]"
            >
              <option value="all">{t("sources.all")}</option>
              <option value="web">{t("sources.web")}</option>
              <option value="gateway">{t("sources.gateway")}</option>
              <option value="auth">{t("sources.auth")}</option>
              <option value="policy">{t("sources.policy")}</option>
            </select>

            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void purge("mode=expired", t("purgedExpired"))}
              data-testid="admin-errors-purge-expired"
              className="min-h-11"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("purgeExpired")}</span>
            </Button>

            <Button
              size="sm"
              variant="outline"
              disabled={busy || events.length === 0}
              onClick={() => void purge("mode=all", t("purgedAll"))}
              data-testid="admin-errors-purge-all"
              className="min-h-11 border-red-500/40 text-red-600 hover:bg-red-500/10 dark:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("purgeAll")}</span>
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => void loadErrors()}
              data-testid="admin-errors-refresh"
              className="min-h-11"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </Button>
          </div>
        </div>
      </Card>

      {events.length === 0 ? (
        <Card className="py-10 text-center text-sm text-[var(--fg-muted)]">
          {loading ? t("loading") : t("empty")}
        </Card>
      ) : (
        <div className="flex flex-col gap-3" data-testid="admin-errors-list">
          {events.map((ev) => (
            <Card
              key={ev.id}
              data-testid={`admin-error-card-${ev.id}`}
              className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-start"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="neutral">
                    <Bug className="h-3 w-3" aria-hidden="true" />
                    <span>{ev.source}</span>
                  </Badge>
                  <Badge variant="amber">
                    <span className="font-mono-code">{ev.errorCode}</span>
                  </Badge>
                  <Badge variant="accent">×{ev.occurrences}</Badge>
                  {ev.expired && (
                    <Badge variant="neutral">{t("expiredBadge")}</Badge>
                  )}
                </div>
                <p className="break-words text-sm text-[var(--fg-primary)]">
                  {ev.sanitizedMessage}
                </p>
                <p className="font-mono-code text-[11px] text-[var(--fg-muted)]">
                  {t("lastSeen")}: {new Date(ev.lastSeenAt).toLocaleString()}
                </p>
              </div>

              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={t("deleteOne")}
                onClick={() =>
                  void purge(
                    `id=${encodeURIComponent(ev.id)}`,
                    t("deletedOne"),
                  )
                }
                data-testid={`admin-error-delete-${ev.id}`}
                className="min-h-11 shrink-0 text-red-500 hover:bg-red-500/10"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
