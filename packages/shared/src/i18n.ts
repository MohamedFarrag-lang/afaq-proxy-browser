export const LOCALES = ["ar", "en"] as const;

export type AppLocale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = "ar";

export type TextDirection = "rtl" | "ltr";

export function isSupportedLocale(value: string): value is AppLocale {
  return (LOCALES as readonly string[]).includes(value);
}

export function getLocaleDirection(locale: AppLocale): TextDirection {
  return locale === "ar" ? "rtl" : "ltr";
}

export function getAlternateLocale(locale: AppLocale): AppLocale {
  return locale === "ar" ? "en" : "ar";
}
