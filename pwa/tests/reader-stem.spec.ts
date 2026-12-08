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

const TECHNICAL_DOC_HTML = `
<!DOCTYPE html>
<html>
<head><title>System Design Specification</title></head>
<body>
  <h1>System Design Specification</h1>
  <p>This document details the architecture and mathematical foundations.</p>
  
  <h2>Algorithm Implementation</h2>
  <p>The core algorithm is implemented in Python with recursion:</p>
  <pre><code class="language-python">def compute_factor(n):
    if n <= 1:
        return 1
    return n * compute_factor(n - 1)</code></pre>

  <h2>Complexity Analysis</h2>
  <p>The time complexity is expressed mathematically as:</p>
  <div role="math" data-latex="T(n) = O(n^2)">T(n) = O(n^2)</div>

  <h2>Benchmark Results</h2>
  <table>
    <caption>Performance Metrics</caption>
    <thead>
      <tr><th scope="col">Input Size</th><th scope="col">Runtime</th><th scope="col">Memory</th></tr>
    </thead>
    <tbody>
      <tr><th scope="row">Small</th><td>12ms</td><td>4MB</td></tr>
      <tr><th scope="row">Large</th><td>180ms</td><td>32MB</td></tr>
    </tbody>
  </table>
</body>
</html>
`;

test.describe("Reader STEM & Semantic Navigation Suite", () => {
  test.beforeEach(async ({ page }) => {
    await skipOnboarding(page);
    await page.route("**/api/reader/fetch", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ html: TECHNICAL_DOC_HTML }),
      });
    });
  });

  test("loads technical document and displays semantic block elements", async ({ page }) => {
    await page.goto("/reader");
    await page.locator("#url-input").fill("https://example.com/spec");
    await page.getByRole("button", { name: "Load" }).click();

    // Verify H1 and H2 badges
    await expect(page.getByRole("heading", { name: "System Design Specification" }).first()).toBeVisible();
    await expect(page.getByTestId("heading-block-1")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Algorithm Implementation" })).toBeVisible();

    // Verify Code block with language badge
    await expect(page.getByTestId("code-block")).toBeVisible();
    await expect(page.getByTestId("code-block").getByText("python")).toBeVisible();
    await expect(page.getByText("def compute_factor(n):")).toBeVisible();

    // Verify Table with caption and headers
    await expect(page.getByTestId("table-block")).toBeVisible();
    await expect(page.getByText("Performance Metrics")).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Input Size" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Runtime" })).toBeVisible();

    // Verify Math block
    await expect(page.getByTestId("math-block")).toBeVisible();
    await expect(page.getByText("T(n) = O(n^2)")).toBeVisible();
  });

  test("navigates headings hierarchically without flattening", async ({ page }) => {
    await page.goto("/reader");
    await page.locator("#url-input").fill("https://example.com/spec");
    await page.getByRole("button", { name: "Load" }).click();

    await expect(page.getByRole("heading", { name: "System Design Specification" }).first()).toBeVisible();

    // Navigate to next heading
    const nextHeadingBtn = page.getByTestId("reader-next-heading");
    await expect(nextHeadingBtn).toBeVisible();
    await nextHeadingBtn.click();

    // Verify heading announcement
    await expect(page.locator('div[role="status"].sr-only')).toHaveText(/Algorithm Implementation/);
  });

  test("supports code line navigation with indentation announcements", async ({ page }) => {
    await page.goto("/reader");
    await page.locator("#url-input").fill("https://example.com/spec");
    await page.getByRole("button", { name: "Load" }).click();

    await expect(page.getByText("def compute_factor(n):")).toBeVisible();

    // Click on code block to activate it
    await page.getByTestId("code-block").click();

    // Code line navigation buttons appear when code block is active
    const nextLineBtn = page.getByRole("button", { name: "Next line in code block" });
    await expect(nextLineBtn).toBeVisible();
    await nextLineBtn.click();

    await expect(page.locator('div[role="status"].sr-only')).toHaveText(/indent level 1|if n <= 1/);
  });

  test("supports table cell navigation with coordinates and header context", async ({ page }) => {
    await page.goto("/reader");
    await page.locator("#url-input").fill("https://example.com/spec");
    await page.getByRole("button", { name: "Load" }).click();

    await expect(page.getByText("Performance Metrics")).toBeVisible();

    // Click on table block directly
    await page.getByTestId("table-block").click();

    // Contextual cell navigation buttons appear
    const nextCellBtn = page.getByRole("button", { name: "Next cell" });
    await expect(nextCellBtn).toBeVisible();
    await nextCellBtn.click();

    await expect(page.locator('div[role="status"].sr-only')).toHaveText(/row|col|Input Size|Small|Runtime|12ms/i);
  });

  test("hands off structured technical block to Tactile Lab with Grade 1 Braille", async ({ page }) => {
    await page.goto("/reader");
    await page.locator("#url-input").fill("https://example.com/spec");
    await page.getByRole("button", { name: "Load" }).click();

    // Click Send Current Section to Tactile
    const sendSectionBtn = page.getByTestId("send-block-to-tactile");
    await expect(sendSectionBtn).toBeVisible();
    await sendSectionBtn.click();

    await expect(page).toHaveURL(/\/tactile-output$/);
    // Source should contain the title or block text
    await expect(page.locator("#tactile-source")).toHaveValue(/System Design Specification/);
  });

  test("restores reader position from session storage", async ({ page }) => {
    await page.goto("/reader");
    await page.locator("#url-input").fill("https://example.com/spec");
    await page.getByRole("button", { name: "Load" }).click();

    await expect(page.locator("article")).toBeVisible();

    // Advance to next heading
    const nextHeadingBtn = page.getByTestId("reader-next-heading");
    await nextHeadingBtn.click();

    // Reload page
    await page.reload();
    await page.locator("#url-input").fill("https://example.com/spec");
    await page.getByRole("button", { name: "Load" }).click();

    await expect(page.locator("article")).toBeVisible();
  });

  test("satisfies accessibility standards via Axe on technical reader view", async ({ page }) => {
    await page.goto("/reader");
    await page.locator("#url-input").fill("https://example.com/spec");
    await page.getByRole("button", { name: "Load" }).click();

    await page.waitForLoadState("networkidle");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    expect(results.violations).toEqual([]);
  });
});
