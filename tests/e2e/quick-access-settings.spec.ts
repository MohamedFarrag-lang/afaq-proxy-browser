import { expect, test } from "@playwright/test";

test.describe("Phase 4 Verification Gate: Quick Access, Real Settings Behavior & Galaxy Tab A11 Responsiveness", () => {
  test("changing default search engine in Settings changes the real New Tab search URL", async ({
    page,
  }) => {
    await page.goto("/ar/settings");
    await page.getByTestId("settings-engine-google").click();
    await expect(page.getByTestId("settings-saved-badge")).toBeVisible();

    await page.goto("/ar/browser");
    await expect(page.getByTestId("newtab-active-engine")).toHaveText("Google");
    await expect(page.getByTestId("search-engine-select")).toHaveValue("google");

    await page.getByTestId("newtab-search-input").fill("scramjet proxy");
    await page.getByTestId("newtab-search-submit").click();
    await expect(page.getByTestId("omnibox-input")).toHaveValue(
      "https://www.google.com/search?q=scramjet%20proxy",
    );

    // Switch to Bing in Settings and verify immediate effect on next New Tab search
    await page.goto("/ar/settings");
    await page.getByTestId("settings-engine-bing").click();

    await page.goto("/ar/browser");
    await page.getByTestId("new-tab-btn").click();
    await expect(page.getByTestId("newtab-active-engine")).toHaveText("Bing");
    await page.getByTestId("newtab-search-input").fill("galaxy tab a11");
    await page.getByTestId("newtab-search-submit").click();
    await expect(page.getByTestId("omnibox-input")).toHaveValue(
      "https://www.bing.com/search?q=galaxy%20tab%20a11",
    );
  });

  test("disabling Restore Tabs in Settings opens a clean single New Tab after reload", async ({
    page,
  }) => {
    // 1. Open 2 tabs with URLs while restoreSession is enabled by default
    await page.goto("/ar/browser");
    await page.getByTestId("omnibox-input").fill("https://example.com/one");
    await page.getByTestId("omnibox-go-btn").click();
    await page.getByTestId("new-tab-btn").click();
    await page.getByTestId("omnibox-input").fill("https://example.com/two");
    await page.getByTestId("omnibox-go-btn").click();
    await page.waitForTimeout(350);

    // Reload verifies restoration works when enabled
    await page.reload();
    await expect(page.locator("[data-testid^='browser-tab-']")).toHaveCount(2);

    // 2. Disable Restore Tabs in Settings
    await page.goto("/ar/settings");
    const toggle = page.getByTestId("settings-restore-tabs-toggle");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    // 3. Reopen /ar/browser and reload -> must start clean with 1 empty New Tab
    await page.goto("/ar/browser");
    await expect(page.locator("[data-testid^='browser-tab-']")).toHaveCount(1);
    await expect(page.getByTestId("omnibox-input")).toHaveValue("");

    await page.getByTestId("new-tab-btn").click();
    await expect(page.locator("[data-testid^='browser-tab-']")).toHaveCount(2);
    await page.waitForTimeout(300);

    await page.reload();
    await expect(page.locator("[data-testid^='browser-tab-']")).toHaveCount(1);
  });

  test("Quick Access supports custom shortcut Add, Edit, Reorder, Delete and persists across reload", async ({
    page,
  }) => {
    await page.goto("/ar/browser");

    // Verify defaults (YouTube, TikTok, educational sites) are rendered
    await expect(page.getByTestId("quick-shortcut-card-default-youtube")).toBeVisible();
    await expect(page.getByTestId("quick-shortcut-card-default-tiktok")).toBeVisible();
    await expect(page.getByTestId("quick-shortcut-card-default-qureo")).toBeVisible();

    // 1. Add custom shortcut
    await page.getByTestId("quick-access-add-btn").click();
    await page.getByTestId("shortcut-title-input").fill("منصة الفيزياء");
    await page.getByTestId("shortcut-subtitle-input").fill("ملخصات وتدريبات سريعة جداً للطلاب");
    await page.getByTestId("shortcut-url-input").fill("https://physics.example.edu/lessons");
    await page.getByTestId("shortcut-save-btn").click();

    const customCard = page.locator("[data-testid^='quick-shortcut-card-shortcut-']").first();
    await expect(customCard).toBeVisible();
    await expect(customCard).toContainText("منصة الفيزياء");

    const customTestId = (await customCard.getAttribute("data-testid")) ?? "";
    const customId = customTestId.replace("quick-shortcut-card-", "");

    // 2. Reload -> custom shortcut MUST persist from IndexedDB
    await page.reload();
    await expect(page.getByTestId(`quick-shortcut-card-${customId}`)).toContainText(
      "منصة الفيزياء",
    );

    // 3. Enter Manage mode -> Edit + Reorder (move earlier via touch button)
    await page.getByTestId("quick-access-manage-btn").click();
    await page.getByTestId(`shortcut-edit-${customId}`).click();
    await page.getByTestId("shortcut-title-input").fill("فيزياء متقدمة");
    await page.getByTestId("shortcut-save-btn").click();
    await expect(page.getByTestId(`quick-shortcut-card-${customId}`)).toContainText(
      "فيزياء متقدمة",
    );

    // Move custom card earlier by 1 position
    const orderBefore = await page
      .locator("[data-testid^='quick-shortcut-card-']")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    const expectedIndex =
      orderBefore.indexOf(`quick-shortcut-card-${customId}`) - 1;
    await page.getByTestId(`shortcut-move-prev-${customId}`).click();
    await expect
      .poll(async () => {
        const ids = await page
          .locator("[data-testid^='quick-shortcut-card-']")
          .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
        return ids.indexOf(`quick-shortcut-card-${customId}`);
      })
      .toBe(expectedIndex);

    // Wait briefly for the IndexedDB write transaction to commit before reload
    await page.waitForTimeout(200);

    // Reload -> edited title & reordered position persist
    await page.reload();
    await expect(page.getByTestId(`quick-shortcut-card-${customId}`)).toContainText(
      "فيزياء متقدمة",
    );
    const orderReloaded = await page
      .locator("[data-testid^='quick-shortcut-card-']")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    expect(orderReloaded.indexOf(`quick-shortcut-card-${customId}`)).toBe(
      expectedIndex,
    );

    // 4. Delete custom shortcut & verify deletion persists across reload
    await page.getByTestId("quick-access-manage-btn").click();
    await page.getByTestId(`shortcut-delete-${customId}`).click();
    await expect(page.getByTestId(`quick-shortcut-card-${customId}`)).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId(`quick-shortcut-card-${customId}`)).toHaveCount(0);
  });

  test("Clear Browsing Data genuinely empties IndexedDB and CacheStorage", async ({
    page,
  }) => {
    // 1. Seed real data into IndexedDB (bookmark + session) AND real CacheStorage
    await page.goto("/ar/browser");
    await page.getByTestId("toggle-bookmarks-btn").click();
    await page.getByTestId("bookmark-title-input").fill("Wipe Test Bookmark");
    await page.getByTestId("bookmark-url-input").fill("https://wipe-check.example.org/");
    await page.getByTestId("bookmark-save-btn").click();
    await expect(page.getByTestId("bookmarks-list")).toContainText("Wipe Test Bookmark");

    await page.evaluate(async () => {
      const cache = await caches.open("afaq-e2e-verification-cache");
      await cache.put("/synthetic-check", new Response("cached-payload"));
    });

    const preWipeCaches = await page.evaluate(() => caches.keys());
    expect(preWipeCaches).toContain("afaq-e2e-verification-cache");

    // 2. Trigger Full Wipe from Settings
    await page.goto("/ar/settings");
    await page.getByTestId("wipe-all-btn").click();
    await expect(page.getByTestId("wipe-report-banner")).toBeVisible();

    // 3. Verify CacheStorage AND IndexedDB are genuinely empty
    const postWipeState = await page.evaluate(async () => {
      const cacheKeys = await caches.keys();
      const dbCounts = await new Promise<{ bookmarks: number; session: number }>(
        (resolve, reject) => {
          const req = indexedDB.open("afaq_browser_v1");
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(["bookmarks", "session_state"], "readonly");
            const bmReq = tx.objectStore("bookmarks").count();
            const sesReq = tx.objectStore("session_state").count();
            tx.oncomplete = () => {
              db.close();
              resolve({ bookmarks: bmReq.result, session: sesReq.result });
            };
          };
        },
      );
      return { cacheKeys, dbCounts };
    });

    expect(postWipeState.cacheKeys).toEqual([]);
    expect(postWipeState.dbCounts.bookmarks).toBe(0);
    expect(postWipeState.dbCounts.session).toBe(0);
  });

  test("appearance customization (accent & font scale) updates live DOM attributes and persists", async ({
    page,
  }) => {
    await page.goto("/en/settings");
    await page.getByTestId("settings-accent-ocean").click();
    await page.getByTestId("settings-font-lg").click();

    await expect(page.locator("html")).toHaveAttribute("data-accent", "ocean");
    await expect(page.locator("html")).toHaveAttribute("data-font-scale", "lg");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "ocean");
    await expect(page.locator("html")).toHaveAttribute("data-font-scale", "lg");
  });

  test("passes RTL & LTR responsive and zero-overflow audit across Desktop, Galaxy Tab A11 (Portrait/Landscape & DPR 1.5), and Mobile", async ({
    page,
  }, testInfo) => {
    // Run full multi-viewport matrix once cleanly inside tablet-tab-a11 project
    test.skip(
      testInfo.project.name !== "tablet-tab-a11",
      "Multi-viewport matrix executes on tablet-tab-a11 project",
    );

    const viewports = [
      { name: "Galaxy Tab A11 Portrait (800x1340)", width: 800, height: 1340 },
      { name: "Galaxy Tab A11 Portrait Scaled (533x893)", width: 533, height: 893 },
      { name: "Galaxy Tab A11 Landscape (1340x800)", width: 1340, height: 800 },
      { name: "Galaxy Tab A11 Landscape Scaled (893x533)", width: 893, height: 533 },
      { name: "Desktop (1280x800)", width: 1280, height: 800 },
      { name: "Mobile (390x844)", width: 390, height: 844 },
    ] as const;

    const routes = [
      "/ar/browser",
      "/en/browser",
      "/ar/settings",
      "/en/settings",
    ] as const;

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of routes) {
        await page.goto(route);

        const audit = await page.evaluate(() => {
          const docOverflow =
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth + 1;

          const cards = Array.from(
            document.querySelectorAll<HTMLElement>(
              "[data-testid^='quick-shortcut-card-']",
            ),
          );
          const overflowingCards = cards
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.dataset.testid ?? "card");

          return {
            docOverflow,
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            overflowingCards,
          };
        });

        expect(
          audit.docOverflow,
          `Horizontal overflow on ${vp.name} at ${route} (scrollWidth=${audit.scrollWidth}, clientWidth=${audit.clientWidth})`,
        ).toBe(false);
        expect(
          audit.overflowingCards,
          `Card text overflow on ${vp.name} at ${route}`,
        ).toEqual([]);
      }
    }

    // Verify Galaxy Tab A11 touch-target ergonomics (>= 40px height on core browser controls)
    await page.setViewportSize({ width: 800, height: 1340 });
    await page.goto("/ar/browser");
    for (const testId of [
      "nav-back-btn",
      "nav-forward-btn",
      "nav-reload-btn",
      "nav-home-btn",
      "omnibox-go-btn",
      "toggle-bookmarks-btn",
      "toggle-downloads-btn",
      "toolbar-settings-link",
      "newtab-search-submit",
    ]) {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box, `Missing bounding box for ${testId}`).not.toBeNull();
      expect(
        box!.height,
        `Touch target too small on Tab A11 for ${testId}: ${box!.height}px`,
      ).toBeGreaterThanOrEqual(40);
    }
  });
});
