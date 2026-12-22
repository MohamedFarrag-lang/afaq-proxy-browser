import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { isSupportedLocale } from "@afaq/shared";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { ProxyBrowserWorkspace } from "@/modules/browser/components/ProxyBrowserWorkspace";

interface BrowserPageProps {
  readonly params: Promise<{ locale: string }>;
}

export default async function BrowserPage({ params }: BrowserPageProps) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  setRequestLocale(locale);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <ProxyBrowserWorkspace />
    </div>
  );
}
