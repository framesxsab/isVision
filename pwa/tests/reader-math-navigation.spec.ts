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

test.describe("Reader Structural Math Sub-Expression Navigation", () => {
  test("supports zooming into fractions/exponents, stepping across parts, stepping out, and passes axe-core", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const mdContent = [
      "# Algebra Study Guide",
      "",
      String.raw`$$\frac{a + b}{c^2}$$`,
      "",
      "Closing explanation paragraph.",
    ].join("\n");

    await page.locator("#reader-file-input").setInputFiles({
      name: "algebra-guide.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(mdContent, "utf-8"),
    });

    const mathBlock = page.getByTestId("math-block");
    await expect(mathBlock).toBeVisible();
    await mathBlock.click();

    const controls = page.getByTestId("math-nav-controls");
    await expect(controls).toBeVisible();
    const breadcrumb = page.getByTestId("math-breadcrumb");
    await expect(breadcrumb).toContainText("Full expression, level 0");

    // Zoom into Numerator (level 1)
    await page.getByTestId("math-zoom-in").click();
    await expect(breadcrumb).toContainText("Numerator of fraction, level 1");
    await expect(page.getByTestId("math-active-subexpression")).toContainText("a plus b");

    // Step across to Denominator (level 1 -> c^2)
    await page.getByTestId("math-next-part").click();
    await expect(breadcrumb).toContainText("Denominator of fraction, level 1");
    await expect(page.getByTestId("math-active-subexpression")).toContainText("c squared");

    // Zoom into Denominator (c^2 -> Base c, level 2)
    await page.getByTestId("math-zoom-in").click();
    await expect(breadcrumb).toContainText("Base of power, level 2");

    // Step out back to Denominator (level 1)
    await page.getByTestId("math-step-out").click();
    await expect(breadcrumb).toContainText("Denominator of fraction, level 1");

    // Re-focus the math block to verify pure keyboard navigation from level 0
    await mathBlock.click();
    await expect(breadcrumb).toContainText("Full expression, level 0");

    await page.keyboard.press("Enter");
    await expect(breadcrumb).toContainText("Numerator of fraction, level 1");
    await page.keyboard.press("ArrowRight");
    await expect(breadcrumb).toContainText("Denominator of fraction, level 1");
    await page.keyboard.press("ArrowLeft");
    await expect(breadcrumb).toContainText("Numerator of fraction, level 1");
    await page.keyboard.press("Escape");
    await expect(breadcrumb).toContainText("Full expression, level 0");
    await expect(page).toHaveURL(/\/reader$/);

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
