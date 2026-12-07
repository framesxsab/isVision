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

test.describe("Desktop Global Shortcuts UI & Browser Fallback", () => {
  test("ShortcutsPage lists both Desktop Global Shortcuts and passes axe-core", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/shortcuts");
    await page.waitForLoadState("networkidle");

    await expect(page.getByText("Ctrl+Alt+R / Cmd+Option+R")).toBeVisible();
    await expect(page.getByText("Ctrl+Alt+B / Cmd+Option+B")).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("DeviceDiagnosticsPage surfaces honest browser fallback status for global shortcuts and passes axe-core", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/device-diagnostics");
    await page.waitForLoadState("networkidle");

    const panel = page.getByTestId("desktop-shortcuts-status");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("CommandOrControl+Alt+R");
    await expect(panel).toContainText("CommandOrControl+Alt+B");
    await expect(panel).toContainText("Unavailable in Web/PWA mode");

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
