import { describe, expect, it } from "vitest";
import {
  formatFilenameForSpeech,
  normalizeForSpeech,
} from "./speechTextNormalizer";
import { mergeOcrLayoutLines } from "../document/ocrLayoutSession";
import type { OcrLineBox } from "../ai/offlineOcrProvider";

describe("normalizeForSpeech", () => {
  it("returns empty string for empty or whitespace-only input", () => {
    expect(normalizeForSpeech("")).toBe("");
    expect(normalizeForSpeech("   \n\t  ")).toBe("");
  });

  it("strips underscores, pipes, tildes, repeated dots/dashes, and isolated noise symbols", () => {
    const raw =
      "patient_lab_summary | total... ---- value ~ 42 ^ * == done";
    const result = normalizeForSpeech(raw);
    expect(result).toBe("patient lab summary total value 42 done");
    expect(result).not.toContain("_");
    expect(result).not.toContain("|");
    expect(result).not.toContain("~");
    expect(result).not.toContain("...");
    expect(result).not.toContain("---");
  });

  it("preserves valid single-letter words like 'a' and 'I' and digits", () => {
    expect(normalizeForSpeech("I take a pill 2 times daily")).toBe(
      "I take a pill 2 times daily"
    );
  });

  it("expands clinical units and prescription labels into natural spoken phrasing", () => {
    expect(normalizeForSpeech("Amoxicillin 500mg")).toBe(
      "Amoxicillin 500 milligrams"
    );
    expect(normalizeForSpeech("Liquid 10ml")).toBe("Liquid 10 milliliters");
    expect(normalizeForSpeech("Vitamin D 250mcg")).toBe(
      "Vitamin D 250 micrograms"
    );
    expect(normalizeForSpeech("Dose 2.5g or 70kg")).toBe(
      "Dose 2.5 grams or 70 kilograms"
    );
    expect(
      normalizeForSpeech("Rx# 8492014 Exp: 11/2027 Qty: 30 DOB: 01/02/1980")
    ).toBe(
      "Prescription number 8492014 Expires: 11/2027 Quantity: 30 Date of birth: 01/02/1980"
    );
  });

  it("collapses broken mid-sentence line wraps while preserving paragraph breaks", () => {
    const raw =
      "Take 1 capsule by mouth\nthree times daily.\n\nWARNING: Take with food\nand water.";
    expect(normalizeForSpeech(raw)).toBe(
      "Take 1 capsule by mouth three times daily.\n\nWARNING: Take with food and water."
    );
  });
});

describe("formatFilenameForSpeech", () => {
  it("strips extensions and replaces underscores/hyphens with spaces", () => {
    expect(formatFilenameForSpeech("discharge_summary_2026-04.brf")).toBe(
      "discharge summary 2026 04"
    );
  });
});

function makeBox(overrides: Partial<OcrLineBox>): OcrLineBox {
  return {
    id: "b",
    blockIndex: 0,
    lineIndex: 0,
    x0: 0.1,
    y0: 0.1,
    x1: 0.3,
    y1: 0.15,
    text: "Word",
    confidence: 90,
    words: [],
    ...overrides,
  };
}

describe("mergeOcrLayoutLines", () => {
  it("groups fragmented same-row boxes left-to-right, sorts top-to-bottom, and drops tiny noise", () => {
    const raw: OcrLineBox[] = [
      // Tiny low-confidence noise box
      makeBox({
        id: "noise",
        x0: 0.01,
        y0: 0.01,
        x1: 0.02,
        y1: 0.02,
        text: "|",
        confidence: 12,
      }),
      // Second line fragments (out of order)
      makeBox({
        id: "l2-b",
        x0: 0.55,
        y0: 0.4,
        x1: 0.85,
        y1: 0.46,
        text: "500mg",
        confidence: 92,
      }),
      makeBox({
        id: "l2-a",
        x0: 0.1,
        y0: 0.405,
        x1: 0.5,
        y1: 0.465,
        text: "Amoxicillin",
        confidence: 94,
      }),
      // First line
      makeBox({
        id: "l1",
        x0: 0.1,
        y0: 0.1,
        x1: 0.8,
        y1: 0.18,
        text: "Rx# 8492014",
        confidence: 95,
      }),
    ];

    const merged = mergeOcrLayoutLines(raw);
    expect(merged).toHaveLength(2);
    expect(merged[0]!.text).toBe("Prescription number 8492014");
    expect(merged[1]!.text).toBe("Amoxicillin 500 milligrams");
    expect(merged[1]!.x0).toBe(0.1);
    expect(merged[1]!.x1).toBe(0.85);
  });
});
