import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({ state: { onboardingComplete: true }, version: 10 })
    );
  });
}

test.describe("v1.0.0 Phase D.4a — Plugin SDK & Local Vision Model Manager", () => {
  test("Settings exposes SDK plugins, opt-in model catalog, SpatialCueProfile switcher, and Kiosk privacy guard with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("settings-disclosure-sdk").click();

    const sdkPanel = page.getByTestId("settings-sdk-models-panel");
    await expect(sdkPanel).toBeVisible();
    await expect(sdkPanel).toContainText("Florence-2 Base");
    await expect(sdkPanel).toContainText("SmolVLM 256M");
    await expect(sdkPanel).toContainText("Not Installed");
    await expect(sdkPanel).toContainText("SDK v1.0.0");

    const cueSelect = page.getByTestId("spatial-cue-profile-select");
    await cueSelect.selectOption("builtin.spatial-clinical-calm");
    await expect(cueSelect).toHaveValue("builtin.spatial-clinical-calm");

    // Enabling Clinic Kiosk Mode reveals persistent model-cache privacy guard
    await expect(page.getByTestId("local-models-kiosk-guard")).toHaveCount(0);
    await page.getByTestId("kiosk-mode-switch").click({ force: true });
    await expect(page.getByTestId("local-models-kiosk-guard")).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("DeviceDiagnosticsPage reports live WebGPU/WASM capability probe and SDK readiness with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/device-diagnostics");
    await page.waitForLoadState("networkidle");

    const diagPanel = page.getByTestId("sdk-diagnostics-panel");
    await expect(diagPanel).toBeVisible();
    await expect(diagPanel).toContainText("SDK v1.0.0");
    await expect(diagPanel).toContainText("Not Installed");

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
