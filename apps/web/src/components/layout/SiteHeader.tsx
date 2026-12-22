"use client";

import {
  Globe,
  Languages,
  LogIn,
  Monitor,
  Moon,
  Settings2,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  getAlternateLocale,
  isSupportedLocale,
  type AppLocale,
  type ThemePreference,
} from "@afaq/shared";
import { Link, usePathname } from "@/i18n/navigation";
import { useTheme } from "@/components/theme/ThemeProvider";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";

export function SiteHeader() {
  const tBrand = useTranslations("brand");
  const tHeader = useTranslations("header");
  const rawLocale = useLocale();
  const locale: AppLocale = isSupportedLocale(rawLocale) ? rawLocale : "ar";
  const nextLocale = getAlternateLocale(locale);
  const pathname = usePathname();
  const { preference, setPreference } = useTheme();

  const themeOptions: ReadonlyArray<{
    readonly id: ThemePreference;
    readonly label: string;
    readonly icon: typeof Sun;
  }> = [
    { id: "light", label: tHeader("themeLight"), icon: Sun },
    { id: "dark", label: tHeader("themeDark"), icon: Moon },
    { id: "system", label: tHeader("themeSystem"), icon: Monitor },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-primary)]/30 text-[var(--accent-primary)]"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M3.5 14.5c3-2.5 5.5-3.5 8.5-3.5s5.5 1 8.5 3.5" />
              <circle cx="12" cy="8.5" r="1.5" fill="currentColor" stroke="none" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-base font-bold tracking-tight text-[var(--fg-primary)]">
                {tBrand("name")}
              </span>
              <Badge variant="accent" className="hidden sm:inline-flex">
                {tHeader("phaseBadge")}
              </Badge>
            </div>
            <p className="truncate text-xs text-[var(--fg-muted)]">
              {tBrand("tagline")}
            </p>
          </div>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/browser"
            data-testid="browser-nav-link"
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--fg-primary)]",
              "transition-colors hover:bg-[var(--bg-elevated)]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
            )}
          >
            <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{tHeader("browserLink")}</span>
          </Link>

          <Link
            href="/settings"
            data-testid="settings-nav-link"
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--fg-primary)]",
              "transition-colors hover:bg-[var(--bg-elevated)]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
            )}
          >
            <Settings2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{tHeader("settingsLink")}</span>
          </Link>

          <Link
            href="/admin"
            data-testid="admin-nav-link"
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--fg-primary)]",
              "transition-colors hover:bg-[var(--bg-elevated)]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{tHeader("adminLink")}</span>
          </Link>
          <div
            role="group"
            aria-label={tHeader("themeLabel")}
            className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            {themeOptions.map((option) => {
              const Icon = option.icon;
              const active = preference === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  data-testid={`theme-${option.id}`}
                  aria-pressed={active}
                  onClick={() => setPreference(option.id)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
                    active
                      ? "bg-[var(--accent-primary)] text-[var(--accent-fg)]"
                      : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">{option.label}</span>
                  <span className="sr-only sm:hidden">{option.label}</span>
                </button>
              );
            })}
          </div>

          <Link
            href="/auth"
            data-testid="auth-nav-link"
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-fg)]",
              "transition-colors hover:bg-[var(--accent-hover)]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
            )}
          >
            <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{tHeader("accountLink")}</span>
          </Link>

          <Link
            href={pathname}
            locale={nextLocale}
            data-testid="locale-switcher"
            aria-label={tHeader("switchLanguage")}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--fg-primary)]",
              "transition-colors hover:bg-[var(--bg-elevated)]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
            )}
          >
            <Languages className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{tHeader("languageLabel")}</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
