"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sliders,
  UserCheck,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { GlobalLimitsPolicy } from "@afaq/shared";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { formatDisplayIdentifier } from "@/lib/auth-identifier";
import type { AdminUserItem, AdminUsersResponse } from "./types";

interface UsersSectionProps {
  readonly onNotify: (message: string, variant?: "success" | "error") => void;
  readonly onActionComplete?: () => void;
}

export function UsersSection({
  onNotify,
  onActionComplete,
}: UsersSectionProps) {
  const t = useTranslations("admin.users");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "user" | "admin">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "banned">(
    "all",
  );
  const [data, setData] = useState<AdminUsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [banReasonDraft, setBanReasonDraft] = useState<Record<string, string>>(
    {},
  );
  const [editingQuotaUserId, setEditingQuotaUserId] = useState<string | null>(
    null,
  );
  const [quotaDraft, setQuotaDraft] = useState<GlobalLimitsPolicy | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (roleFilter !== "all") params.set("role", roleFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);

      const res = await fetch(`/api/admin/users?${params.toString()}`, {
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) {
        onNotify(t("loadError"), "error");
        return;
      }
      const json = (await res.json()) as AdminUsersResponse;
      setData(json);
    } catch {
      onNotify(t("loadError"), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify, roleFilter, search, statusFilter, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadUsers();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadUsers]);

  async function runUserAction(
    userId: string,
    payload: Record<string, unknown>,
    successMessage: string,
  ) {
    setBusyUserId(userId);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        onNotify(json.error ?? t("actionError"), "error");
        return;
      }
      onNotify(successMessage, "success");
      setEditingQuotaUserId(null);
      await loadUsers();
      onActionComplete?.();
    } catch {
      onNotify(t("actionError"), "error");
    } finally {
      setBusyUserId(null);
    }
  }

  function startEditQuota(user: AdminUserItem) {
    if (editingQuotaUserId === user.id) {
      setEditingQuotaUserId(null);
      setQuotaDraft(null);
      return;
    }
    setEditingQuotaUserId(user.id);
    setQuotaDraft({ ...user.quota });
  }

  const usersList = data?.users ?? [];
  const actorId = data?.actorId ?? "";

  return (
    <div className="flex flex-col gap-4" data-testid="admin-section-users">
      {/* Search & Filter Bar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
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
              data-testid="admin-users-search"
              className="min-h-11 ps-10"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("roleFilterLabel")}
              value={roleFilter}
              onChange={(e) =>
                setRoleFilter(e.target.value as "all" | "user" | "admin")
              }
              data-testid="admin-users-role-filter"
              className="min-h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--fg-primary)]"
            >
              <option value="all">{t("roles.all")}</option>
              <option value="user">{t("roles.user")}</option>
              <option value="admin">{t("roles.admin")}</option>
            </select>

            <select
              aria-label={t("statusFilterLabel")}
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "active" | "banned")
              }
              data-testid="admin-users-status-filter"
              className="min-h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--fg-primary)]"
            >
              <option value="all">{t("statuses.all")}</option>
              <option value="active">{t("statuses.active")}</option>
              <option value="banned">{t("statuses.banned")}</option>
            </select>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => void loadUsers()}
              data-testid="admin-users-refresh"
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
      </Card>

      {/* Users Cards (Responsive Mobile + Tab A11 + Desktop, zero overflow) */}
      {usersList.length === 0 ? (
        <Card className="py-10 text-center text-sm text-[var(--fg-muted)]">
          {loading ? t("loading") : t("empty")}
        </Card>
      ) : (
        <div className="flex flex-col gap-3" data-testid="admin-users-list">
          {usersList.map((user) => {
            const isSelf = user.id === actorId;
            const isBusy = busyUserId === user.id;
            const isEditingQuota = editingQuotaUserId === user.id && quotaDraft;

            return (
              <Card
                key={user.id}
                data-testid={`admin-user-card-${user.id}`}
                data-user-email={user.email}
                className="flex flex-col gap-4 p-4"
              >
                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-bold text-[var(--fg-primary)]">
                        {user.name}
                      </p>
                      <Badge
                        variant={user.role === "admin" ? "accent" : "neutral"}
                        data-testid={`admin-user-role-${user.id}`}
                      >
                        {user.role === "admin"
                          ? t("roles.admin")
                          : t("roles.user")}
                      </Badge>
                      {user.banned ? (
                        <Badge
                          variant="amber"
                          data-testid={`admin-user-status-${user.id}`}
                        >
                          {t("statuses.banned")}
                        </Badge>
                      ) : (
                        <Badge
                          variant="neutral"
                          data-testid={`admin-user-status-${user.id}`}
                        >
                          {t("statuses.active")}
                        </Badge>
                      )}
                      {user.hasCustomQuota && (
                        <Badge variant="accent">{t("customQuotaBadge")}</Badge>
                      )}
                    </div>

                    <p
                      className="truncate font-mono-code text-xs text-[var(--fg-secondary)]"
                      dir="ltr"
                    >
                      {formatDisplayIdentifier(user.email)}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--fg-muted)]">
                      <span>
                        {t("activeSessions")}:{" "}
                        <strong className="text-[var(--fg-primary)]">
                          {user.activeSessionsCount}
                        </strong>
                      </span>
                      <span>
                        {t("todaySessions")}:{" "}
                        <strong className="text-[var(--fg-primary)]">
                          {user.todayUsage.proxySessionsCount}
                        </strong>
                      </span>
                      <span>
                        {t("quotaSummary", {
                          proxyMb: user.quota.dailyProxyMb,
                          transferMb: user.quota.maxTransferMb,
                          qureo: user.quota.dailyQureoRequests,
                        })}
                      </span>
                    </div>

                    {user.banned && user.banReason && (
                      <p className="text-xs text-[var(--amber-fg)]">
                        {t("banReasonLabel")}: {user.banReason}
                      </p>
                    )}
                  </div>

                  {/* Touch-Friendly Action Controls (>= 44px height) */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isBusy || isSelf}
                      onClick={() =>
                        void runUserAction(
                          user.id,
                          {
                            action: "set_role",
                            role: user.role === "admin" ? "user" : "admin",
                          },
                          t("roleUpdated"),
                        )
                      }
                      data-testid={`admin-toggle-role-${user.id}`}
                      className="min-h-11"
                    >
                      <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {user.role === "admin"
                          ? t("makeUser")
                          : t("makeAdmin")}
                      </span>
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() =>
                        void runUserAction(
                          user.id,
                          { action: "revoke_sessions" },
                          t("sessionsRevoked"),
                        )
                      }
                      data-testid={`admin-revoke-sessions-${user.id}`}
                      className="min-h-11"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("revokeSessions")}</span>
                    </Button>

                    <Button
                      size="sm"
                      variant={isEditingQuota ? "primary" : "secondary"}
                      disabled={isBusy}
                      onClick={() => startEditQuota(user)}
                      data-testid={`admin-edit-quota-${user.id}`}
                      className="min-h-11"
                    >
                      <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("editQuota")}</span>
                    </Button>

                    {user.banned ? (
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={isBusy}
                        onClick={() =>
                          void runUserAction(
                            user.id,
                            { action: "unban" },
                            t("userUnbanned"),
                          )
                        }
                        data-testid={`admin-unban-${user.id}`}
                        className="min-h-11"
                      >
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("unban")}</span>
                      </Button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Input
                          value={banReasonDraft[user.id] ?? ""}
                          onChange={(e) =>
                            setBanReasonDraft((prev) => ({
                              ...prev,
                              [user.id]: e.target.value,
                            }))
                          }
                          placeholder={t("banReasonPlaceholder")}
                          aria-label={t("banReasonLabel")}
                          disabled={isBusy || isSelf}
                          data-testid={`admin-ban-reason-${user.id}`}
                          className="min-h-11 w-40 text-xs"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy || isSelf}
                          onClick={() =>
                            void runUserAction(
                              user.id,
                              {
                                action: "ban",
                                reason: banReasonDraft[user.id]?.trim() || undefined,
                              },
                              t("userBanned"),
                            )
                          }
                          data-testid={`admin-ban-${user.id}`}
                          className="min-h-11 border-red-500/40 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("ban")}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Inline Per-User Quota Override Panel */}
                {isEditingQuota && (
                  <div
                    data-testid={`admin-quota-panel-${user.id}`}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 space-y-3"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                      {(
                        [
                          "dailyProxyMb",
                          "maxTransferMb",
                          "dailyQureoRequests",
                          "maxConcurrentWs",
                          "maxConcurrentStreams",
                        ] as const
                      ).map((field) => (
                        <label key={field} className="block space-y-1">
                          <span className="block text-[11px] font-medium text-[var(--fg-secondary)]">
                            {t(`quotaFields.${field}`)}
                          </span>
                          <Input
                            type="number"
                            inputMode="numeric"
                            value={quotaDraft[field]}
                            onChange={(e) =>
                              setQuotaDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      [field]: Math.max(
                                        0,
                                        Number(e.target.value) || 0,
                                      ),
                                    }
                                  : null,
                              )
                            }
                            data-testid={`admin-user-quota-${field}-${user.id}`}
                            className="min-h-11 font-mono-code text-xs"
                          />
                        </label>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {user.hasCustomQuota && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() =>
                            void runUserAction(
                              user.id,
                              { action: "reset_quota" },
                              t("quotaReset"),
                            )
                          }
                          data-testid={`admin-reset-quota-${user.id}`}
                          className="min-h-11"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("resetQuota")}</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={isBusy}
                        onClick={() =>
                          void runUserAction(
                            user.id,
                            { action: "update_quota", quota: quotaDraft },
                            t("quotaSaved"),
                          )
                        }
                        data-testid={`admin-save-quota-${user.id}`}
                        className="min-h-11"
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        <span>{t("saveQuota")}</span>
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
