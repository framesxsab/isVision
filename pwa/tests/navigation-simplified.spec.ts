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

test.describe("Simplified Primary Navigation & Advanced Disclosure", () => {
  test("main navigation exposes exactly 4 primary items and collapsed Advanced disclosure", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const mainNav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(mainNav).toBeVisible();

    const primaryItems = mainNav.locator('[data-primary-nav-item="true"]');
    await expect(primaryItems).toHaveCount(4);
    await expect(primaryItems.nth(0)).toContainText("Reader");
    await expect(primaryItems.nth(1)).toContainText("AI Vision");
    await expect(primaryItems.nth(2)).toContainText("Tactile Output");
    await expect(primaryItems.nth(3)).toContainText("Settings");

    const disclosureBtn = mainNav.getByRole("button", { name: /Advanced \/ Developer/i });
    await expect(disclosureBtn).toHaveAttribute("aria-expanded", "false");
    await expect(disclosureBtn).toHaveAttribute("aria-controls", "advanced-nav-panel");
    await expect(page.locator("#advanced-nav-panel")).toHaveCount(0);

    // Keyboard toggle via Enter
    await disclosureBtn.focus();
    await page.keyboard.press("Enter");
    await expect(disclosureBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#advanced-nav-panel")).toBeVisible();

    // Axe-core check with disclosure expanded
    const expandedAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(expandedAxe.violations).toEqual([]);

    // Keyboard close via Escape returns focus to disclosure toggle
    await page.keyboard.press("Escape");
    await expect(disclosureBtn).toHaveAttribute("aria-expanded", "false");
    await expect(disclosureBtn).toBeFocused();

    // Keyboard toggle via Space
    await page.keyboard.press("Space");
    await expect(disclosureBtn).toHaveAttribute("aria-expanded", "true");
  });

  test("all secondary/developer routes remain directly accessible by URL", async ({ page }) => {
    await skipOnboarding(page);

    for (const path of [
      "/",
      "/touch-explorer",
      "/voice-nav",
      "/tactile-drill",
      "/tactile-graphics",
      "/hardware-emulator",
      "/device-diagnostics",
      "/research-playground",
      "/shortcuts",
      "/troubleshoot",
    ]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("h1")).toHaveCount(1);
    }
  });
});
