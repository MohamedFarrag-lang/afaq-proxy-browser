import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { isSupportedLocale } from "@afaq/shared";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { SiteHeader } from "@/components/layout/SiteHeader";

interface AuthPageProps {
  readonly params: Promise<{ locale: string }>;
}

export default async function AuthPage({ params }: AuthPageProps) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  setRequestLocale(locale);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <AuthPanel />
    </div>
  );
}
