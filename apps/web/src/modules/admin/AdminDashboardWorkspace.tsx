"use client";

import { useCallback, useState } from "react";
import {
  Activity,
  BarChart3,
  Bug,
  CheckCircle2,
  ClipboardList,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { AuditSection } from "./AuditSection";
import { ErrorsSection } from "./ErrorsSection";
import { PerformanceSection } from "./PerformanceSection";
import { PoliciesSection } from "./PoliciesSection";
import { UsageSection } from "./UsageSection";
import { UsersSection } from "./UsersSection";

type AdminTab =
  | "users"
  | "performance"
  | "usage"
  | "errors"
  | "policies"
  | "audit";

interface AdminDashboardWorkspaceProps {
  readonly adminName: string;
  readonly adminEmail: string;
}

const TABS: ReadonlyArray<{
  readonly id: AdminTab;
  readonly icon: typeof Users;
}> = [
  { id: "users", icon: Users },
  { id: "performance", icon: Activity },
  { id: "usage", icon: BarChart3 },
  { id: "errors", icon: Bug },
  { id: "policies", icon: SlidersHorizontal },
  { id: "audit", icon: ClipboardList },
];

export function AdminDashboardWorkspace({
  adminName,
  adminEmail,
}: AdminDashboardWorkspaceProps) {
  const t = useTranslations("admin");
  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const [auditRefreshToken, setAuditRefreshToken] = useState(0);
  const [notice, setNotice] = useState<{
    readonly message: string;
    readonly variant: "success" | "error";
  } | null>(null);

  const handleNotify = useCallback(
    (message: string, variant: "success" | "error" = "success") => {
      setNotice({ message, variant });
    },
    [],
  );

  const bumpAudit = useCallback(() => {
    setAuditRefreshToken((n) => n + 1);
  }, []);

  return (
    <main
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8"
      data-testid="admin-dashboard-workspace"
    >
      {/* Top Executive Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 space-y-1.5">
          <Badge variant="accent" className="w-fit">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("rbacBadge")}</span>
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--fg-primary)] sm:text-3xl">
            {t("title")}
          </h1>
          <p className="text-sm text-[var(--fg-secondary)]">{t("subtitle")}</p>
        </div>

        <div className="flex shrink-0 flex-col items-start rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs sm:items-end">
          <span className="font-semibold text-[var(--fg-primary)]">
            {adminName}
          </span>
          <span className="font-mono-code text-[11px] text-[var(--fg-muted)]" dir="ltr">
            {adminEmail}
          </span>
        </div>
      </div>

      {/* Live Action Notice */}
      {notice && (
        <div
          role={notice.variant === "error" ? "alert" : "status"}
          data-testid="admin-notice-banner"
          className={cn(
            "flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium",
            notice.variant === "error"
              ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
              : "border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-primary)]",
          )}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            aria-label={t("dismissNotice")}
            onClick={() => setNotice(null)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Touch-Friendly 6-Section Tab Strip (Tab A11 + Mobile + Desktop) */}
      <div
        role="tablist"
        aria-label={t("tabsLabel")}
        className="flex items-center gap-2 overflow-x-auto pb-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <Button
              key={tab.id}
              role="tab"
              aria-selected={active}
              size="sm"
              variant={active ? "primary" : "secondary"}
              onClick={() => setActiveTab(tab.id)}
              data-testid={`admin-tab-${tab.id}`}
              className="min-h-11 shrink-0 px-3.5"
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t(`tabs.${tab.id}`)}</span>
            </Button>
          );
        })}
      </div>

      {/* Active Section Panel */}
      <div className="min-w-0 flex-1">
        {activeTab === "users" && (
          <UsersSection onNotify={handleNotify} onActionComplete={bumpAudit} />
        )}
        {activeTab === "performance" && <PerformanceSection />}
        {activeTab === "usage" && <UsageSection />}
        {activeTab === "errors" && (
          <ErrorsSection onNotify={handleNotify} onActionComplete={bumpAudit} />
        )}
        {activeTab === "policies" && (
          <PoliciesSection onNotify={handleNotify} onActionComplete={bumpAudit} />
        )}
        {activeTab === "audit" && (
          <AuditSection refreshToken={auditRefreshToken} />
        )}
      </div>
    </main>
  );
}
