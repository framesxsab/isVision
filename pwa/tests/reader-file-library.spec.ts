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

test.describe("Reader Local File Import & Persistent IndexedDB Library", () => {
  test("imports local Markdown file, persists to IndexedDB library, restores position, and rejects unsupported files", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const fileInput = page.locator("#reader-file-input");
    const mdContent = [
      "# Tactile Reading Notes",
      "",
      "First section paragraph about braille.",
      "",
      "## Code Example",
      "```python",
      "def hello():",
      "    print('hi')",
      "```",
    ].join("\n");

    await fileInput.setInputFiles({
      name: "tactile-notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(mdContent, "utf-8"),
    });

    // Document loads and appears in Library
    await expect(page.getByRole("heading", { name: "Tactile Reading Notes" }).first()).toBeVisible();
    const librarySection = page.getByTestId("reader-library");
    await expect(librarySection).toContainText("Tactile Reading Notes");

    // Advance to next heading (section 3 of 4) so position > 0 is persisted in IndexedDB
    await page.getByRole("button", { name: /Next heading/i }).click();
    await expect(librarySection).toContainText("Section 3 of 4");

    // Add a bookmark
    await page.getByTestId("reader-add-bookmark").click();
    await expect(page.getByTestId("reader-bookmarks")).toBeVisible();

    // Axe-core check with imported document, bookmarks, and library rendered
    const loadedAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(loadedAxe.violations).toEqual([]);

    // Reload page and reopen from persistent IndexedDB Library
    await page.reload();
    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("reader-library")).toContainText("Tactile Reading Notes");
    await page.getByRole("button", { name: /Open Tactile Reading Notes at section 3/i }).click();
    await expect(page.getByRole("heading", { name: "Tactile Reading Notes" }).first()).toBeVisible();

    // Reject corrupt file with aria-live="assertive" error
    await fileInput.setInputFiles({
      name: "corrupt.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7", "utf-8"),
    });
    const errorBanner = page.getByTestId("reader-import-error");
    await expect(errorBanner).toBeVisible();
    await expect(errorBanner).toHaveAttribute("aria-live", "assertive");

    const errorAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(errorAxe.violations).toEqual([]);

    // Delete saved document from library
    await page.getByRole("button", { name: /Delete Tactile Reading Notes from library/i }).click();
    await expect(page.getByTestId("reader-library")).toContainText("No saved documents yet");
  });
});
