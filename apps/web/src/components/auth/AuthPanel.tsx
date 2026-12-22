"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Globe,
  LogOut,
  Shield,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { authClient, useSession } from "@/lib/auth-client";
import {
  formatDisplayIdentifier,
  normalizeAuthIdentifier,
  normalizeAuthPassword,
} from "@/lib/auth-identifier";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
    };
  }
}

type AuthMode = "sign-in" | "sign-up";

const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

export function AuthPanel() {
  const t = useTranslations("auth");
  const locale = useLocale();
  const isRtl = locale === "ar";
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const { data: sessionData, isPending } = useSession();

  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!turnstileSiteKey || !turnstileRef.current) {
      return;
    }

    const renderWidget = () => {
      if (!turnstileRef.current || !window.turnstile) return;
      turnstileRef.current.innerHTML = "";
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        callback: (token) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
      });
    };

    if (window.turnstile) {
      renderWidget();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-turnstile="true"]',
    );
    if (existingScript) {
      existingScript.addEventListener("load", renderWidget);
      return () => existingScript.removeEventListener("load", renderWidget);
    }

    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.turnstile = "true";
    script.addEventListener("load", renderWidget);
    document.head.appendChild(script);

    return () => {
      script.removeEventListener("load", renderWidget);
    };
  }, [mode]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const normalizedEmail = normalizeAuthIdentifier(email);
    if (!normalizedEmail) {
      setErrorMessage(t("errors.invalidIdentifier"));
      return;
    }

    const normalizedPassword = normalizeAuthPassword(password);
    if (normalizedPassword.length < 5) {
      setErrorMessage(t("errors.passwordTooShort"));
      return;
    }

    if (turnstileSiteKey && !turnstileToken) {
      setErrorMessage(t("errors.captchaRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const fetchOptions = turnstileToken
        ? { headers: { "x-captcha-response": turnstileToken } }
        : undefined;

      if (mode === "sign-up") {
        const result = await authClient.signUp.email({
          name: name.trim(),
          email: normalizedEmail,
          password: normalizedPassword,
          fetchOptions,
        });
        if (result.error) {
          setErrorMessage(result.error.message ?? t("errors.generic"));
        } else {
          setStatusMessage(t("status.signedUp"));
          setPassword("");
        }
      } else {
        const result = await authClient.signIn.email({
          email: normalizedEmail,
          password: normalizedPassword,
          fetchOptions,
        });
        if (result.error) {
          if (result.error.status === 429) {
            setErrorMessage(t("errors.rateLimited"));
          } else {
            setErrorMessage(result.error.message ?? t("errors.invalidCredentials"));
          }
        } else {
          setStatusMessage(t("status.signedIn"));
          setPassword("");
        }
      }
    } catch {
      setErrorMessage(t("errors.generic"));
    } finally {
      setSubmitting(false);
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current);
        setTurnstileToken("");
      }
    }
  }

  async function handleSignOut() {
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await authClient.signOut();
      setMode("sign-in");
      setPassword("");
      setStatusMessage(t("status.signedOut"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-5 px-4 py-10 sm:px-6">
      <Link
        href="/"
        className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
      >
        <BackIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{t("backHome")}</span>
      </Link>

      <Card className="p-6 sm:p-8">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Badge variant="accent" className="mb-2">
              <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("securityBadge")}</span>
            </Badge>
            <h1 className="text-xl font-bold text-[var(--fg-primary)] sm:text-2xl">
              {sessionData?.user
                ? t("sessionHeading")
                : mode === "sign-in"
                  ? t("signInHeading")
                  : t("signUpHeading")}
            </h1>
            <p className="mt-1 text-sm text-[var(--fg-secondary)]">
              {t("subtitle")}
            </p>
          </div>
        </div>

        {isPending ? (
          <p className="py-6 text-center text-sm text-[var(--fg-muted)]">
            {t("loadingSession")}
          </p>
        ) : sessionData?.user ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg-primary)]">
                <UserCheck
                  className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span className="truncate">{sessionData.user.name}</span>
              </div>
              <p
                className="truncate font-mono-code text-xs text-[var(--fg-secondary)]"
                dir="ltr"
              >
                {formatDisplayIdentifier(sessionData.user.email)}
              </p>
              <Badge variant="neutral">
                {t("roleLabel")}:{" "}
                {(sessionData.user as { role?: string }).role ?? "user"}
              </Badge>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Link
                href="/browser"
                data-testid="auth-open-browser-link"
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
              >
                <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("openBrowser")}</span>
              </Link>
              {(sessionData.user as { role?: string }).role === "admin" && (
                <Link
                  href="/admin"
                  data-testid="auth-open-admin-link"
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--fg-primary)] hover:bg-[var(--bg-surface)]"
                >
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span>{t("openAdmin")}</span>
                </Link>
              )}
            </div>

            <Button
              variant="outline"
              className="min-h-11 w-full"
              disabled={submitting}
              onClick={() => void handleSignOut()}
              data-testid="auth-signout-btn"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("signOut")}</span>
            </Button>
          </div>
        ) : (
          <>
            <div
              role="tablist"
              aria-label={t("modeLabel")}
              className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "sign-in"}
                data-testid="tab-sign-in"
                onClick={() => {
                  setMode("sign-in");
                  setErrorMessage(null);
                  setStatusMessage(null);
                }}
                className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  mode === "sign-in"
                    ? "bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm"
                    : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                }`}
              >
                {t("tabs.signIn")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "sign-up"}
                data-testid="tab-sign-up"
                onClick={() => {
                  setMode("sign-up");
                  setErrorMessage(null);
                  setStatusMessage(null);
                }}
                className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  mode === "sign-up"
                    ? "bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm"
                    : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                }`}
              >
                {t("tabs.signUp")}
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {mode === "sign-up" && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-medium text-[var(--fg-secondary)]"
                  >
                    {t("fields.name")}
                  </label>
                  <Input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("placeholders.name")}
                    className="min-h-11"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-[var(--fg-secondary)]"
                >
                  {t("fields.email")}
                </label>
                <Input
                  id="auth-email"
                  type="text"
                  required
                  dir="ltr"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("placeholders.email")}
                  className="min-h-11 font-mono-code"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[var(--fg-secondary)]"
                >
                  {t("fields.password")}
                </label>
                <Input
                  id="auth-password"
                  type="password"
                  required
                  dir="ltr"
                  minLength={5}
                  maxLength={128}
                  autoComplete={
                    mode === "sign-in" ? "current-password" : "new-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("placeholders.password")}
                  className="min-h-11 font-mono-code"
                />
                <p className="text-xs text-[var(--fg-muted)]">
                  {t("passwordHint")}
                </p>
              </div>

              {turnstileSiteKey && (
                <div ref={turnstileRef} className="pt-1" />
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-500 dark:text-red-400"
                >
                  {errorMessage}
                </div>
              )}

              {statusMessage && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-xl border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--accent-primary)]"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{statusMessage}</span>
                </div>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={submitting}
                data-testid="auth-submit-btn"
              >
                {submitting
                  ? t("submitting")
                  : mode === "sign-in"
                    ? t("submitSignIn")
                    : t("submitSignUp")}
              </Button>
            </form>
          </>
        )}
      </Card>
    </main>
  );
}
