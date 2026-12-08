import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import * as fs from "node:fs/promises";
import * as path from "node:path";

const RX_OCR_DESCRIPTION =
  "WALGREENS PHARMACY\nLISINOPRIL 10 MG TABLET\nRx# RX482910\nTake 1 tablet by mouth once daily";

const TINY_JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({ state: { onboardingComplete: true }, version: 10 })
    );
  });
}

test.describe("v0.11.0 Personal Recognition Vault, Reconnect Hub & Encrypted Backup", () => {
  test("preserves 4-item primary nav with /vault inside Advanced disclosure and links cleanly from Settings", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const mainNav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(mainNav.locator('[data-primary-nav-item="true"]')).toHaveCount(4);

    const disclosureBtn = mainNav.getByRole("button", { name: /Advanced \/ Developer/i });
    await disclosureBtn.click();
    await expect(page.locator("#advanced-nav-panel")).toContainText("Personal Vault");

    await page.getByTestId("settings-open-vault-btn").click();
    await expect(page).toHaveURL(/\/vault$/);
    await expect(page.getByRole("heading", { name: "Personal Vault" })).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("saves known item in Vault, matches it on AI Vision OCR results, and quick-saves a new item with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/vault");
    await page.waitForLoadState("networkidle");

    await page.getByTestId("vault-item-label-input").fill("Evening Blood Pressure Tablet");
    await page.getByTestId("vault-item-note-input").fill("Take 1 tablet after dinner");
    await page.getByTestId("vault-item-codes-input").fill("RX482910");
    await page.getByTestId("vault-item-keywords-input").fill("Lisinopril 10mg");
    await page.getByTestId("vault-save-item-btn").click();

    await expect(page.getByTestId("vault-items-list")).toContainText(
      "Evening Blood Pressure Tablet"
    );

    await page.route("**/api/vision/describe", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ description: RX_OCR_DESCRIPTION }),
      });
    });

    await page.goto("/ai-vision");
    await page.locator('input[type="file"]').setInputFiles({
      name: "bottle.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(TINY_JPEG_BASE64, "base64"),
    });

    const matchBanner = page.getByTestId("vision-vault-match-banner");
    await expect(matchBanner).toBeVisible();
    await expect(matchBanner).toContainText("Evening Blood Pressure Tablet");
    await expect(matchBanner).toContainText("Take 1 tablet after dinner");

    await page.getByTestId("vision-save-to-vault-btn").click();
    await expect(page.getByTestId("vision-quick-save-vault")).toBeVisible();
    await page.getByTestId("vision-vault-label-input").fill("Secondary Bottle Check");
    await page.getByTestId("vision-vault-note-input").fill("Verified with pharmacist");
    await page.getByTestId("vision-vault-confirm-save").click();
    await expect(page.getByTestId("vision-vault-save-feedback")).toContainText(
      "Secondary Bottle Check"
    );

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("logs reconnect contacts, daily routines, encrypted backup export/reject/restore, and Kiosk isolation with 0 axe-core violations", async ({
    page,
  }, testInfo) => {
    await skipOnboarding(page);
    await page.goto("/vault");
    await page.waitForLoadState("networkidle");

    // 1. Add a Known Item + Reconnect Contact + Daily Routine
    await page.getByTestId("vault-item-label-input").fill("House Spare Key Tag");
    await page.getByTestId("vault-item-note-input").fill("Front door spare key");
    await page.getByTestId("vault-save-item-btn").click();
    await expect(page.getByTestId("vault-items-list")).toContainText("House Spare Key Tag");

    await page.getByTestId("vault-tab-contacts").click();
    await page.getByTestId("vault-contact-name-input").fill("Aunt Maya");
    await page.getByTestId("vault-contact-relation-input").fill("Family");
    await page.getByTestId("vault-contact-value-input").fill("maya@example.com");
    await page.getByTestId("vault-save-contact-btn").click();
    await expect(page.getByTestId("vault-due-reconnects")).toContainText("Aunt Maya");

    await page.getByTestId("vault-tab-routines").click();
    await page.getByTestId("vault-routine-title-input").fill("Braille Refresh Check-in");
    await page.getByTestId("vault-save-routine-btn").click();
    await expect(page.getByTestId("vault-routines-list")).toContainText(
      "Braille Refresh Check-in"
    );

    // 2. Export encrypted backup (.isv-vault.json)
    await page.getByTestId("vault-export-passphrase").fill("vault-pass-2026");
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("vault-export-btn").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain(".isv-vault.json");
    const backupPath = path.join(testInfo.outputDir, download.suggestedFilename());
    await download.saveAs(backupPath);
    const savedRaw = await fs.readFile(backupPath, "utf-8");
    expect(savedRaw).toContain('"PBKDF2-SHA256"');
    expect(savedRaw).toContain('"iterations": 600000');

    // 3. Wrong passphrase restore preserves current data & displays error
    await page.getByTestId("vault-restore-file").setInputFiles(backupPath);
    await page.getByTestId("vault-restore-passphrase").fill("wrong-pass");
    await page.getByTestId("vault-restore-btn").click();
    await expect(page.getByTestId("vault-backup-error")).toBeVisible();
    await expect(page.getByTestId("vault-routines-list")).toContainText(
      "Braille Refresh Check-in"
    );

    // 4. Wipe live vault, then restore cleanly with correct passphrase
    await page.getByTestId("vault-clear-all-btn").click();
    await expect(page.getByTestId("vault-routines-list")).toHaveCount(0);

    await page.getByTestId("vault-restore-passphrase").fill("vault-pass-2026");
    await page.getByTestId("vault-restore-btn").click();
    await expect(page.getByTestId("vault-backup-status")).toContainText(
      "Restored encrypted backup"
    );
    await expect(page.getByTestId("vault-routines-list")).toContainText(
      "Braille Refresh Check-in"
    );

    // 5. Clinic Kiosk Mode enforcement & Alt+Shift+W wipe on /vault
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("kiosk-mode-switch").click({ force: true });
    await page.getByTestId("settings-open-vault-btn").click();

    await expect(page.getByTestId("vault-kiosk-notice")).toBeVisible();
    await page.getByTestId("vault-item-label-input").fill("Ephemeral Clinic Vial");
    await page.getByTestId("vault-save-item-btn").click();
    await expect(page.getByTestId("vault-items-list")).toContainText(
      "Ephemeral Clinic Vial"
    );

    await page.keyboard.press("Alt+Shift+W");
    await expect(page.getByTestId("vault-items-list")).toHaveCount(0);

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
