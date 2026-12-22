/**
 * Curated open-source privacy tracker & analytics domain list blocked when
 * "Block Trackers" is enabled inside the Scramjet fetch request hook.
 */
export const TRACKER_DOMAINS: readonly string[] = [
  "google-analytics.com",
  "googletagmanager.com",
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "adservice.google.com",
  "connect.facebook.net",
  "pixel.facebook.com",
  "analytics.tiktok.com",
  "mon.tiktokv.com",
  "log-va.tiktokv.com",
  "hotjar.com",
  "static.hotjar.com",
  "mixpanel.com",
  "api-js.mixpanel.com",
  "segment.io",
  "cdn.segment.com",
  "clarity.ms",
  "bat.bing.com",
  "scorecardresearch.com",
  "quantserve.com",
  "taboola.com",
  "outbrain.com",
  "ads-twitter.com",
  "static.ads-twitter.com",
  "criteo.com",
  "adnxs.com",
  "pubmatic.com",
  "rubiconproject.com",
  "openx.net",
];

/**
 * Matches exact tracker domain or any subdomain (e.g. www.google-analytics.com).
 */
export function isTrackerHostname(
  rawHostname: string,
  extraBlockedDomains: readonly string[] = [],
): boolean {
  const normalized = rawHostname.trim().toLowerCase().replace(/\.$/, "");
  if (!normalized) return false;

  const checkList =
    extraBlockedDomains.length > 0
      ? [...TRACKER_DOMAINS, ...extraBlockedDomains]
      : TRACKER_DOMAINS;

  for (const domain of checkList) {
    const clean = domain.trim().toLowerCase().replace(/\.$/, "");
    if (!clean) continue;
    if (normalized === clean || normalized.endsWith(`.${clean}`)) {
      return true;
    }
  }

  return false;
}
