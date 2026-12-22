import { describe, expect, it } from "vitest";
import arMessages from "../messages/ar.json";
import enMessages from "../messages/en.json";
import { cn } from "./cn";

function flattenKeys(
  obj: Record<string, unknown>,
  prefix = "",
): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      keys.push(...flattenKeys(value as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

describe("@afaq/web foundation checks", () => {
  it("keeps Arabic and English translation dictionaries in 100% key parity", () => {
    const arKeys = flattenKeys(arMessages);
    const enKeys = flattenKeys(enMessages);
    expect(arKeys).toEqual(enKeys);
    expect(arKeys.length).toBeGreaterThan(20);
  });

  it("merges conditional CSS class names cleanly", () => {
    expect(cn("a", false, undefined, null, "b")).toBe("a b");
  });
});
