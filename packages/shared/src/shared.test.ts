import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  DEFAULT_THEME_PREFERENCE,
  HealthStatusSchema,
  PLATFORM_MODULES,
  getAlternateLocale,
  getLocaleDirection,
  isSupportedLocale,
  isThemePreference,
  resolveTheme,
} from "./index.js";

describe("@afaq/shared i18n utilities", () => {
  it("resolves RTL for Arabic and LTR for English", () => {
    expect(DEFAULT_LOCALE).toBe("ar");
    expect(getLocaleDirection("ar")).toBe("rtl");
    expect(getLocaleDirection("en")).toBe("ltr");
    expect(getAlternateLocale("ar")).toBe("en");
    expect(getAlternateLocale("en")).toBe("ar");
  });

  it("validates supported locales strictly", () => {
    expect(isSupportedLocale("ar")).toBe(true);
    expect(isSupportedLocale("en")).toBe(true);
    expect(isSupportedLocale("fr")).toBe(false);
    expect(isSupportedLocale("")).toBe(false);
  });
});

describe("@afaq/shared theme utilities", () => {
  it("resolves explicit and system theme preferences", () => {
    expect(DEFAULT_THEME_PREFERENCE).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(isThemePreference("dark")).toBe(true);
    expect(isThemePreference("neon")).toBe(false);
  });
});

describe("@afaq/shared schemas and module registry", () => {
  it("validates health payloads cleanly", () => {
    const valid = HealthStatusSchema.safeParse({
      status: "ok",
      service: "afaq-gateway",
      version: "0.1.0",
      phase: "0",
      uptimeSeconds: 12.4,
      timestamp: new Date().toISOString(),
    });
    expect(valid.success).toBe(true);

    const invalid = HealthStatusSchema.safeParse({
      status: "error",
      service: "",
    });
    expect(invalid.success).toBe(false);
  });

  it("defines all six core platform modules", () => {
    expect(PLATFORM_MODULES).toHaveLength(6);
  });
});
