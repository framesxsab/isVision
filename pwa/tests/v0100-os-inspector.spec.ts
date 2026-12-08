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

test.describe("v0.10.0 OS-Wide Cursor Explorer UI & Accessibility", () => {
  test("TouchExplorerPage defaults to Sandbox and supports OS-Wide Explorer tab with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/touch-explorer");
    await page.waitForLoadState("networkidle");

    const sandboxBtn = page.getByTestId("touch-mode-sandbox");
    await expect(sandboxBtn).toHaveAttribute("aria-pressed", "true");

    const osTab = page.getByTestId("touch-mode-os");
    await expect(osTab).toBeVisible();
    await osTab.click();
    await expect(osTab).toHaveAttribute("aria-pressed", "true");

    await expect(page.getByTestId("os-inspector-toggle")).toBeVisible();
    await expect(page.getByTestId("os-inspector-web-notice")).toBeVisible();
    await expect(page.getByTestId("os-inspector-live-card")).toBeVisible();
    await expect(page.getByTestId("os-inspector-trail")).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("ShortcutsPage lists OS-Wide Explorer hotkey and passes axe-core", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/shortcuts");
    await page.waitForLoadState("networkidle");

    await expect(page.getByText("Ctrl+Alt+I / Cmd+Option+I")).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("DeviceDiagnosticsPage surfaces OS-Wide UI Automation diagnostics and passes axe-core", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/device-diagnostics");
    await page.waitForLoadState("networkidle");

    const diagPanel = page.getByTestId("os-inspector-diagnostics");
    await expect(diagPanel).toBeVisible();
    await expect(diagPanel).toContainText("OS-Wide UI Automation Inspector");
    await expect(diagPanel).toContainText("130 ms");

    const shortcutsPanel = page.getByTestId("desktop-shortcuts-status");
    await expect(shortcutsPanel).toContainText("CommandOrControl+Alt+I");

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
