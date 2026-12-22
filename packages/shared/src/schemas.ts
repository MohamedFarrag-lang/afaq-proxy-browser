import { z } from "zod";
import { LOCALES } from "./i18n.js";
import { THEME_PREFERENCES } from "./theme.js";

export const LocaleSchema = z.enum(LOCALES);

export const ThemePreferenceSchema = z.enum(THEME_PREFERENCES);

export const HealthStatusSchema = z.object({
  status: z.literal("ok"),
  service: z.string().min(1),
  version: z.string().min(1),
  phase: z.string().min(1),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: z.iso.datetime(),
});

export type HealthStatus = z.infer<typeof HealthStatusSchema>;

export const PLATFORM_MODULES = [
  { id: "browser", phase: 3, category: "core" },
  { id: "quickAccess", phase: 4, category: "core" },
  { id: "fileTransfer", phase: 5, category: "connectivity" },
  { id: "qureoAssistant", phase: 6, category: "learning" },
  { id: "settings", phase: 4, category: "core" },
  { id: "adminDashboard", phase: 7, category: "security" },
] as const;

export type PlatformModuleId = (typeof PLATFORM_MODULES)[number]["id"];
export type PlatformModuleCategory = (typeof PLATFORM_MODULES)[number]["category"];
