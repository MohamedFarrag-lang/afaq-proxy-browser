import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { isSupportedLocale } from "@afaq/shared";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SettingsWorkspace } from "@/modules/settings/SettingsWorkspace";

interface SettingsPageProps {
  readonly params: Promise<{ locale: string }>;
}

export default async function SettingsPage({ params }: SettingsPageProps) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  setRequestLocale(locale);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <SettingsWorkspace />
    </div>
  );
}
