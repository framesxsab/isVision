import { describe, expect, it } from "vitest";
import { createDocumentFromText } from "./AccessibleDocument";
import {
  extractHighStakesFromDocument,
  extractHighStakesSummary,
  formatStructuredSummaryPlainText,
  prependKeyHighlightsToDocument,
  stripKeyHighlightsFromDocument,
  structuredSummaryToUnicodeBraille,
} from "./structuredExtractors";
import { formatBrf } from "../../modules/tactile-output/brfExporter";

describe("structuredExtractors — High-Stakes Medication, Clinical & Receipt Extractors", () => {
  it("extracts medication name, strength, dosage, expiry, Rx#, refills, warnings, and pharmacist safety banner", () => {
    const labelText = [
      "COMMUNITY CARE PHARMACY",
      "Rx #8492014",
      "Amoxicillin 500 mg Capsules",
      "Take 1 capsule by mouth three times daily for 10 days.",
      "Exp: 11/2027",
      "Refills: 2 remaining",
      "WARNING: Take with food. Complete full course.",
    ].join("\n");

    const res = extractHighStakesSummary(labelText);

    expect(res.kind).toBe("medication");
    expect(res.medication?.medicationName).toContain("Amoxicillin");
    expect(res.medication?.strength).toBe("500 mg");
    expect(res.medication?.dosageInstructions[0]).toContain("Take 1 capsule");
    expect(res.medication?.expiryDate).toBe("11/2027");
    expect(res.medication?.rxNumber).toBe("8492014");
    expect(res.medication?.refills).toContain("2 remaining");
    expect(res.medication?.warnings[0]).toContain("WARNING:");
    expect(res.safetyBanner).toMatch(/pharmacist or caregiver/i);
    expect(res.lowConfidenceWarning).toBeUndefined();
    expect(res.highlights[0]?.flag).toBe("warning");
  });

  it("attaches an explicit low-confidence pharmacist verification warning when OCR confidence < 80", () => {
    const res = extractHighStakesSummary(
      "Rx #55210\nLisinopril 10 mg Tablets\nTake 1 tablet by mouth once daily.",
      { ocrConfidence: 58 }
    );

    expect(res.kind).toBe("medication");
    expect(res.lowConfidenceWarning).toContain("58%");
    expect(res.lowConfidenceWarning).toMatch(/pharmacist or caregiver/i);
    expect(res.safetyBanner).toMatch(/pharmacist or caregiver/i);
  });

  it("extracts clinical lab rows, detects explicit and numeric out-of-range flags, and captures follow-up dates", () => {
    const labText = [
      "OUTPATIENT LAB SUMMARY",
      "| Test | Result | Unit | Ref | Flag |",
      "| --- | --- | --- | --- | --- |",
      "| Hemoglobin A1c | 7.8 | % | 4.0-5.6 | HIGH |",
      "| Potassium | 3.1 | mmol/L | 3.5-5.1 | |",
      "| Sodium | 140 | mmol/L | 136-145 | NORMAL |",
      "Follow-up appointment scheduled for 2026-12-18 with Dr. Patel.",
    ].join("\n");

    const res = extractHighStakesSummary(labText);

    expect(res.kind).toBe("clinical_lab");
    expect(res.clinicalLab?.rows).toHaveLength(3);
    expect(res.clinicalLab?.outOfRangeRows.map((r) => r.testName)).toEqual([
      "Hemoglobin A1c",
      "Potassium",
    ]);
    expect(res.clinicalLab?.followUpDates).toHaveLength(1);
    expect(res.clinicalLab?.followUpDates[0]).toContain("2026-12-18");
    expect(res.highlights[0]?.flag).toBe("out_of_range");
    expect(res.safetyBanner).toMatch(/clinician or care team/i);
  });

  it("extracts inline colon-formatted clinical lab rows", () => {
    const inlineLab = [
      "LDL Cholesterol: 148 mg/dL (Ref: 0-99) HIGH",
      "HDL Cholesterol: 55 mg/dL (Ref: 40-90) NORMAL",
    ].join("\n");

    const res = extractHighStakesSummary(inlineLab);
    expect(res.kind).toBe("clinical_lab");
    expect(res.clinicalLab?.outOfRangeRows).toHaveLength(1);
    expect(res.clinicalLab?.outOfRangeRows[0]?.testName).toBe("LDL Cholesterol");
  });

  it("extracts receipt/invoice merchant, date, line items, subtotal, tax, and total", () => {
    const receiptText = [
      "GREEN GROCER MARKET",
      "Date: 12/05/2026",
      "Organic Oats 32oz    $4.99",
      "Almond Milk          $3.49",
      "Subtotal:            $8.48",
      "Tax:                 $0.68",
      "Total:               $9.16",
    ].join("\n");

    const res = extractHighStakesSummary(receiptText);

    expect(res.kind).toBe("receipt");
    expect(res.receipt?.merchant).toBe("GREEN GROCER MARKET");
    expect(res.receipt?.date).toBe("12/05/2026");
    expect(res.receipt?.lineItems).toHaveLength(2);
    expect(res.receipt?.subtotal).toBe("$8.48");
    expect(res.receipt?.tax).toBe("$0.68");
    expect(res.receipt?.total).toBe("$9.16");
  });

  it("returns kind 'none' safely on empty, nullish-like, non-clinical prose, or software benchmark tables", () => {
    expect(extractHighStakesSummary("").kind).toBe("none");
    expect(extractHighStakesSummary("   \n\t  ").kind).toBe("none");
    expect(extractHighStakesSummary("!!!@@@###").kind).toBe("none");
    expect(
      extractHighStakesSummary(
        "The quick brown fox jumps over the lazy dog in the park."
      ).kind
    ).toBe("none");
    expect(
      extractHighStakesSummary(
        "| Input Size | Runtime | Memory |\n| Small | 12ms | 4MB |\n| Large | 180ms | 32MB |"
      ).kind
    ).toBe("none");
  });

  it("prepends priority Key Highlights to AccessibleDocument idempotently and strips cleanly", () => {
    const raw =
      "Rx #99102\nMetformin 500 mg Tablets\nTake 1 tablet by mouth twice daily.\nExp: 05/2028";
    const doc = createDocumentFromText(raw, {
      title: "Pharmacy Label",
      sourceType: "file",
    });

    const extraction = extractHighStakesFromDocument(doc);
    expect(extraction.kind).toBe("medication");

    const withHighlights = prependKeyHighlightsToDocument(doc, extraction);
    expect(withHighlights.blocks[0]?.type).toBe("warning");
    expect(withHighlights.blocks[1]?.type).toBe("heading");
    expect(withHighlights.blocks[1]?.text).toContain("Key Highlights:");
    expect(withHighlights.blocks[2]?.type).toBe("list");
    expect(withHighlights.blocks.length).toBe(doc.blocks.length + 3);

    // Idempotent second call
    const twice = prependKeyHighlightsToDocument(withHighlights, extraction);
    expect(twice.blocks.length).toBe(withHighlights.blocks.length);

    // Strip restores original block count
    const stripped = stripKeyHighlightsFromDocument(withHighlights);
    expect(stripped.blocks.length).toBe(doc.blocks.length);
  });

  it("formats plain-text summary and translates cleanly to NABCC .brf", () => {
    const extraction = extractHighStakesSummary(
      "Rx #12345\nIbuprofen 200 mg\nTake 1 tablet every 6 hours."
    );
    const plain = formatStructuredSummaryPlainText(extraction);
    expect(plain).toContain("KEY HIGHLIGHTS: PRESCRIPTION & MEDICATION LABEL");
    expect(plain).toContain("SAFETY NOTE:");

    const unicodeBraille = structuredSummaryToUnicodeBraille(extraction);
    expect(unicodeBraille.length).toBeGreaterThan(10);
    const brf = formatBrf(unicodeBraille, { lineWidth: 40 });
    expect(brf).toContain("\r\n");
    expect(brf.length).toBeGreaterThan(10);
  });

  it("does NOT misclassify technical Markdown handoff documents with Warning/SQLite/JSON bullets as medication", () => {
    const technicalHandoff = [
      "# HyperSABMemory_Gemini_Knowledge_Handoff",
      "",
      "## Architecture & Storage",
      "- Warning: JSON is the default integrated release backend for local snapshots.",
      "- Warning: SQLite foundation requires explicit schema migrations before transactions.",
      "- Do not apply schema changes without checking the API commit history.",
      "- Take 100% offline backups using Script: backup.py before running benchmarks.",
      "",
      "```typescript",
      "export async function runTransaction(schemaVersion: number) {",
      "  return { ok: true, schemaVersion };",
      "}",
      "```",
    ].join("\n");

    expect(extractHighStakesSummary(technicalHandoff).kind).toBe("none");

    const doc = createDocumentFromText(technicalHandoff, {
      title: "HyperSABMemory_Gemini_Knowledge_Handoff",
      sourceType: "file",
    });
    expect(extractHighStakesFromDocument(doc).kind).toBe("none");
  });

  it("caps prepended warning lines to 3 items in Key Highlights while preserving clinical fields", () => {
    const labelWithManyWarnings = [
      "COMMUNITY CARE PHARMACY",
      "Rx #8492014",
      "Amoxicillin 500 mg Capsules",
      "Take 1 capsule by mouth three times daily for 10 days.",
      "Exp: 11/2027",
      "WARNING: Take with food.",
      "WARNING: Complete full course.",
      "WARNING: May cause mild stomach upset.",
      "WARNING: Avoid alcohol during treatment.",
      "WARNING: Keep out of reach of children.",
    ].join("\n\n");

    const doc = createDocumentFromText(labelWithManyWarnings, {
      title: "Amoxicillin Label",
      sourceType: "file",
    });
    const extraction = extractHighStakesFromDocument(doc);
    expect(extraction.kind).toBe("medication");
    expect(extraction.medication?.warnings).toHaveLength(5);

    const pinned = prependKeyHighlightsToDocument(doc, extraction);
    const listBlock = pinned.blocks.find((b) => b.type === "list" && b.metadata?.highStakesHighlights);
    const items = listBlock?.structure?.items ?? [];
    const warningItems = items.filter((item) => item.startsWith("Warning:"));
    expect(warningItems).toHaveLength(3);
    expect(items).toContain("+2 more warnings in document");
    expect(items.some((item) => item.startsWith("Strength:"))).toBe(true);
  });
});
