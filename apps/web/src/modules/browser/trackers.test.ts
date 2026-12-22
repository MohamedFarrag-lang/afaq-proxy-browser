import { describe, expect, it } from "vitest";
import { isTrackerHostname } from "./trackers";

describe("Privacy Tracker Blocker", () => {
  it("blocks known analytics and ad-tracker domains and subdomains", () => {
    expect(isTrackerHostname("google-analytics.com")).toBe(true);
    expect(isTrackerHostname("www.google-analytics.com")).toBe(true);
    expect(isTrackerHostname("stats.g.doubleclick.net")).toBe(true);
    expect(isTrackerHostname("analytics.tiktok.com")).toBe(true);
    expect(isTrackerHostname("clarity.ms.")).toBe(true);
  });

  it("allows legitimate target web domains without false positives", () => {
    expect(isTrackerHostname("www.youtube.com")).toBe(false);
    expect(isTrackerHostname("www.tiktok.com")).toBe(false);
    expect(isTrackerHostname("developer.mozilla.org")).toBe(false);
    expect(isTrackerHostname("notgoogle-analytics.com")).toBe(false);
  });
});
