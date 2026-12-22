import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { isSupportedLocale } from "@afaq/shared";
import { FoundationShowcase } from "@/components/foundation/FoundationShowcase";
import { SiteHeader } from "@/components/layout/SiteHeader";

interface HomePageProps {
  readonly params: Promise<{ locale: string }>;
}

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const tFooter = await getTranslations({ locale, namespace: "footer" });

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <FoundationShowcase />
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-center text-xs text-[var(--fg-muted)] sm:flex-row sm:px-6 sm:text-start">
          <p className="break-words">{tFooter("copyright")}</p>
          <p className="break-words">{tFooter("privacyNote")}</p>
        </div>
      </footer>
    </div>
  );
}
