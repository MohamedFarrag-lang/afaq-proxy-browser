export const SEARCH_ENGINE_IDS = [
  "duckduckgo",
  "google",
  "bing",
  "brave",
  "startpage",
] as const;

export type SearchEngineId = (typeof SEARCH_ENGINE_IDS)[number];

export interface SearchEngineDefinition {
  readonly id: SearchEngineId;
  readonly label: string;
  readonly template: string;
}

export const SEARCH_ENGINES: Record<SearchEngineId, SearchEngineDefinition> = {
  duckduckgo: {
    id: "duckduckgo",
    label: "DuckDuckGo",
    template: "https://duckduckgo.com/?q={query}",
  },
  google: {
    id: "google",
    label: "Google",
    template: "https://www.google.com/search?q={query}",
  },
  bing: {
    id: "bing",
    label: "Bing",
    template: "https://www.bing.com/search?q={query}",
  },
  brave: {
    id: "brave",
    label: "Brave Search",
    template: "https://search.brave.com/search?q={query}",
  },
  startpage: {
    id: "startpage",
    label: "Startpage",
    template: "https://www.startpage.com/do/search?q={query}",
  },
};

export const DEFAULT_SEARCH_ENGINE: SearchEngineId = "duckduckgo";

export const BLOCKED_URL_SCHEMES = [
  "javascript",
  "file",
  "data",
  "vbscript",
  "blob",
  "about",
  "chrome",
  "edge",
  "view-source",
  "filesystem",
] as const;

export type OmniboxResolution =
  | { readonly kind: "empty" }
  | {
      readonly kind: "blocked";
      readonly reason: "disallowed_scheme" | "invalid_url";
      readonly scheme?: string;
    }
  | { readonly kind: "url"; readonly url: string }
  | {
      readonly kind: "search";
      readonly query: string;
      readonly engine: SearchEngineId;
      readonly url: string;
    };

export function isSearchEngineId(value: string): value is SearchEngineId {
  return (SEARCH_ENGINE_IDS as readonly string[]).includes(value);
}

/**
 * Checks whether a URL uses an allowed web protocol (http/https) and rejects
 * dangerous schemes such as javascript:, file:, data:, vbscript:, blob:.
 */
export function isSafeWebUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

function detectExplicitScheme(input: string): string | null {
  // Strip control characters that attackers prepend to obfuscate javascript:
  const cleaned = input.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(cleaned);
  return match ? match[1]!.toLowerCase() : null;
}

function looksLikeBareDomainOrHost(input: string): boolean {
  if (/\s/.test(input)) return false;

  // Reject single-word terms without a dot (e.g. "cats", "hello")
  const authority = input.split(/[/?#]/, 1)[0] ?? "";
  if (!authority.includes(".")) return false;

  // Handle host:port cleanly
  const [hostPart, portPart] = authority.split(":");
  if (!hostPart) return false;
  if (portPart !== undefined && !/^[0-9]{1,5}$/.test(portPart)) {
    return false;
  }

  const labels = hostPart.toLowerCase().split(".");
  if (labels.length < 2) return false;

  const tld = labels[labels.length - 1]!;
  if (!/^[a-z]{2,63}$/.test(tld)) return false;

  return labels.every(
    (label) =>
      label.length > 0 &&
      label.length <= 63 &&
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
  );
}

/**
 * Smart Omnibox parser:
 * 1. Blocks dangerous schemes (javascript:, file:, data:, vbscript:, blob:, etc.).
 * 2. Preserves explicit http:// and https:// URLs.
 * 3. Upgrades bare domains (e.g. example.com/docs) to https://.
 * 4. Routes all other text queries to the selected search engine.
 */
export function resolveOmniboxInput(
  rawInput: string,
  searchEngineId: SearchEngineId = DEFAULT_SEARCH_ENGINE,
): OmniboxResolution {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return { kind: "empty" };
  }

  const scheme = detectExplicitScheme(trimmed);
  if (scheme !== null) {
    if ((BLOCKED_URL_SCHEMES as readonly string[]).includes(scheme)) {
      return { kind: "blocked", reason: "disallowed_scheme", scheme };
    }

    if (scheme === "http" || scheme === "https") {
      try {
        const parsed = new URL(trimmed);
        if (!parsed.hostname) {
          return { kind: "blocked", reason: "invalid_url", scheme };
        }
        return { kind: "url", url: parsed.toString() };
      } catch {
        return { kind: "blocked", reason: "invalid_url", scheme };
      }
    }

    // If it looks like host:port (e.g. "example.com:8443/path"), treat as bare domain,
    // otherwise block unknown custom schemes like ftp:, mailto:, tel:, custom:.
    if (!looksLikeBareDomainOrHost(trimmed)) {
      return { kind: "blocked", reason: "disallowed_scheme", scheme };
    }
  }

  if (looksLikeBareDomainOrHost(trimmed)) {
    try {
      const upgraded = new URL(`https://${trimmed}`);
      return { kind: "url", url: upgraded.toString() };
    } catch {
      return { kind: "blocked", reason: "invalid_url" };
    }
  }

  const engineDef = SEARCH_ENGINES[searchEngineId] ?? SEARCH_ENGINES.duckduckgo;
  const searchUrl = engineDef.template.replace(
    "{query}",
    encodeURIComponent(trimmed),
  );

  return {
    kind: "search",
    query: trimmed,
    engine: engineDef.id,
    url: searchUrl,
  };
}
