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

test.describe("AI Vision Framing Guidance & Offline OCR Controls", () => {
  test("Auto-Capture switch and Private/Offline OCR toggle work accessibly with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/ai-vision");
    await page.waitForLoadState("networkidle");

    const autoCaptureSwitch = page.getByTestId("vision-auto-capture-switch");
    const offlineOcrSwitch = page.getByTestId("vision-offline-ocr-switch");

    await expect(autoCaptureSwitch).toHaveAttribute("role", "switch");
    await expect(autoCaptureSwitch).toHaveAttribute("aria-checked", "false");
    await expect(offlineOcrSwitch).toHaveAttribute("role", "switch");
    await expect(offlineOcrSwitch).toHaveAttribute("aria-checked", "false");

    // Audit initial state
    const initialAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(initialAxe.violations).toEqual([]);

    // Toggle Auto-Capture on
    await autoCaptureSwitch.click({ force: true });
    await expect(autoCaptureSwitch).toHaveAttribute("aria-checked", "true");

    // Toggle Private / Offline OCR Only on and verify persistence
    await offlineOcrSwitch.click({ force: true });
    await expect(offlineOcrSwitch).toHaveAttribute("aria-checked", "true");

    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem("isvisible-settings");
      return raw ? JSON.parse(raw) : null;
    });
    expect(stored?.state?.offlineOcrOnly).toBe(true);

    // Verify polite live region announcement
    const politeRegion = page.locator('[aria-live="polite"][aria-atomic="true"][role="status"]');
    await expect(politeRegion).toContainText(/Private offline OCR enabled/i);

    // Audit toggled state
    const toggledAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(toggledAxe.violations).toEqual([]);
  });
});
