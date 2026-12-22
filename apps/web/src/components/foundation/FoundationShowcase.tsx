"use client";

import { useMemo, useState } from "react";
import {
  BookOpenCheck,
  Compass,
  FolderSync,
  Globe,
  Layers,
  Lock,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  PLATFORM_MODULES,
  type PlatformModuleCategory,
  type PlatformModuleId,
} from "@afaq/shared";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/cn";

type FilterValue = "all" | PlatformModuleCategory;

const MODULE_ICONS: Record<PlatformModuleId, typeof Globe> = {
  browser: Globe,
  quickAccess: Compass,
  fileTransfer: FolderSync,
  qureoAssistant: BookOpenCheck,
  settings: Settings2,
  adminDashboard: ShieldCheck,
};

const STANDARD_KEYS = ["coep", "zeroPii", "failClosed", "bilingual"] as const;
const ACTIVE_MODULES: ReadonlySet<PlatformModuleId> = new Set([
  "browser",
  "quickAccess",
  "settings",
  "adminDashboard",
]);

export function FoundationShowcase() {
  const tHero = useTranslations("hero");
  const tExplorer = useTranslations("explorer");
  const tModules = useTranslations("modules");
  const tStandards = useTranslations("standards");

  const [selectedCategory, setSelectedCategory] = useState<FilterValue>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const categories: ReadonlyArray<{
    readonly id: FilterValue;
    readonly label: string;
  }> = [
    { id: "all", label: tExplorer("filters.all") },
    { id: "core", label: tExplorer("filters.core") },
    { id: "connectivity", label: tExplorer("filters.connectivity") },
    { id: "learning", label: tExplorer("filters.learning") },
    { id: "security", label: tExplorer("filters.security") },
  ];

  const visibleModules = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    return PLATFORM_MODULES.filter((mod) => {
      if (selectedCategory !== "all" && mod.category !== selectedCategory) {
        return false;
      }
      if (!normalized) {
        return true;
      }
      const title = tModules(`${mod.id}.title`).toLowerCase();
      const description = tModules(`${mod.id}.description`).toLowerCase();
      return title.includes(normalized) || description.includes(normalized);
    });
  }, [searchQuery, selectedCategory, tModules]);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-4 py-8 sm:px-6 sm:py-12">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -end-24 h-64 w-64 rounded-full bg-[var(--accent-primary)]/10 blur-3xl"
        />
        <div className="relative flex max-w-3xl flex-col gap-4">
          <Badge variant="accent" className="w-fit">
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{tHero("eyebrow")}</span>
          </Badge>
          <h1 className="text-2xl font-bold leading-tight tracking-tight text-[var(--fg-primary)] sm:text-4xl">
            {tHero("title")}
          </h1>
          <p className="text-sm leading-7 text-[var(--fg-secondary)] sm:text-base">
            {tHero("subtitle")}
          </p>
        </div>

        <div className="relative mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card elevated className="p-4">
            <p className="text-xs font-medium text-[var(--fg-muted)]">
              {tHero("metrics.architectureLabel")}
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-[var(--fg-primary)]">
              {tHero("metrics.architectureValue")}
            </p>
          </Card>
          <Card elevated className="p-4">
            <p className="text-xs font-medium text-[var(--fg-muted)]">
              {tHero("metrics.fontsLabel")}
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-[var(--fg-primary)]">
              {tHero("metrics.fontsValue")}
            </p>
          </Card>
          <Card elevated className="p-4">
            <p className="text-xs font-medium text-[var(--fg-muted)]">
              {tHero("metrics.licenseLabel")}
            </p>
            <p className="mt-1 truncate font-mono-code text-sm font-semibold text-[var(--accent-primary)]">
              {tHero("metrics.licenseValue")}
            </p>
          </Card>
        </div>
      </section>

      {/* Interactive Module Roadmap Explorer */}
      <section aria-labelledby="modules-heading" className="flex flex-col gap-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 max-w-2xl">
            <h2
              id="modules-heading"
              className="text-xl font-bold tracking-tight text-[var(--fg-primary)] sm:text-2xl"
            >
              {tExplorer("heading")}
            </h2>
            <p className="mt-1 text-sm text-[var(--fg-secondary)]">
              {tExplorer("subheading")}
            </p>
          </div>
          <div className="relative w-full md:w-72">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={tExplorer("searchPlaceholder")}
              aria-label={tExplorer("searchLabel")}
              data-testid="module-search-input"
              className="ps-9"
            />
          </div>
        </div>

        <div
          role="group"
          aria-label={tExplorer("heading")}
          className="flex flex-wrap items-center gap-2"
        >
          {categories.map((category) => {
            const active = selectedCategory === category.id;
            return (
              <Button
                key={category.id}
                size="sm"
                variant={active ? "primary" : "secondary"}
                aria-pressed={active}
                data-testid={`filter-${category.id}`}
                onClick={() => setSelectedCategory(category.id)}
              >
                {category.label}
              </Button>
            );
          })}
        </div>

        {visibleModules.length === 0 ? (
          <Card className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-sm text-[var(--fg-secondary)]">
              {tExplorer("emptyState")}
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSelectedCategory("all");
                setSearchQuery("");
              }}
            >
              {tExplorer("resetFilter")}
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleModules.map((mod) => {
              const Icon = MODULE_ICONS[mod.id];
              return (
                <Card
                  key={mod.id}
                  data-testid={`module-card-${mod.id}`}
                  className={cn(
                    "flex flex-col justify-between gap-4 hover:border-[var(--border-strong)]",
                  )}
                >
                  <div className="min-w-0 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <Badge variant="neutral" className="shrink-0">
                        <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          {tExplorer("phasePrefix")} {mod.phase}
                        </span>
                      </Badge>
                    </div>
                    <h3 className="break-words text-base font-bold text-[var(--fg-primary)]">
                      {tModules(`${mod.id}.title`)}
                    </h3>
                    <p className="break-words text-sm leading-6 text-[var(--fg-secondary)]">
                      {tModules(`${mod.id}.description`)}
                    </p>
                  </div>
                  <div className="border-t border-[var(--border-subtle)] pt-3">
                    {ACTIVE_MODULES.has(mod.id) ? (
                      <Badge variant="accent">{tExplorer("statusActive")}</Badge>
                    ) : (
                      <Badge variant="amber">{tExplorer("statusV2")}</Badge>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Phase 0 Guarantees */}
      <section aria-labelledby="standards-heading" className="flex flex-col gap-4">
        <h2
          id="standards-heading"
          className="text-xl font-bold tracking-tight text-[var(--fg-primary)] sm:text-2xl"
        >
          {tStandards("heading")}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {STANDARD_KEYS.map((key) => (
            <Card key={key} data-testid={`standard-card-${key}`} elevated>
              <div className="flex min-w-0 items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h3 className="break-words text-sm font-bold text-[var(--fg-primary)]">
                    {tStandards(`items.${key}.title`)}
                  </h3>
                  <p className="break-words text-xs leading-6 text-[var(--fg-secondary)]">
                    {tStandards(`items.${key}.description`)}
                  </p>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </section>
    </main>
  );
}
