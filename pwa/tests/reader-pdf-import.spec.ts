import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({ state: { onboardingComplete: true }, version: 9 })
    );
  });
}

function buildMinimalTextPdf(text: string): Uint8Array {
  const escaped = text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
  const streamBody = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${streamBody.length} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

test.describe("Reader Local PDF Import", () => {
  test("accepts .pdf files, parses text locally into AccessibleDocument, persists in Library, and passes axe-core", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const fileInput = page.locator("#reader-file-input");
    const acceptAttr = await fileInput.getAttribute("accept");
    expect(acceptAttr).toContain(".pdf");

    const samplePdf = buildMinimalTextPdf(
      "Accessible PDF Sample Text for Blind Readers"
    );

    await fileInput.setInputFiles({
      name: "accessible-guide.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(samplePdf),
    });

    // Extracted PDF text appears in Reader and Library
    await expect(page.locator("article")).toContainText(
      "Accessible PDF Sample Text for Blind Readers",
      { timeout: 15_000 }
    );
    await expect(page.getByTestId("reader-library")).toContainText("accessible-guide");
    await expect(page.getByTestId("reader-pdf-untagged-notice")).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});
