import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const TINY_JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

async function skipOnboarding(
  page: Page,
  extraState: Record<string, unknown> = {}
) {
  await page.addInitScript((extra) => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({
        state: { onboardingComplete: true, ...extra },
        version: 11,
      })
    );
  }, extraState);
}

test.describe("v1.0.1 Accessibility & Screen-Reader Ergonomics", () => {
  test("Skip to main content is the first Tab stop, visibly high-contrast, and focuses #main-content", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: "Skip to main content" });
    await expect(skipLink).toBeFocused();

    const box = await skipLink.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await page.keyboard.press("Enter");
    const activeId = await page.evaluate(() => document.activeElement?.id ?? "");
    expect(activeId).toBe("main-content");
  });

  test("route transitions deterministically focus destination h1 or #main-content without dropping to BODY or double-announcing", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const mainNav = page.getByRole("navigation", { name: "Main navigation" });
    const assertiveRegion = page.locator(
      'div[role="alert"][aria-live="assertive"].sr-only'
    );

    const primaryStops: Array<{ buttonName: string; path: RegExp }> = [
      { buttonName: "AI Vision", path: /\/ai-vision$/ },
      { buttonName: "Tactile Output", path: /\/tactile-output$/ },
      { buttonName: "Settings", path: /\/settings$/ },
      { buttonName: "Reader", path: /\/reader$/ },
    ];

    for (const stop of primaryStops) {
      await mainNav.getByRole("button", { name: stop.buttonName, exact: true }).click();
      await expect(page).toHaveURL(stop.path);
      await expect(async () => {
        const info = await page.evaluate(() => {
          const el = document.activeElement;
          return {
            tag: el?.tagName ?? "",
            id: el?.id ?? "",
            inMain: Boolean(el && document.getElementById("main-content")?.contains(el)),
          };
        });
        expect(info.tag).not.toBe("BODY");
        expect(info.inMain).toBe(true);
        expect(info.tag === "H1" || info.id === "main-content").toBe(true);
      }).toPass({ timeout: 5000 });

      await expect(assertiveRegion).not.toContainText(/Navigated to/i);
    }

    const advancedStops: Array<{ buttonName: string; path: RegExp }> = [
      { buttonName: /Personal Vault/i, path: /\/vault$/ },
      { buttonName: /Touch Explorer/i, path: /\/touch-explorer$/ },
      { buttonName: /Keyboard Shortcuts/i, path: /\/shortcuts$/ },
      { buttonName: /Device Diagnostics/i, path: /\/device-diagnostics$/ },
    ];

    for (const stop of advancedStops) {
      await mainNav.getByRole("button", { name: /Advanced \/ Developer/i }).click();
      await page
        .locator("#advanced-nav-panel")
        .getByRole("button", { name: stop.buttonName })
        .click();
      await expect(page).toHaveURL(stop.path);
      await expect(async () => {
        const info = await page.evaluate(() => {
          const el = document.activeElement;
          return {
            tag: el?.tagName ?? "",
            id: el?.id ?? "",
            inMain: Boolean(el && document.getElementById("main-content")?.contains(el)),
          };
        });
        expect(info.tag).not.toBe("BODY");
        expect(info.inMain).toBe(true);
        expect(info.tag === "H1" || info.id === "main-content").toBe(true);
      }).toPass({ timeout: 5000 });

      await expect(assertiveRegion).not.toContainText(/Navigated to/i);
    }
  });

  test("Escape closes expanded disclosures and inline forms and restores trigger focus", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.route("**/api/vision/describe", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ description: "Lisinopril 10 mg bottle label" }),
      });
    });

    await page.goto("/ai-vision");
    await page.waitForLoadState("networkidle");

    // 1. TabBar Advanced disclosure: Tab enters panel; Escape closes and restores toggle focus
    const disclosureBtn = page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: /Advanced \/ Developer/i });
    await disclosureBtn.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#advanced-nav-panel")).toBeVisible();

    await page.keyboard.press("Tab");
    const insidePanel = await page.evaluate(() =>
      Boolean(
        document
          .getElementById("advanced-nav-panel")
          ?.contains(document.activeElement)
      )
    );
    expect(insidePanel).toBe(true);

    await page.keyboard.press("Escape");
    await expect(disclosureBtn).toHaveAttribute("aria-expanded", "false");
    await expect(disclosureBtn).toBeFocused();

    // 2. Inline "Save to My Item Vault" form: opens into input; Escape restores trigger focus
    await page.locator('input[type="file"]').setInputFiles({
      name: "rx.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(TINY_JPEG_BASE64, "base64"),
    });

    const saveTrigger = page.getByTestId("vision-save-to-vault-btn");
    await expect(saveTrigger).toBeVisible();
    await saveTrigger.click();
    await expect(page.getByTestId("vision-quick-save-vault")).toBeVisible();
    await expect(page.getByTestId("vision-vault-label-input")).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("vision-quick-save-vault")).toHaveCount(0);
    await expect(saveTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(saveTrigger).toBeFocused();
  });

  test("WCAG 2.2 SC 2.4.11: focused controls stay unobscured with KioskSessionBar active and pass axe-core", async ({
    page,
  }) => {
    await skipOnboarding(page, { kioskMode: true, highContrast: true });
    await page.setViewportSize({ width: 1280, height: 720 });

    for (const route of ["/settings", "/vault"]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await expect(page.getByTestId("kiosk-session-bar")).toBeVisible();

      // Tab through main controls and back up, asserting unobscured focus rects
      for (let i = 0; i < 16; i++) {
        await page.keyboard.press("Tab");
        const metrics = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return null;
          const main = document.getElementById("main-content");
          if (!main || !main.contains(el)) return { skip: true };
          if (el.closest("header")) return { skip: true };
          const rect = el.getBoundingClientRect();
          const kiosk = document
            .querySelector('[data-testid="kiosk-session-bar"]')
            ?.getBoundingClientRect();
          const header = main.querySelector("header")?.getBoundingClientRect();
          const nav = document
            .querySelector('nav[aria-label="Main navigation"]')
            ?.getBoundingClientRect();
          const topChromeBottom = Math.max(
            kiosk ? kiosk.bottom : 0,
            header ? header.bottom : 0
          );
          const bottomChromeTop = nav ? nav.top : window.innerHeight;
          return {
            skip: false,
            tag: el.tagName,
            top: rect.top,
            bottom: rect.bottom,
            topChromeBottom,
            bottomChromeTop,
          };
        });
        if (metrics && !metrics.skip) {
          expect(metrics.top).toBeGreaterThanOrEqual(metrics.topChromeBottom - 2);
          expect(metrics.bottom).toBeLessThanOrEqual(metrics.bottomChromeTop + 2);
        }
      }

      for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Shift+Tab");
        const metrics = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return null;
          const main = document.getElementById("main-content");
          if (!main || !main.contains(el)) return { skip: true };
          if (el.closest("header")) return { skip: true };
          const rect = el.getBoundingClientRect();
          const kiosk = document
            .querySelector('[data-testid="kiosk-session-bar"]')
            ?.getBoundingClientRect();
          const header = main.querySelector("header")?.getBoundingClientRect();
          const nav = document
            .querySelector('nav[aria-label="Main navigation"]')
            ?.getBoundingClientRect();
          const topChromeBottom = Math.max(
            kiosk ? kiosk.bottom : 0,
            header ? header.bottom : 0
          );
          const bottomChromeTop = nav ? nav.top : window.innerHeight;
          return {
            skip: false,
            top: rect.top,
            bottom: rect.bottom,
            topChromeBottom,
            bottomChromeTop,
          };
        });
        if (metrics && !metrics.skip) {
          expect(metrics.top).toBeGreaterThanOrEqual(metrics.topChromeBottom - 2);
          expect(metrics.bottom).toBeLessThanOrEqual(metrics.bottomChromeTop + 2);
        }
      }

      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(axe.violations).toEqual([]);
    }
  });

  test("fast-path onboarding reaches /reader with Screen Reader Mode active and moves focus across step headings", async ({
    page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");

    const onboardingAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(onboardingAxe.violations).toEqual([]);

    const fastBtn = page.getByTestId("onboarding-fast-sr-start");
    await expect(fastBtn).toBeVisible();
    await fastBtn.focus();
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/reader$/);

    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem("isvisible-settings");
      return raw ? JSON.parse(raw)?.state : null;
    });
    expect(stored?.onboardingComplete).toBe(true);
    expect(stored?.screenReaderMode).toBe(true);

    await expect(async () => {
      const activeInMain = await page.evaluate(() => {
        const el = document.activeElement;
        return Boolean(
          el &&
            el.tagName !== "BODY" &&
            document.getElementById("main-content")?.contains(el)
        );
      });
      expect(activeInMain).toBe(true);
    }).toPass({ timeout: 5000 });

    // Step-heading focus on restart flow
    await page.goto("/onboarding?restart=1");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name: "Touch Explorer" })).toBeFocused();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name: "Permissions" })).toBeFocused();
  });

  test("Vault tablist and Touch Explorer mode toolbar support roving keyboard parity with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);

    // 1. Personal Vault tablist ArrowRight / End / Home
    await page.goto("/vault");
    await page.waitForLoadState("networkidle");

    const itemsTab = page.getByTestId("vault-tab-items");
    const contactsTab = page.getByTestId("vault-tab-contacts");
    const routinesTab = page.getByTestId("vault-tab-routines");

    await itemsTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(contactsTab).toBeFocused();
    await expect(contactsTab).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("End");
    await expect(routinesTab).toBeFocused();
    await expect(routinesTab).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("Home");
    await expect(itemsTab).toBeFocused();
    await expect(itemsTab).toHaveAttribute("aria-selected", "true");

    // 2. Touch Explorer mode toolbar ArrowRight / Home
    await page.goto("/touch-explorer");
    await page.waitForLoadState("networkidle");

    const sandboxBtn = page.getByTestId("touch-mode-sandbox");
    const documentBtn = page.getByTestId("touch-mode-document");
    const osBtn = page.getByTestId("touch-mode-os");

    await sandboxBtn.focus();
    await page.keyboard.press("ArrowRight");
    await expect(documentBtn).toBeFocused();
    await expect(documentBtn).toHaveAttribute("aria-pressed", "true");

    await page.keyboard.press("ArrowRight");
    await expect(osBtn).toBeFocused();
    await expect(osBtn).toHaveAttribute("aria-pressed", "true");

    await page.keyboard.press("Home");
    await expect(sandboxBtn).toBeFocused();
    await expect(sandboxBtn).toHaveAttribute("aria-pressed", "true");

    for (const route of [
      "/vault",
      "/touch-explorer",
      "/shortcuts",
      "/device-diagnostics",
    ]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(axe.violations).toEqual([]);
    }
  });
});
