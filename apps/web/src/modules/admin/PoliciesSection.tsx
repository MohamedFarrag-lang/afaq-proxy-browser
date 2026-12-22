"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldBan,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  DEFAULT_GLOBAL_LIMITS,
  normalizeBlockedDomainList,
  type GlobalLimitsPolicy,
} from "@afaq/shared";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import type { AdminPoliciesResponse } from "./types";

interface PoliciesSectionProps {
  readonly onNotify: (message: string, variant?: "success" | "error") => void;
  readonly onActionComplete?: () => void;
}

export function PoliciesSection({
  onNotify,
  onActionComplete,
}: PoliciesSectionProps) {
  const t = useTranslations("admin.policies");
  const [limits, setLimits] = useState<GlobalLimitsPolicy>({
    ...DEFAULT_GLOBAL_LIMITS,
  });
  const [blockedDomains, setBlockedDomains] = useState<string[]>([]);
  const [domainInput, setDomainInput] = useState("");
  const [customCount, setCustomCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lastSyncStatus, setLastSyncStatus] = useState<
    "idle" | "synced" | "unsynced"
  >("idle");

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/policies", {
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) return;
      const json = (await res.json()) as AdminPoliciesResponse;
      setLimits(json.policies.limits);
      setBlockedDomains([...json.policies.blockedDomains]);
      setCustomCount(json.customUserQuotasCount);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const res = await fetch("/api/admin/policies", {
          cache: "no-store",
          credentials: "include",
        });
        if (!cancelled && res.ok) {
          const json = (await res.json()) as AdminPoliciesResponse;
          setLimits(json.policies.limits);
          setBlockedDomains([...json.policies.blockedDomains]);
          setCustomCount(json.customUserQuotasCount);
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

  function handleAddDomain() {
    const normalized = normalizeBlockedDomainList([
      ...blockedDomains,
      ...domainInput.split(/[\s,]+/),
    ]);
    setBlockedDomains(normalized);
    setDomainInput("");
  }

  function handleRemoveDomain(domain: string) {
    setBlockedDomains((prev) => prev.filter((item) => item !== domain));
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const mergedDomains = normalizeBlockedDomainList([
        ...blockedDomains,
        ...domainInput.split(/[\s,]+/),
      ]);

      const res = await fetch("/api/admin/policies", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          limits,
          blockedDomains: mergedDomains,
        }),
      });
      if (!res.ok) {
        onNotify(t("saveError"), "error");
        return;
      }

      const json = (await res.json()) as {
        policies: {
          limits: GlobalLimitsPolicy;
          blockedDomains: string[];
        };
        gatewaySync: { synced: boolean };
      };
      setLimits(json.policies.limits);
      setBlockedDomains(json.policies.blockedDomains);
      setDomainInput("");
      setLastSyncStatus(json.gatewaySync.synced ? "synced" : "unsynced");
      onNotify(
        json.gatewaySync.synced ? t("savedAndSynced") : t("savedGatewayPending"),
        "success",
      );
      onActionComplete?.();
    } catch {
      onNotify(t("saveError"), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSave(e)}
      className="flex flex-col gap-4"
      data-testid="admin-section-policies"
    >
      {/* Global Usage Quotas */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <h2 className="text-base font-bold text-[var(--fg-primary)]">
              {t("quotasHeading")}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="neutral">
              {t("customOverridesCount", { count: customCount })}
            </Badge>
            {lastSyncStatus === "synced" && (
              <Badge variant="accent" data-testid="gateway-sync-badge">
                {t("gatewaySyncedBadge")}
              </Badge>
            )}
            {lastSyncStatus === "unsynced" && (
              <Badge variant="amber" data-testid="gateway-sync-badge">
                {t("gatewayOfflineBadge")}
              </Badge>
            )}
          </div>
        </div>

        <p className="text-xs leading-6 text-[var(--fg-secondary)]">
          {t("quotasDescription")}
        </p>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              "dailyProxyMb",
              "maxTransferMb",
              "dailyQureoRequests",
              "maxConcurrentWs",
              "maxConcurrentStreams",
            ] as const
          ).map((field) => (
            <label key={field} className="block space-y-1.5">
              <span className="block text-xs font-semibold text-[var(--fg-primary)]">
                {t(`fields.${field}`)}
              </span>
              <Input
                type="number"
                inputMode="numeric"
                min={field === "dailyQureoRequests" ? 0 : 1}
                disabled={loading || saving}
                value={limits[field]}
                onChange={(e) =>
                  setLimits((prev) => ({
                    ...prev,
                    [field]: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                data-testid={`policy-input-${field}`}
                className="min-h-11 font-mono-code text-sm"
              />
              <span className="block text-[11px] text-[var(--fg-muted)]">
                {t(`hints.${field}`)}
              </span>
            </label>
          ))}
        </div>
      </Card>

      {/* Blocked Domains Denylist */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldBan
            className="h-4 w-4 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[var(--fg-primary)]">
            {t("blockedDomainsHeading")}
          </h2>
          <Badge variant="neutral">{blockedDomains.length}</Badge>
        </div>

        <p className="text-xs leading-6 text-[var(--fg-secondary)]">
          {t("blockedDomainsDescription")}
        </p>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddDomain();
              }
            }}
            placeholder="ads.example.com"
            dir="ltr"
            aria-label={t("addDomainLabel")}
            data-testid="policy-domain-input"
            className="min-h-11 flex-1 font-mono-code text-xs"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={handleAddDomain}
            data-testid="policy-domain-add-btn"
            className="min-h-11 shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t("addDomain")}</span>
          </Button>
        </div>

        {blockedDomains.length === 0 ? (
          <p className="text-xs text-[var(--fg-muted)]">
            {t("noBlockedDomains")}
          </p>
        ) : (
          <div
            className="flex flex-wrap gap-2"
            data-testid="policy-blocked-domains-list"
          >
            {blockedDomains.map((domain) => (
              <span
                key={domain}
                data-testid={`blocked-domain-chip-${domain}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono-code text-xs text-[var(--fg-primary)]"
              >
                <span dir="ltr">{domain}</span>
                <button
                  type="button"
                  aria-label={t("removeDomain", { domain })}
                  onClick={() => handleRemoveDomain(domain)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-red-500 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </Card>

      {/* Save Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={loading || saving}
          onClick={() => void loadPolicies()}
          className="min-h-11"
        >
          <RefreshCw
            className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{t("reload")}</span>
        </Button>

        <Button
          type="submit"
          variant="primary"
          disabled={loading || saving}
          data-testid="policy-save-btn"
          className="min-h-11 px-5"
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>{saving ? t("saving") : t("saveAndSync")}</span>
        </Button>
      </div>
    </form>
  );
}
