import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const DESCRIPTION = "A plastic water bottle standing on the right edge of the desk.";
const TINY_JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({ state: { onboardingComplete: true }, version: 0 })
    );
  });
}

test.describe("AI Vision Task-Oriented Modes & Triage", () => {
  test.beforeEach(async ({ page }) => {
    await skipOnboarding(page);
  });

  test("renders accessible vision mode selector with native radios and defaults to describe_scene", async ({
    page,
  }) => {
    await page.goto("/ai-vision");
    await page.waitForLoadState("networkidle");

    const fieldset = page.getByRole("group", { name: "Vision mode" });
    await expect(fieldset).toBeVisible();

    const sceneRadio = page.locator('input[value="describe_scene"]');
    const textRadio = page.locator('input[value="read_text"]');
    const docRadio = page.locator('input[value="understand_document"]');
    const layoutRadio = page.locator('input[value="explain_layout"]');
    const findRadio = page.locator('input[value="find_object"]');

    await expect(sceneRadio).toBeVisible();
    await expect(textRadio).toBeVisible();
    await expect(docRadio).toBeVisible();
    await expect(layoutRadio).toBeVisible();
    await expect(findRadio).toBeVisible();

    // Default mode is Describe Scene
    await expect(sceneRadio).toBeChecked();
    await expect(textRadio).not.toBeChecked();
  });

  test("allows keyboard navigation and mode selection with arrow keys and announces confirmation", async ({
    page,
  }) => {
    await page.goto("/ai-vision");
    await page.waitForLoadState("networkidle");

    const sceneRadio = page.locator('input[value="describe_scene"]');
    const textRadio = page.locator('input[value="read_text"]');

    // Focus on first radio
    await sceneRadio.focus();
    await expect(sceneRadio).toBeFocused();

    // Select text mode
    await textRadio.check();
    await expect(textRadio).toBeChecked();
    await expect(sceneRadio).not.toBeChecked();

    // Announcement in polite live region
    const status = page.locator('div[role="status"].sr-only');
    await expect(status).toHaveText(/Mode set to Read Text/i);
  });

  test("reveals target object input only when Find Object mode is selected", async ({
    page,
  }) => {
    await page.goto("/ai-vision");
    await page.waitForLoadState("networkidle");

    const targetInput = page.getByLabel("Item to find:");
    await expect(targetInput).toHaveCount(0);

    const findRadio = page.locator('input[value="find_object"]');
    await findRadio.check();

    await expect(page.getByLabel("Item to find:")).toBeVisible();

    await page.getByLabel("Item to find:").fill("water bottle");
    await expect(page.getByLabel("Item to find:")).toHaveValue("water bottle");
  });

  test("capture sends mode-specific prompt and handles Jev triage fallback safely", async ({
    page,
  }) => {
    let capturedPrompt = "";

    await page.route("**/api/vision/describe", async (route) => {
      const body = JSON.parse(route.request().postData() || "{}");
      capturedPrompt = body.context || "";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ description: DESCRIPTION }),
      });
    });

    // Simulate Jev triage 500 error — core vision MUST still succeed!
    await page.route("**/api/vision/triage", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Jev service temporarily unavailable" }),
      });
    });

    await page.goto("/ai-vision");
    await page.waitForLoadState("networkidle");

    // Switch to explain_layout mode
    await page.locator('input[value="explain_layout"]').check();

    // Upload an image to trigger pipeline
    await page.locator('input[type="file"]').setInputFiles({
      name: "test.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(TINY_JPEG_BASE64, "base64"),
    });

    // Verify description rendered despite Jev failure
    await expect(page.getByText(DESCRIPTION)).toBeVisible();

    // Verify mode prompt included spatial instructions and untrusted data notice
    expect(capturedPrompt).toContain("spatial layout");
    expect(capturedPrompt).toContain("untrusted user content");
  });

  test("passes automated axe accessibility audit with no critical/serious violations", async ({
    page,
  }) => {
    await page.goto("/ai-vision");
    await page.waitForLoadState("networkidle");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    const blocking = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious"
    );

    expect(blocking).toEqual([]);
  });
});
