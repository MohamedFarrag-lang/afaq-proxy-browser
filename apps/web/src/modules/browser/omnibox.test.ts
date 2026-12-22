import { describe, expect, it } from "vitest";
import { isSafeWebUrl, resolveOmniboxInput } from "./omnibox";

describe("Smart Omnibox URL & Search Resolver", () => {
  it("resolves explicit http/https URLs cleanly", () => {
    expect(resolveOmniboxInput("https://example.com/docs?q=1")).toEqual({
      kind: "url",
      url: "https://example.com/docs?q=1",
    });
    expect(resolveOmniboxInput("http://test.isolated.local:8080/page1")).toEqual({
      kind: "url",
      url: "http://test.isolated.local:8080/page1",
    });
  });

  it("auto-upgrades bare domain names to https://", () => {
    expect(resolveOmniboxInput("wikipedia.org")).toEqual({
      kind: "url",
      url: "https://wikipedia.org/",
    });
    expect(resolveOmniboxInput("developer.mozilla.org/en-US/docs")).toEqual({
      kind: "url",
      url: "https://developer.mozilla.org/en-US/docs",
    });
  });

  it("routes plain text queries to the active search engine", () => {
    expect(resolveOmniboxInput("how service workers work", "duckduckgo")).toEqual({
      kind: "search",
      query: "how service workers work",
      engine: "duckduckgo",
      url: "https://duckduckgo.com/?q=how%20service%20workers%20work",
    });

    expect(resolveOmniboxInput("تعلم جافاسكربت", "google")).toEqual({
      kind: "search",
      query: "تعلم جافاسكربت",
      engine: "google",
      url: "https://www.google.com/search?q=%D8%AA%D8%B9%D9%84%D9%85%20%D8%AC%D8%A7%D9%81%D8%A7%D8%B3%D9%83%D8%B1%D8%A8%D8%AA",
    });

    expect(resolveOmniboxInput("scramjet", "bing")).toEqual({
      kind: "search",
      query: "scramjet",
      engine: "bing",
      url: "https://www.bing.com/search?q=scramjet",
    });
  });

  it("strictly rejects javascript:, file:, data:, vbscript:, blob:, and obfuscated schemes", () => {
    const dangerousInputs = [
      "javascript:alert(1)",
      "  JaVaScRiPt:alert(document.cookie)",
      "\u0000javascript:void(0)",
      "file:///etc/passwd",
      "FILE://C:/Windows/win.ini",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "blob:https://example.com/1234",
      "about:blank",
      "chrome://settings",
      "ftp://files.example.com/secret.zip",
    ];

    for (const input of dangerousInputs) {
      const resolved = resolveOmniboxInput(input);
      expect(resolved.kind, `Expected ${input} to be blocked`).toBe("blocked");
      expect(isSafeWebUrl(input)).toBe(false);
    }
  });

  it("handles empty or whitespace-only inputs", () => {
    expect(resolveOmniboxInput("   ")).toEqual({ kind: "empty" });
  });
});
