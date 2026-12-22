import { defineRouting } from "next-intl/routing";
import { DEFAULT_LOCALE, LOCALES } from "@afaq/shared";

export const routing = defineRouting({
  locales: [...LOCALES],
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "always",
  localeDetection: false,
});
