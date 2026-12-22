import { Link } from "@/i18n/navigation";

export default function LocaleNotFound() {
  return (
    <main className="mx-auto flex min-h-[60dvh] w-full max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="font-mono-code text-sm font-semibold text-[var(--accent-primary)]">
        404
      </p>
      <h1 className="text-2xl font-bold text-[var(--fg-primary)]">
        Page Not Found / الصفحة غير موجودة
      </h1>
      <Link
        href="/"
        className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
      >
        Home / الرئيسية
      </Link>
    </main>
  );
}
