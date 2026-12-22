import { describe, expect, it } from "vitest";
import {
  formatBytes,
  isDownloadableResponse,
  parseContentDispositionFilename,
  sanitizeDownloadFilename,
} from "./downloads";

describe("Proxy Download Sanitization & Detection", () => {
  it("parses standard and RFC 5987 Content-Disposition filenames", () => {
    expect(
      parseContentDispositionFilename('attachment; filename="sample-notes.txt"'),
    ).toBe("sample-notes.txt");
    expect(
      parseContentDispositionFilename(
        "attachment; filename*=UTF-8''%D9%85%D9%84%D9%81-%D8%AF%D8%B1%D8%B3.pdf",
      ),
    ).toBe("ملف-درس.pdf");
    expect(parseContentDispositionFilename("inline")).toBeNull();
  });

  it("strips path traversal and RLO Unicode spoofing characters from filenames", () => {
    const sanitized = sanitizeDownloadFilename("../../etc/passwd");
    expect(sanitized).not.toContain("..");
    expect(sanitized).not.toContain("/");
    expect(sanitized).not.toMatch(/^\./);
    expect(sanitizeDownloadFilename("invoice\u202efdp.exe")).toBe(
      "invoicefdp.exe",
    );
    expect(sanitizeDownloadFilename("", "https://example.com/files/report.csv")).toBe(
      "report.csv",
    );
    expect(sanitizeDownloadFilename("   ")).toBe("download.bin");
  });

  it("detects attachment and binary archive responses accurately", () => {
    expect(
      isDownloadableResponse('attachment; filename="a.txt"', "text/plain"),
    ).toBe(true);
    expect(isDownloadableResponse(null, "application/zip")).toBe(true);
    expect(isDownloadableResponse(null, "application/octet-stream")).toBe(true);
    expect(isDownloadableResponse(null, "text/html; charset=utf-8")).toBe(false);
    expect(formatBytes(1536)).toBe("1.5 KB");
  });
});
