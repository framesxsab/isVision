import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({ state: { onboardingComplete: true }, version: 8 })
    );
  });
}

test.describe("Screen Reader Mode", () => {
  test("Onboarding Step 1 exposes accessible Screen Reader Mode toggle and persists state", async ({
    page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");

    const toggle = page.getByRole("switch", { name: /Screen Reader Mode/i });
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    await toggle.click({ force: true });
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem("isvisible-settings");
      return raw ? JSON.parse(raw) : null;
    });
    expect(stored?.state?.screenReaderMode).toBe(true);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("Settings exposes Screen Reader Mode toggle with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const toggle = page.getByRole("switch", { name: /Screen Reader Mode/i });
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    await toggle.click({ force: true });
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("Alt+Shift+S toggles Screen Reader Mode globally and announces via aria-live polite", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    await page.keyboard.press("Alt+Shift+S");

    const politeRegion = page.locator('[aria-live="polite"][aria-atomic="true"][role="status"]');
    await expect(politeRegion).toContainText(/Screen Reader Mode enabled/i);

    const enabled = await page.evaluate(() => {
      const raw = localStorage.getItem("isvisible-settings");
      return raw ? JSON.parse(raw)?.state?.screenReaderMode : null;
    });
    expect(enabled).toBe(true);

    await page.keyboard.press("Alt+Shift+S");
    await expect(politeRegion).toContainText(/Screen Reader Mode disabled/i);
  });
});
