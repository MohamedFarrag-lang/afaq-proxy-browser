"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Cpu,
  Gauge,
  HardDrive,
  Radio,
  RefreshCw,
  ShieldAlert,
  Wifi,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { AdminMetricsResponse } from "./types";

function formatBytesToMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PerformanceSection() {
  const t = useTranslations("admin.performance");
  const [data, setData] = useState<AdminMetricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/metrics", {
        cache: "no-store",
        credentials: "include",
      });
      if (res.ok) {
        setData((await res.json()) as AdminMetricsResponse);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const res = await fetch("/api/admin/metrics", {
          cache: "no-store",
          credentials: "include",
        });
        if (!cancelled && res.ok) {
          setData((await res.json()) as AdminMetricsResponse);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = window.setInterval(() => {
      void loadMetrics();
    }, 5_000);
    return () => window.clearInterval(interval);
  }, [autoRefresh, loadMetrics]);

  const gateway = data?.gateway;
  const metrics = gateway?.reachable ? gateway.metrics : null;

  return (
    <div className="flex flex-col gap-4" data-testid="admin-section-performance">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge
            variant={gateway?.reachable ? "accent" : "amber"}
            data-testid="gateway-health-badge"
          >
            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {gateway?.reachable ? t("gatewayOnline") : t("gatewayOffline")}
            </span>
          </Badge>
          {data?.fetchedAt && (
            <span className="font-mono-code text-[11px] text-[var(--fg-muted)]">
              {new Date(data.fetchedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={autoRefresh ? "primary" : "secondary"}
            aria-pressed={autoRefresh}
            onClick={() => setAutoRefresh((cur) => !cur)}
            data-testid="admin-metrics-autorefresh"
            className="min-h-11"
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>{autoRefresh ? t("autoRefreshOn") : t("autoRefreshOff")}</span>
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => void loadMetrics()}
            data-testid="admin-metrics-refresh"
            className="min-h-11"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{t("refresh")}</span>
          </Button>
        </div>
      </div>

      {/* Platform DB Overview */}
      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card elevated className="p-4">
            <p className="text-xs text-[var(--fg-muted)]">{t("platform.totalUsers")}</p>
            <p
              className="mt-1 font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
              data-testid="metric-total-users"
            >
              {data.platform.totalUsers}
            </p>
          </Card>
          <Card elevated className="p-4">
            <p className="text-xs text-[var(--fg-muted)]">{t("platform.activeSessions")}</p>
            <p
              className="mt-1 font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
              data-testid="metric-active-sessions"
            >
              {data.platform.activeSessions}
            </p>
          </Card>
          <Card elevated className="p-4">
            <p className="text-xs text-[var(--fg-muted)]">{t("platform.bannedUsers")}</p>
            <p
              className="mt-1 font-mono-code text-2xl font-bold text-[var(--amber-fg)]"
              data-testid="metric-banned-users"
            >
              {data.platform.bannedUsers}
            </p>
          </Card>
          <Card elevated className="p-4">
            <p className="text-xs text-[var(--fg-muted)]">{t("platform.activeErrors")}</p>
            <p
              className="mt-1 font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
              data-testid="metric-active-errors"
            >
              {data.platform.activeErrors}
            </p>
          </Card>
        </div>
      )}

      {/* Live Gateway Telemetry */}
      {gateway && !gateway.reachable && (
        <Card
          elevated
          data-testid="gateway-offline-notice"
          className="border-amber-500/30 p-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--amber-fg)]"
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-bold text-[var(--fg-primary)]">
                {t("offlineHeading")}
              </p>
              <p className="text-xs text-[var(--fg-secondary)]">
                {t("offlineDescription")} ({gateway.error})
              </p>
            </div>
          </div>
        </Card>
      )}

      {metrics && gateway?.reachable && (
        <>
          <div
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            data-testid="gateway-live-metrics-grid"
          >
            <Card className="p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
                <span>{t("gateway.activeConnections")}</span>
                <Wifi className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              </div>
              <p
                className="font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
                data-testid="metric-active-ws"
              >
                {metrics.connections.activeWebSockets}
              </p>
              <p className="text-[11px] text-[var(--fg-secondary)]">
                {t("gateway.activeUsers", { count: metrics.connections.activeUsers })} ·{" "}
                {t("gateway.revoked", { count: metrics.connections.totalRevoked })}
              </p>
            </Card>

            <Card className="p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
                <span>{t("gateway.streams")}</span>
                <Activity className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              </div>
              <p
                className="font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
                data-testid="metric-active-streams"
              >
                {metrics.streams.active}
              </p>
              <p className="text-[11px] text-[var(--fg-secondary)]">
                {t("gateway.streamsSummary", {
                  opened: metrics.streams.totalOpened,
                  blocked: metrics.streams.totalBlocked,
                })}
              </p>
            </Card>

            <Card className="p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
                <span>{t("gateway.memory")}</span>
                <HardDrive className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              </div>
              <p
                className="font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
                data-testid="metric-memory-rss"
              >
                {formatBytesToMb(metrics.runtime.rssBytes)}
              </p>
              <p className="text-[11px] text-[var(--fg-secondary)]">
                Heap: {formatBytesToMb(metrics.runtime.heapUsedBytes)}
              </p>
            </Card>

            <Card className="p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
                <span>{t("gateway.cpuAndLatency")}</span>
                <Cpu className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              </div>
              <p
                className="font-mono-code text-2xl font-bold text-[var(--fg-primary)]"
                data-testid="metric-cpu-percent"
              >
                {metrics.runtime.cpuPercent ?? 0}%
              </p>
              <p className="text-[11px] text-[var(--fg-secondary)]" data-testid="metric-latency">
                P95: {metrics.runtime.eventLoopP95Ms} ms · RTT:{" "}
                {gateway.probeLatencyMs} ms
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Card className="p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--fg-primary)]">
                <Gauge className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t("gateway.trafficHeading")}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[var(--bg-elevated)] p-3">
                  <p className="text-[var(--fg-muted)]">{t("gateway.bytesIn")}</p>
                  <p className="mt-1 font-mono-code text-sm font-bold text-[var(--fg-primary)]">
                    {formatBytesToMb(metrics.traffic.totalBytesIn)}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-elevated)] p-3">
                  <p className="text-[var(--fg-muted)]">{t("gateway.bytesOut")}</p>
                  <p className="mt-1 font-mono-code text-sm font-bold text-[var(--fg-primary)]">
                    {formatBytesToMb(metrics.traffic.totalBytesOut)}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-[var(--fg-muted)]">
                {t("gateway.uptime", { seconds: Math.round(metrics.uptimeSeconds) })} ·{" "}
                {t("gateway.blockedDomainsSynced", {
                  count: metrics.policy?.blockedDomainsCount ?? 0,
                })}
              </p>
            </Card>

            <Card className="p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--fg-primary)]">
                <ShieldAlert className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t("gateway.blockedReasonsHeading")}</span>
              </div>
              {Object.keys(metrics.streams.blockedByReason).length === 0 ? (
                <p className="text-xs text-[var(--fg-muted)]">
                  {t("gateway.noBlockedStreams")}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(metrics.streams.blockedByReason).map(
                    ([reason, total]) => (
                      <Badge key={reason} variant="neutral">
                        <span className="font-mono-code">{reason}</span>:{" "}
                        <strong>{total}</strong>
                      </Badge>
                    ),
                  )}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
