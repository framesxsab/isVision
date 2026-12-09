import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const RX_OCR_DESCRIPTION = [
  "COMMUNITY CARE PHARMACY",
  "LISINOPRIL 10mg TABLET",
  "Rx# RX482910",
  "Take 1 tablet by mouth once daily",
  "Expiry: 12/2027",
  "Warning: May cause dizziness when standing quickly.",
].join("\n");

const TINY_JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem("isvisible-settings")) {
      localStorage.setItem(
        "isvisible-settings",
        JSON.stringify({ state: { onboardingComplete: true }, version: 11 })
      );
    }
  });
}

test.describe("v1.0.0 Phase D.4b — Live SDK Runtime Wiring, Local VLM & Follow-Up Q&A", () => {
  test("Reader invokes SDK clinicDischargeSummaryPlugin on uploaded discharge summary and announces plugin with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const dischargeTxt = [
      "DISCHARGE SUMMARY",
      "Case ID: SYN-2026-88",
      "WARNING SIGNS:",
      "- Shortness of breath or chest discomfort",
      "MEDICATIONS AT DISCHARGE:",
      "- Lisinopril 10mg once daily",
      "FOLLOW-UP APPOINTMENTS:",
      "- Cardiology Clinic on 2026-12-20",
    ].join("\n");

    await page.locator("#reader-file-input").setInputFiles({
      name: "discharge-summary.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(dischargeTxt, "utf-8"),
    });

    await expect(page.getByTestId("reader-parser-plugin-badge")).toContainText(
      "Structured with Clinic Discharge Summary Parser"
    );
    await expect(page.locator("article")).toContainText("Urgent Warning Signs:");
    await expect(page.locator("article")).toContainText("Lisinopril 10mg once daily");
    await expect(page.locator("article")).toContainText("Cardiology Clinic on 2026-12-20");

    const politeRegion = page.locator('[aria-live="polite"][aria-atomic="true"][role="status"]');
    await expect(politeRegion).toContainText(/Structured with Clinic Discharge Summary Parser/i);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("AI Vision Follow-Up Visual Q&A answers deterministically offline, refuses fabrication, and wipes cleanly on Alt+Shift+W with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.route("**/api/vision/describe", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ description: RX_OCR_DESCRIPTION }),
      });
    });

    await page.goto("/ai-vision");
    await page.waitForLoadState("networkidle");

    await page.locator('input[type="file"]').setInputFiles({
      name: "rx-bottle.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(TINY_JPEG_BASE64, "base64"),
    });

    const qaSection = page.getByTestId("vision-followup-qa");
    await expect(qaSection).toBeVisible();

    // Quick chip 1: "What is the dosage?"
    await page.getByTestId("vision-qa-chip-1").click();
    const qaHistory = page.getByTestId("vision-qa-history");
    await expect(qaHistory).toContainText("Take 1 tablet by mouth once daily");

    // Quick chip 0: "What is the expiry date?"
    await page.getByTestId("vision-qa-chip-0").click();
    await expect(qaHistory).toContainText("12/2027");

    // Quick chip 2: "What is the total amount?" -> must honestly state not found
    await page.getByTestId("vision-qa-chip-2").click();
    await expect(qaHistory).toContainText(
      "Not found in the captured text; verify with a caregiver or pharmacist."
    );

    // Custom input question: Rx number
    await page.getByTestId("vision-qa-input").fill("What is the Rx number?");
    await page.getByTestId("vision-qa-submit").click();
    await expect(qaHistory).toContainText("RX482910");

    const loadedAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(loadedAxe.violations).toEqual([]);

    // Alt+Shift+W (Clinic Kiosk wipe) clears captured text and volatile Q&A history completely
    await page.keyboard.press("Alt+Shift+W");
    await expect(page.getByTestId("vision-followup-qa")).toHaveCount(0);
    await expect(page.getByText("LISINOPRIL 10mg TABLET")).toHaveCount(0);
  });

  test("SpatialCueProfile persists across reload, Local VLM rejects remote hosts, and 4-item primary nav holds with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    // Preserve 4-item primary navigation
    const mainNav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(mainNav.locator('[data-primary-nav-item="true"]')).toHaveCount(4);

    await page.getByTestId("settings-disclosure-sdk").click();

    // Switch SpatialCueProfile and verify persistence across full reload
    const cueSelect = page.getByTestId("spatial-cue-profile-select");
    await cueSelect.selectOption("builtin.spatial-clinical-calm");
    await expect(cueSelect).toHaveValue("builtin.spatial-clinical-calm");

    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.getByTestId("settings-disclosure-sdk").click();
    await expect(page.getByTestId("spatial-cue-profile-select")).toHaveValue(
      "builtin.spatial-clinical-calm"
    );

    // Verify Local VLM loopback SSRF guard rejects remote URLs cleanly
    await page
      .getByTestId("local-vlm-endpoint-input")
      .fill("https://remote-cloud.example.com/v1/chat/completions");
    await page.getByTestId("local-vlm-save-btn").click();
    await expect(page.getByTestId("local-vlm-error")).toBeVisible();
    await expect(page.getByTestId("local-vlm-error")).toContainText(/loopback|http:\/\//i);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});
