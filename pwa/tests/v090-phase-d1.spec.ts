import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem("isvisible-settings")) {
      localStorage.setItem(
        "isvisible-settings",
        JSON.stringify({ state: { onboardingComplete: true }, version: 10 })
      );
    }
  });
}

test.describe("v0.9.0 Phase D.1 — Touch-to-Explore, High-Stakes Extractors & Clinic Kiosk Mode", () => {
  test("Touch-to-Explore on captured OCR layout supports pointer hover, 2D arrow-key navigation, and 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/touch-explorer");
    await page.waitForLoadState("networkidle");

    // Switch to Captured Document Layout mode and load the sample prescription layout
    await page.getByTestId("touch-mode-document").click();
    await page.getByTestId("load-sample-ocr-layout").click();

    const surface = page.getByTestId("ocr-touch-surface");
    await expect(surface).toBeVisible();

    // Pointer press over region 3 ("Amoxicillin 500 mg Capsules" -> spoken as "milligrams")
    await page.getByTestId("ocr-region-3").click();
    await expect(page.getByTestId("ocr-explorer-status")).toContainText(
      "Amoxicillin 500 milligrams Capsules"
    );

    // Keyboard navigation parity: focus region and navigate via Arrow keys
    await surface.focus();
    await page.keyboard.press("Home");
    await expect(page.getByTestId("ocr-explorer-status")).toContainText(
      "COMMUNITY CARE PHARMACY"
    );

    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("ocr-explorer-status")).toContainText(
      "Prescription number 8492014"
    );

    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("ocr-explorer-status")).toContainText(
      "Expires: 11/2027"
    );

    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("ocr-explorer-status")).toContainText(
      "Prescription number 8492014"
    );

    await page.keyboard.press("End");
    await expect(page.getByTestId("ocr-explorer-status")).toContainText(
      "WARNING: Take with food"
    );

    const politeRegion = page.locator(
      '[aria-live="polite"][aria-atomic="true"][role="status"]'
    );
    await expect(politeRegion).toContainText(/WARNING: Take with food/i);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("High-Stakes Prescription extractor prepends Key Highlights, safety banner, and export controls in Reader with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const rxContent = [
      "COMMUNITY CARE PHARMACY",
      "Rx #8492014",
      "Amoxicillin 500 mg Capsules",
      "Take 1 capsule by mouth three times daily for 10 days.",
      "Exp: 11/2027",
      "Refills: 2 remaining",
      "WARNING: Take with food. Complete full course.",
    ].join("\n");

    await page.locator("#reader-file-input").setInputFiles({
      name: "prescription-label.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(rxContent, "utf-8"),
    });

    await expect(page.getByTestId("high-stakes-safety-banner")).toContainText(
      /pharmacist or caregiver/i
    );
    await expect(page.getByTestId("high-stakes-highlights")).toContainText(
      "Amoxicillin 500 mg Capsules"
    );
    await expect(page.getByTestId("export-summary-brf")).toBeVisible();
    await expect(page.getByTestId("export-summary-txt")).toBeVisible();

    // Key Highlights heading is prepended to the AccessibleDocument body
    await expect(page.locator("article")).toContainText(
      "Key Highlights: Prescription & Medication Label"
    );

    // Toggle summary closed and back open
    const toggle = page.getByTestId("clinical-summary-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("Shared / Clinic Kiosk Mode enforces privacy defaults, skips IndexedDB writes, and wipes session via Alt+Shift+W with 0 axe-core violations", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const kioskSwitch = page.getByTestId("kiosk-mode-switch");
    await expect(kioskSwitch).toHaveAttribute("aria-checked", "false");
    await kioskSwitch.click({ force: true });
    await expect(kioskSwitch).toHaveAttribute("aria-checked", "true");

    // Automatically enabled Screen Reader Mode and Offline OCR Only
    const srSwitch = page.getByRole("switch", { name: /Screen Reader Mode/i });
    await expect(srSwitch).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("kiosk-session-bar")).toBeVisible();

    const storedSettings = await page.evaluate(() => {
      const raw = localStorage.getItem("isvisible-settings");
      return raw ? JSON.parse(raw) : null;
    });
    expect(storedSettings?.state?.kioskMode).toBe(true);
    expect(storedSettings?.state?.screenReaderMode).toBe(true);
    expect(storedSettings?.state?.offlineOcrOnly).toBe(true);

    const settingsAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(settingsAxe.violations).toEqual([]);

    // Navigate to Reader, import a file, verify 0 IndexedDB rows are written, then Alt+Shift+W wipe
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("reader-kiosk-ephemeral-badge")).toBeVisible();

    await page.locator("#reader-file-input").setInputFiles({
      name: "clinic-visit.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "OUTPATIENT LAB SUMMARY\nHemoglobin A1c: 7.8 % (Ref: 4.0-5.6) HIGH\nFollow-up appointment: 2026-12-20",
        "utf-8"
      ),
    });

    await expect(page.locator("article")).toContainText("Hemoglobin A1c");

    // Verify IndexedDB store remains completely empty in Clinic Kiosk Mode
    const idbCount = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const req = indexedDB.open("isvision-reader-library", 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("documents")) {
              db.createObjectStore("documents", { keyPath: "id" });
            }
          };
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("documents")) {
              db.close();
              resolve(0);
              return;
            }
            const tx = db.transaction("documents", "readonly");
            const countReq = tx.objectStore("documents").count();
            countReq.onsuccess = () => {
              db.close();
              resolve(countReq.result);
            };
            countReq.onerror = () => {
              db.close();
              resolve(0);
            };
          };
          req.onerror = () => resolve(0);
        })
    );
    expect(idbCount).toBe(0);

    // Wipe session using global shortcut Alt+Shift+W
    await page.locator("body").focus();
    await page.keyboard.press("Alt+Shift+W");

    const politeRegion = page.locator(
      '[aria-live="polite"][aria-atomic="true"][role="status"]'
    );
    await expect(politeRegion).toContainText(/Clinic session ended/i);
    await expect(page.locator("article")).toHaveCount(0);
    await expect(page.getByTestId("reader-library-item")).toHaveCount(0);

    const readerAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(readerAxe.violations).toEqual([]);
  });
});
