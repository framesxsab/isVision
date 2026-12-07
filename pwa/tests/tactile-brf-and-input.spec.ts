import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({ state: { onboardingComplete: true }, version: 9 })
    );
  });
}

test.describe("Tactile Lab .brf Export & Hardware Emulator Bidirectional Input", () => {
  test("Tactile Output Lab exports standard .brf file offline with polite status and 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/tactile-output");
    await page.waitForLoadState("networkidle");

    const exportBtn = page.getByTestId("tactile-export-brf");
    await expect(exportBtn).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      exportBtn.click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.brf$/);

    const politeRegion = page.locator('[aria-live="polite"][aria-atomic="true"][role="status"]');
    await expect(politeRegion).toContainText(/Exported .*\.brf/i);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("Hardware Emulator renders accessible simulated braille input keys and routing cells with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/hardware-emulator");
    await page.waitForLoadState("networkidle");

    const controls = page.getByTestId("emulator-input-controls");
    await expect(controls).toBeVisible();

    await page.getByTestId("emulator-pan-right").click();
    await expect(page.getByTestId("emulator-last-input")).toContainText("Emitted pan_right");

    await page.getByTestId("emulator-next-block").click();
    await expect(page.getByTestId("emulator-last-input")).toContainText("Emitted next_block");

    await page.getByTestId("emulator-route-cell-2").click();
    await expect(page.getByTestId("emulator-last-input")).toContainText("Emitted route_cursor at cell 3");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});
