"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { UsageBarChart } from "./UsageBarChart";
import type { AdminUsageResponse } from "./types";

const RANGE_OPTIONS = [7, 14, 30] as const;

export function UsageSection() {
  const t = useTranslations("admin.usage");
  const [days, setDays] = useState<7 | 14 | 30>(14);
  const [data, setData] = useState<AdminUsageResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const res = await fetch(`/api/admin/usage?days=${days}`, {
          cache: "no-store",
          credentials: "include",
        });
        if (!cancelled && res.ok) {
          setData((await res.json()) as AdminUsageResponse);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [days]);

  return (
    <div className="flex flex-col gap-4" data-testid="admin-section-usage">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[var(--fg-secondary)]">
          <ShieldCheck
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <span>{t("privacyBanner")}</span>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label={t("rangeLabel")}>
          {RANGE_OPTIONS.map((opt) => (
            <Button
              key={opt}
              size="sm"
              variant={days === opt ? "primary" : "secondary"}
              aria-pressed={days === opt}
              onClick={() => setDays(opt)}
              data-testid={`admin-usage-range-${opt}`}
              className="min-h-11"
            >
              {t("daysOption", { count: opt })}
            </Button>
          ))}
        </div>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card elevated className="p-4">
              <p className="text-xs text-[var(--fg-muted)]">{t("kpis.proxyMb")}</p>
              <p
                className="mt-1 font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
                data-testid="usage-total-proxy-mb"
              >
                {data.totals.proxyMbTotal} MB
              </p>
            </Card>
            <Card elevated className="p-4">
              <p className="text-xs text-[var(--fg-muted)]">
                {t("kpis.proxySessions")}
              </p>
              <p
                className="mt-1 font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
                data-testid="usage-total-sessions"
              >
                {data.totals.proxySessionsCount}
              </p>
            </Card>
            <Card elevated className="p-4">
              <p className="text-xs text-[var(--fg-muted)]">
                {t("kpis.transferRooms")}
              </p>
              <p className="mt-1 font-mono-code text-2xl font-bold text-[var(--fg-primary)]">
                {data.totals.transferRoomsCount}
              </p>
            </Card>
            <Card elevated className="p-4">
              <p className="text-xs text-[var(--fg-muted)]">
                {t("kpis.qureoRequests")}
              </p>
              <p className="mt-1 font-mono-code text-2xl font-bold text-[var(--fg-primary)]">
                {data.totals.qureoRequestsCount}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <UsageBarChart
              title={t("charts.proxySessions")}
              unitLabel={t("units.sessions")}
              emptyLabel={t("empty")}
              testId="chart-proxy-sessions"
              points={data.series.map((pt) => ({
                label: pt.day,
                value: pt.proxySessionsCount,
                tooltip: `${pt.day}: ${pt.proxySessionsCount}`,
              }))}
            />
            <UsageBarChart
              title={t("charts.proxyVolume")}
              unitLabel="MB"
              emptyLabel={t("empty")}
              testId="chart-proxy-volume"
              points={data.series.map((pt) => ({
                label: pt.day,
                value: pt.proxyMbTotal,
                tooltip: `${pt.day}: ${pt.proxyMbTotal} MB`,
              }))}
            />
          </div>
        </>
      )}

      {!data && loading && (
        <Card className="py-10 text-center text-sm text-[var(--fg-muted)]">
          {t("loading")}
        </Card>
      )}
    </div>
  );
}
