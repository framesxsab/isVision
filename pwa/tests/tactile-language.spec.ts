// Playwright coverage for the Tactile Lab language selector. We assert the
// UI wire-up (selector appears when Grade 2 is active, hides when Grade 1) —
// we don't wait for a real Liblouis translation here because the WASM build
// is ~1.6 MB and we don't want this test to depend on network shape.

import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({ state: { onboardingComplete: true }, version: 0 })
    );
  });
}

test.describe("Tactile Lab language selector", () => {
  test.beforeEach(async ({ page }) => {
    await skipOnboarding(page);
    await page.goto("/tactile-output");
    await page.waitForLoadState("networkidle");
  });

  test("the language radiogroup is hidden in Grade 1 mode", async ({ page }) => {
    // Default is Grade 1 debug.
    await expect(page.getByRole("button", { name: "Grade 1 (debug)" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByRole("radiogroup", { name: "Liblouis braille language" })).toHaveCount(
      0
    );
  });

  test("the language radiogroup shows all seven verified Liblouis tables when Grade 2 is picked", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Grade 2 (Liblouis)" }).click();
    const group = page.getByRole("radiogroup", { name: "Liblouis braille language" });
    await expect(group).toBeVisible();
    await expect(group.getByRole("radio", { name: "English UEB" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    await expect(group.getByRole("radio", { name: "Français" })).toBeVisible();
    await expect(group.getByRole("radio", { name: "Deutsch" })).toBeVisible();
    await expect(group.getByRole("radio", { name: "8-Dot Computer Braille" })).toBeVisible();
    await expect(group.getByRole("radio", { name: "Español" })).toBeVisible();
    await expect(group.getByRole("radio", { name: /Hindi/i })).toBeVisible();
    await expect(group.getByRole("radio", { name: "Nemeth Math" })).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("clicking another language flips aria-checked and quick-switch selects 8-Dot Computer Braille for code", async ({
    page,
  }) => {
    await page.locator("#tactile-source").fill("const total = items.length;");
    const switchBtn = page.getByTestId("tactile-recommend-comp8");
    await expect(switchBtn).toBeVisible();
    await switchBtn.click();

    const comp8 = page.getByRole("radio", { name: "8-Dot Computer Braille" });
    await expect(comp8).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("radio", { name: "English UEB" })).toHaveAttribute(
      "aria-checked",
      "false"
    );
  });
  test("language radio group supports arrow-key selection with one tab stop", async ({ page }) => {
    await page.getByRole("button", { name: "Grade 2 (Liblouis)" }).click();

    const english = page.getByRole("radio", { name: "English UEB" });
    const french = page.getByRole("radio", { name: /Fran/ });

    await expect(english).toHaveAttribute("tabindex", "0");
    await expect(french).toHaveAttribute("tabindex", "-1");

    await english.focus();
    await page.keyboard.press("ArrowRight");

    await expect(french).toHaveAttribute("aria-checked", "true");
    await expect(french).toHaveAttribute("tabindex", "0");
    await expect(english).toHaveAttribute("tabindex", "-1");
    await expect(french).toBeFocused();
  });
});
