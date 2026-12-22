const NUMERIC_CODE_RE = /^\d{5}$/;
const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCAL_CODE_DOMAIN = "afaq.local";

/**
 * Converts Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits to ASCII 0-9.
 * Helpful for Arabic touch keyboards on tablets such as Samsung Galaxy Tab A11.
 */
export function toAsciiDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/**
 * Accepts either a 5-digit numeric username (mapped internally to <digits>@afaq.local)
 * or a standard email address. Returns null if invalid.
 */
export function normalizeAuthIdentifier(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const asciiDigitsCandidate = toAsciiDigits(trimmed);
  if (NUMERIC_CODE_RE.test(asciiDigitsCandidate)) {
    return `${asciiDigitsCandidate}@${LOCAL_CODE_DOMAIN}`;
  }

  const lower = trimmed.toLowerCase();
  if (BASIC_EMAIL_RE.test(lower)) {
    return lower;
  }

  return null;
}

/**
 * Normalizes passwords composed entirely of Arabic/Persian numerals into ASCII digits
 * while leaving mixed alphanumeric passwords completely untouched.
 */
export function normalizeAuthPassword(raw: string): string {
  const ascii = toAsciiDigits(raw);
  if (/^\d+$/.test(ascii)) {
    return ascii;
  }
  return raw;
}

/**
 * Formats internal 5-digit local emails (e.g. 10001@afaq.local) back as "10001" for UI display.
 */
export function formatDisplayIdentifier(email: string): string {
  const suffix = `@${LOCAL_CODE_DOMAIN}`;
  if (email.endsWith(suffix)) {
    const prefix = email.slice(0, -suffix.length);
    if (NUMERIC_CODE_RE.test(prefix)) {
      return prefix;
    }
  }
  return email;
}
