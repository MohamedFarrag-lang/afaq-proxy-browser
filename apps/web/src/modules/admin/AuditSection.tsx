"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardList, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { AdminAuditResponse } from "./types";

interface AuditSectionProps {
  readonly refreshToken: number;
}

export function AuditSection({ refreshToken }: AuditSectionProps) {
  const t = useTranslations("admin.audit");
  const [data, setData] = useState<AdminAuditResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/audit?limit=50", {
        cache: "no-store",
        credentials: "include",
      });
      if (res.ok) {
        setData((await res.json()) as AdminAuditResponse);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const res = await fetch("/api/admin/audit?limit=50", {
          cache: "no-store",
          credentials: "include",
        });
        if (!cancelled && res.ok) {
          setData((await res.json()) as AdminAuditResponse);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [refreshToken]);

  const logs = data?.logs ?? [];

  return (
    <div className="flex flex-col gap-4" data-testid="admin-section-audit">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[var(--fg-secondary)]">
          <ClipboardList
            className="h-4 w-4 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <span>{t("description")}</span>
        </div>

        <Button
          size="sm"
          variant="secondary"
          onClick={() => void loadAudit()}
          data-testid="admin-audit-refresh"
          className="min-h-11"
        >
          <RefreshCw
            className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{t("refresh")}</span>
        </Button>
      </div>

      {logs.length === 0 ? (
        <Card className="py-10 text-center text-sm text-[var(--fg-muted)]">
          {loading ? t("loading") : t("empty")}
        </Card>
      ) : (
        <div className="flex flex-col gap-2.5" data-testid="admin-audit-list">
          {logs.map((entry) => (
            <Card
              key={entry.id}
              data-testid={`admin-audit-row-${entry.id}`}
              className="flex flex-col gap-2 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="accent">
                    <span className="font-mono-code">{entry.action}</span>
                  </Badge>
                  {entry.adminEmail && (
                    <span
                      className="font-mono-code text-xs text-[var(--fg-secondary)]"
                      dir="ltr"
                    >
                      {entry.adminEmail}
                    </span>
                  )}
                  {entry.targetUserEmail && (
                    <span
                      className="font-mono-code text-xs text-[var(--fg-muted)]"
                      dir="ltr"
                    >
                      → {entry.targetUserEmail}
                    </span>
                  )}
                </div>
                <span className="font-mono-code text-[11px] text-[var(--fg-muted)]">
                  {new Date(entry.createdAt).toLocaleString()}
                </span>
              </div>

              {Object.keys(entry.metadata).length > 0 && (
                <pre
                  dir="ltr"
                  className="overflow-x-auto rounded-xl bg-[var(--bg-elevated)] p-2.5 font-mono-code text-[11px] text-[var(--fg-secondary)]"
                >
                  {JSON.stringify(entry.metadata)}
                </pre>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
