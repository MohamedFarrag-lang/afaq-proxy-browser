import { expect, test } from "@playwright/test";

test.describe("Phase 0 Foundation Verification Gate", () => {
  test("redirects root to default Arabic RTL locale and sets security headers", async ({
    page,
  }) => {
    const response = await page.goto("/");
    expect(response).not.toBeNull();
    expect(page.url()).toMatch(/\/ar$/);

    const headers = response!.headers();
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["content-security-policy"]).toContain("'wasm-unsafe-eval'");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'self'");
    expect(headers["strict-transport-security"]).toContain("max-age=31536000");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["cross-origin-embedder-policy"]).toBe("credentialless");

    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("h1")).toContainText("منصة تصفح بروكسي");
  });

  test("switches cleanly between Arabic (RTL) and English (LTR)", async ({
    page,
  }) => {
    await page.goto("/ar");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await page.getByTestId("locale-switcher").click();
    await page.waitForURL(/\/en$/);

    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("h1")).toContainText("web proxy browser");

    await page.getByTestId("locale-switcher").click();
    await page.waitForURL(/\/ar$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  });

  test("switches themes (Dark <-> Light) and persists across reloads", async ({
    page,
  }) => {
    await page.goto("/ar");
    await expect(page.locator("html")).toHaveClass(/dark/);
    const darkBg = await page.evaluate(
      () => window.getComputedStyle(document.body).backgroundColor,
    );

    await page.getByTestId("theme-light").click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const lightBg = await page.evaluate(
      () => window.getComputedStyle(document.body).backgroundColor,
    );
    expect(lightBg).not.toBe(darkBg);

    await page.reload();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    await page.getByTestId("theme-dark").click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });

  test("maintains responsive layout with zero horizontal or card text overflow", async ({
    page,
  }) => {
    for (const localePath of ["/ar", "/en"]) {
      await page.goto(localePath);

      const overflowReport = await page.evaluate(() => {
        const docOverflow =
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth + 1;

        const cards = Array.from(
          document.querySelectorAll<HTMLElement>(
            "[data-testid^='module-card-'], [data-testid^='standard-card-']",
          ),
        );
        const overflowingCards = cards
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.dataset.testid ?? "unknown");

        return {
          docOverflow,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          overflowingCards,
        };
      });

      expect(overflowReport.docOverflow).toBe(false);
      expect(overflowReport.overflowingCards).toEqual([]);
    }
  });

  test("filters modules interactively with working category and search controls", async ({
    page,
  }) => {
    await page.goto("/en");
    await expect(page.locator("[data-testid^='module-card-']")).toHaveCount(6);

    await page.getByTestId("filter-security").click();
    await expect(page.locator("[data-testid^='module-card-']")).toHaveCount(1);
    await expect(page.getByTestId("module-card-adminDashboard")).toBeVisible();

    await page.getByTestId("filter-all").click();
    await page.getByTestId("module-search-input").fill("QUREO");
    await expect(page.locator("[data-testid^='module-card-']")).toHaveCount(1);
    await expect(page.getByTestId("module-card-qureoAssistant")).toBeVisible();
  });

  test("renders responsive bilingual /auth sign-in and sign-up pages with zero overflow", async ({
    page,
  }) => {
    await page.goto("/ar");
    await page.getByTestId("auth-nav-link").click();
    await page.waitForURL(/\/ar\/auth$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("tab-sign-up")).toBeVisible();

    await page.getByTestId("tab-sign-up").click();
    await expect(page.locator("#auth-name")).toBeVisible();

    await page.getByTestId("locale-switcher").click();
    await page.waitForURL(/\/en\/auth$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.getByTestId("auth-submit-btn")).toBeVisible();

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBe(false);
  });

  test("exposes validated /api/health endpoint", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({
      status: "ok",
      service: "afaq-web",
      phase: "0",
    });
  });
});
