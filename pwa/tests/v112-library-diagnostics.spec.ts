import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(
  page: Page,
  extraState: Record<string, unknown> = {}
) {
  await page.addInitScript((extra) => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({
        state: { onboardingComplete: true, ...extra },
        version: 11,
      })
    );
  }, extraState);
}

test.describe("v1.1.2 Beta Parity Polish — Library Hygiene & Redacted Diagnostics", () => {
  test("Reader library deduplicates identical re-imports, preserves .md extension, disambiguates modified content, and supports Re-parse", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const fileInput = page.locator("#reader-file-input");
    const mdV1 = [
      "# Beta Architecture Notes",
      "",
      "Warning: JSON is the default integrated release backend.",
      "SQLite transactions require schema migrations.",
    ].join("\n");

    // 1. Initial .md import -> displays .md (never .txt)
    await fileInput.setInputFiles({
      name: "beta-notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(mdV1, "utf-8"),
    });

    const library = page.getByTestId("reader-library");
    const items = page.getByTestId("reader-library-item");
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText(".md");
    await expect(items.first()).not.toContainText(".txt");

    // 2. Identical re-import -> deduplicates (still 1 item)
    await fileInput.setInputFiles({
      name: "beta-notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(mdV1, "utf-8"),
    });
    await expect(items).toHaveCount(1);

    // 3. Modified content with same filename -> preserves both & disambiguates with timestamp
    const mdV2 = [
      "# Beta Architecture Notes",
      "",
      "Updated second revision paragraph for library parity testing.",
    ].join("\n");

    await fileInput.setInputFiles({
      name: "beta-notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(mdV2, "utf-8"),
    });
    await expect(items).toHaveCount(2);
    await expect(library).toContainText(/Beta Architecture Notes \(\d{4}-\d{2}-\d{2}/);
    await expect(items.nth(0)).toContainText(".md");
    await expect(items.nth(1)).toContainText(".md");

    // 4. Re-parse button works cleanly
    const reparseBtn = items.first().getByTestId("reader-library-reparse");
    await expect(reparseBtn).toBeVisible();
    await reparseBtn.click();

    const politeRegion = page.locator('[aria-live="polite"][aria-atomic="true"][role="status"]');
    await expect(politeRegion).toContainText(/Re-parsed/i);

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Settings copies zero-telemetry redacted diagnostic snapshot to clipboard without sensitive user data", async ({
    page,
  }) => {
    await skipOnboarding(page, {
      screenReaderMode: true,
      fontSize: 24,
      lastSession: {
        route: "/reader",
        payload: { url: "https://secret.example.com/private", title: "SECRET_DOC_TITLE" },
        updatedAt: Date.now(),
      },
    });

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            (window as unknown as { __copiedSnapshot?: string }).__copiedSnapshot = text;
          },
        },
        configurable: true,
      });
    });

    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    await page.getByTestId("settings-disclosure-diagnostics").click();
    const copyBtn = page.getByTestId("copy-redacted-diagnostics");
    await expect(copyBtn).toBeVisible();

    const box = await copyBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(48);

    await copyBtn.click();

    await expect(page.getByTestId("redacted-diagnostics-status")).toContainText(
      "Copied redacted diagnostic snapshot to clipboard"
    );
    const politeRegion = page.locator('[aria-live="polite"][aria-atomic="true"][role="status"]');
    await expect(politeRegion).toContainText("Copied redacted diagnostic snapshot to clipboard");

    const copiedText = await page.evaluate(
      () => (window as unknown as { __copiedSnapshot?: string }).__copiedSnapshot ?? ""
    );
    const parsed = JSON.parse(copiedText) as Record<string, unknown>;
    expect(parsed.appVersion).toBe("1.1.2");
    expect(parsed.platformRuntime).toBe("web-pwa");
    expect(parsed.accessibilitySettings).toMatchObject({
      screenReaderMode: true,
      fontSize: 24,
    });
    expect(parsed).toHaveProperty("offlineReadiness");
    expect(parsed).toHaveProperty("hardwareCapabilities");
    expect(copiedText).not.toContain("SECRET_DOC_TITLE");
    expect(copiedText).not.toContain("secret.example.com");

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Settings shows copyable fallback snapshot when clipboard access is blocked", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async () => {
            throw new Error("Clipboard permission denied");
          },
        },
        configurable: true,
      });
    });

    await page.goto("/settings");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("settings-disclosure-diagnostics").click();
    await page.getByTestId("copy-redacted-diagnostics").click();

    const fallback = page.getByTestId("redacted-diagnostics-fallback");
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText('"appVersion": "1.1.2"');

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
  });
});
