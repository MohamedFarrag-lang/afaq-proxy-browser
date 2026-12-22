const BIDI_AND_CONTROL_RE =
  /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

const DOWNLOADABLE_MIME_PREFIXES = [
  "application/octet-stream",
  "application/zip",
  "application/x-zip-compressed",
  "application/gzip",
  "application/x-tar",
  "application/x-7z-compressed",
  "application/vnd.rar",
  "application/x-msdownload",
  "application/vnd.openxmlformats-officedocument",
  "application/msword",
] as const;

export function parseContentDispositionFilename(
  headerValue: string | null | undefined,
): string | null {
  if (!headerValue) return null;

  // Prefer RFC 5987 extended filename*=UTF-8''...
  const extMatch = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i.exec(
    headerValue,
  );
  if (extMatch?.[1]) {
    try {
      return decodeURIComponent(extMatch[1].trim().replace(/^"|"$/g, ""));
    } catch {
      // Fall through to standard filename parameter.
    }
  }

  const quotedMatch = /filename\s*=\s*"([^"]+)"/i.exec(headerValue);
  if (quotedMatch?.[1]) {
    return quotedMatch[1];
  }

  const bareMatch = /filename\s*=\s*([^;\s]+)/i.exec(headerValue);
  if (bareMatch?.[1]) {
    return bareMatch[1];
  }

  return null;
}

/**
 * Strips path traversal segments, directory separators, control bytes, and
 * Unicode bidirectional override characters (RLO extension spoofing).
 */
export function sanitizeDownloadFilename(
  rawName: string | null | undefined,
  fallbackUrl?: string,
): string {
  let candidate = (rawName ?? "").trim();

  if (!candidate && fallbackUrl) {
    try {
      const parsed = new URL(fallbackUrl);
      const lastSegment = parsed.pathname.split("/").filter(Boolean).pop();
      if (lastSegment) {
        candidate = decodeURIComponent(lastSegment);
      }
    } catch {
      // Use default fallback below.
    }
  }

  // Strip directory path components and control/bidi spoofing characters
  const stripped = candidate
    .replace(BIDI_AND_CONTROL_RE, "")
    .replace(/[\\/]+/g, "_")
    .replace(/\.\.+/g, ".")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 140);

  return stripped.length > 0 ? stripped : "download.bin";
}

export function isDownloadableResponse(
  contentDisposition: string | null | undefined,
  contentType: string | null | undefined,
): boolean {
  if (contentDisposition && /^\s*attachment\b/i.test(contentDisposition)) {
    return true;
  }

  const normalizedMime = (contentType ?? "").split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (!normalizedMime) return false;

  return DOWNLOADABLE_MIME_PREFIXES.some((prefix) =>
    normalizedMime.startsWith(prefix),
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
