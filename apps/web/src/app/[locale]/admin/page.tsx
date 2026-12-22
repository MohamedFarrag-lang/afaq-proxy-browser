import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ShieldAlert, ShieldOff } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isSupportedLocale } from "@afaq/shared";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Link } from "@/i18n/navigation";
import { requireAdminSession } from "@/lib/auth";
import { AdminDashboardWorkspace } from "@/modules/admin/AdminDashboardWorkspace";

export const dynamic = "force-dynamic";

interface AdminPageProps {
  readonly params: Promise<{ locale: string }>;
}

export default async function AdminPage({ params }: AdminPageProps) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "admin" });
  const adminCheck = await requireAdminSession(await headers());

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)]">
      <SiteHeader />

      {adminCheck.ok ? (
        <AdminDashboardWorkspace
          adminName={adminCheck.session.user.name}
          adminEmail={adminCheck.session.user.email}
        />
      ) : (
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-12 sm:px-6">
          <Card
            elevated
            data-testid={
              adminCheck.status === 403
                ? "admin-access-denied"
                : adminCheck.status === 401
                  ? "admin-auth-required"
                  : "admin-unconfigured"
            }
            className="flex flex-col items-center gap-4 p-8 text-center"
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-[var(--amber-soft)] text-[var(--amber-fg)]">
              {adminCheck.status === 403 ? (
                <ShieldOff className="h-7 w-7" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-7 w-7" aria-hidden="true" />
              )}
            </div>

            <Badge variant="amber">HTTP {adminCheck.status}</Badge>

            <h1 className="text-xl font-bold text-[var(--fg-primary)] sm:text-2xl">
              {adminCheck.status === 403
                ? t("guard.forbiddenTitle")
                : adminCheck.status === 401
                  ? t("guard.authRequiredTitle")
                  : t("guard.unconfiguredTitle")}
            </h1>

            <p className="max-w-md text-sm leading-6 text-[var(--fg-secondary)]">
              {adminCheck.status === 403
                ? t("guard.forbiddenDescription")
                : adminCheck.status === 401
                  ? t("guard.authRequiredDescription")
                  : t("guard.unconfiguredDescription")}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {adminCheck.status === 401 ? (
                <Link
                  href="/auth"
                  data-testid="admin-guard-signin-link"
                  className="inline-flex min-h-11 items-center rounded-xl bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                >
                  {t("guard.signInCta")}
                </Link>
              ) : (
                <Link
                  href="/browser"
                  data-testid="admin-guard-browser-link"
                  className="inline-flex min-h-11 items-center rounded-xl bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                >
                  {t("guard.backBrowserCta")}
                </Link>
              )}
            </div>
          </Card>
        </main>
      )}
    </div>
  );
}
