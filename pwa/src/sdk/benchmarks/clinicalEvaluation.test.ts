/**
 * Synthetic Clinical & Accessibility Evaluation Benchmark Suite (`Phase D.4a`).
 *
 * Evaluates `structuredExtractors` and the SDK `clinicDischargeSummaryPlugin`
 * across synthetic prescription labels, clinical lab tables, receipts, discharge
 * summaries, and malformed/noisy OCR stress cases.
 */

import { describe, expect, it } from "vitest";
import { extractHighStakesSummary } from "../../core/document/structuredExtractors";
import { createPluginRegistry } from "../pluginRegistry";
import { clinicDischargeSummaryPlugin } from "../examples/clinicDischargeSummaryPlugin";
import {
  CLINICAL_EXTRACTOR_FIXTURES,
  DISCHARGE_SUMMARY_FIXTURES,
} from "./clinicalFixtures";

describe("Clinical & Accessibility Evaluation Benchmark Suite", () => {
  it("runs all 18 synthetic clinical/extractor/stress fixtures accurately without exceptions", async () => {
    const registry = createPluginRegistry({ registerBuiltins: true });

    let kindCorrect = 0;
    let rxFieldChecksTotal = 0;
    let rxFieldChecksPassed = 0;
    let safetyBannerExpected = 0;
    let safetyBannerPresent = 0;
    let lowConfExpected = 0;
    let lowConfPresent = 0;
    let labExpected = 0;
    let labPassed = 0;
    let receiptExpected = 0;
    let receiptPassed = 0;
    let malformedSafe = 0;

    for (const fixture of CLINICAL_EXTRACTOR_FIXTURES) {
      const result = extractHighStakesSummary(fixture.text, {
        ocrConfidence: fixture.ocrConfidence,
      });

      if (result.kind === fixture.expectedKind) {
        kindCorrect += 1;
      }

      if (fixture.expectSafetyBanner) {
        safetyBannerExpected += 1;
        if (result.safetyBanner && result.safetyBanner.trim().length > 0) {
          safetyBannerPresent += 1;
        }
      }

      if (fixture.expectLowConfidenceWarning) {
        lowConfExpected += 1;
        if (result.lowConfidenceWarning && result.lowConfidenceWarning.trim().length > 0) {
          lowConfPresent += 1;
        }
      }

      if (fixture.category === "prescription") {
        if (fixture.expectMedicationStrength) {
          rxFieldChecksTotal += 1;
          if (result.medication?.strength) rxFieldChecksPassed += 1;
        }
        if (fixture.expectRxNumber) {
          rxFieldChecksTotal += 1;
          if (result.medication?.rxNumber) rxFieldChecksPassed += 1;
        }
        if (fixture.expectExpiryDate) {
          rxFieldChecksTotal += 1;
          if (result.medication?.expiryDate) rxFieldChecksPassed += 1;
        }
      }

      if (fixture.category === "clinical_lab") {
        labExpected += 1;
        const outCount = result.clinicalLab?.outOfRangeRows.length ?? 0;
        const hasFollowUp =
          !fixture.expectFollowUpDate ||
          (result.clinicalLab?.followUpDates.length ?? 0) > 0;
        if (
          outCount >= (fixture.expectOutOfRangeCountMin ?? 0) &&
          hasFollowUp &&
          (result.clinicalLab?.rows.length ?? 0) >= 2
        ) {
          labPassed += 1;
        }
      }

      if (fixture.category === "receipt") {
        receiptExpected += 1;
        if (!fixture.expectReceiptTotal || Boolean(result.receipt?.total)) {
          receiptPassed += 1;
        }
      }

      if (fixture.category === "malformed") {
        if (result.kind === "none") {
          malformedSafe += 1;
        }
      }
    }

    let dischargePassed = 0;
    for (const fixture of DISCHARGE_SUMMARY_FIXTURES) {
      expect(
        clinicDischargeSummaryPlugin.canParse({ text: fixture.text })
      ).toBe(true);

      const execResult = await registry.runDocumentParser(
        clinicDischargeSummaryPlugin.id,
        { text: fixture.text }
      );
      expect(execResult.ok).toBe(true);
      const doc = execResult.data!;
      const warningCount = doc.blocks.filter((b) => b.type === "warning").length;
      const listBlocks = doc.blocks.filter((b) => b.type === "list");

      expect(warningCount).toBeGreaterThanOrEqual(fixture.expectedMinWarnings);
      expect(listBlocks.length).toBeGreaterThanOrEqual(2);
      dischargePassed += 1;
    }

    const totalFixtures =
      CLINICAL_EXTRACTOR_FIXTURES.length + DISCHARGE_SUMMARY_FIXTURES.length;
    const rxAccuracyPct =
      rxFieldChecksTotal > 0
        ? (rxFieldChecksPassed / rxFieldChecksTotal) * 100
        : 100;
    const kindAccuracyPct =
      (kindCorrect / CLINICAL_EXTRACTOR_FIXTURES.length) * 100;

    console.log(
      [
        "=== isVision Clinical & Accessibility Benchmark Metrics ===",
        `Total Fixtures Evaluated: ${totalFixtures}`,
        `Document Kind Classification Accuracy: ${kindCorrect}/${CLINICAL_EXTRACTOR_FIXTURES.length} (${kindAccuracyPct.toFixed(1)}%)`,
        `Prescription Field Accuracy (Strength/Rx/Expiry): ${rxFieldChecksPassed}/${rxFieldChecksTotal} (${rxAccuracyPct.toFixed(1)}%)`,
        `Safety Verification Banners Present: ${safetyBannerPresent}/${safetyBannerExpected}`,
        `Low-Confidence Pharmacist Warnings: ${lowConfPresent}/${lowConfExpected}`,
        `Clinical Lab Tables & Out-of-Range Passed: ${labPassed}/${labExpected}`,
        `Receipts & Invoices Passed: ${receiptPassed}/${receiptExpected}`,
        `Discharge Summary SDK Plugin Passed: ${dischargePassed}/${DISCHARGE_SUMMARY_FIXTURES.length}`,
        `Malformed Inputs Safely Ignored: ${malformedSafe}/3`,
        "=============================================================",
      ].join("\n")
    );

    expect(kindAccuracyPct).toBe(100);
    expect(rxAccuracyPct).toBeGreaterThanOrEqual(90);
    expect(safetyBannerPresent).toBe(safetyBannerExpected);
    expect(lowConfPresent).toBe(lowConfExpected);
    expect(labPassed).toBe(labExpected);
    expect(receiptPassed).toBe(receiptExpected);
    expect(malformedSafe).toBe(3);
    expect(dischargePassed).toBe(DISCHARGE_SUMMARY_FIXTURES.length);
  });
});
