import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endKioskSessionAndWipe } from "../privacy/kioskSession";
import {
  answerQuestionOfflineFromText,
  askVisionFollowUpQuestion,
  clearVisionQaHistory,
  getVisionQaHistory,
  VISION_QA_NOT_FOUND_MESSAGE,
} from "./visionFollowUpQa";

const RX_SAMPLE = [
  "OAK STREET PHARMACY",
  "LISINOPRIL 10mg TABLET",
  "Rx# RX482910",
  "Take 1 tablet by mouth once daily",
  "Refills: 2 remaining",
  "Expiry: 12/2027",
  "Warning: May cause dizziness when standing quickly.",
].join("\n");

const RECEIPT_SAMPLE = [
  "FRESH VALLEY MARKET",
  "Date: 2026-12-05",
  "Rolled Oats     $4.25",
  "Green Apples    $5.00",
  "Subtotal: $9.25",
  "Tax: $0.75",
  "Total: $10.00",
].join("\n");

describe("visionFollowUpQa — Follow-Up Visual Q&A & Offline OCR Fallback", () => {
  beforeEach(() => {
    clearVisionQaHistory();
  });

  afterEach(() => {
    clearVisionQaHistory();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("answers dosage, expiry, warnings, and Rx queries deterministically offline", () => {
    const dosage = answerQuestionOfflineFromText(RX_SAMPLE, "What is the dosage?");
    expect(dosage.found).toBe(true);
    expect(dosage.answer).toContain("Take 1 tablet by mouth once daily");
    expect(dosage.source).toBe("offline_ocr_qa");

    const expiry = answerQuestionOfflineFromText(RX_SAMPLE, "What is the expiry date?");
    expect(expiry.found).toBe(true);
    expect(expiry.answer).toContain("12/2027");

    const warnings = answerQuestionOfflineFromText(RX_SAMPLE, "Any warnings?");
    expect(warnings.found).toBe(true);
    expect(warnings.answer).toContain("dizziness");
  });

  it("answers receipt total, subtotal, and tax deterministically offline", () => {
    const total = answerQuestionOfflineFromText(RECEIPT_SAMPLE, "What is the total amount?");
    expect(total.found).toBe(true);
    expect(total.answer).toContain("$10.00");

    const tax = answerQuestionOfflineFromText(RECEIPT_SAMPLE, "How much was the tax?");
    expect(tax.found).toBe(true);
    expect(tax.answer).toContain("$0.75");
  });

  it("never fabricates missing fields and states honest not-found fallback", () => {
    const missingTotal = answerQuestionOfflineFromText(RX_SAMPLE, "What is the total amount?");
    expect(missingTotal.found).toBe(false);
    expect(missingTotal.answer).toBe(VISION_QA_NOT_FOUND_MESSAGE);

    const missingExpiry = answerQuestionOfflineFromText(RECEIPT_SAMPLE, "What is the expiry date?");
    expect(missingExpiry.found).toBe(false);
    expect(missingExpiry.answer).toBe(VISION_QA_NOT_FOUND_MESSAGE);

    const missingWarnings = answerQuestionOfflineFromText(RECEIPT_SAMPLE, "Any warnings?");
    expect(missingWarnings.found).toBe(false);
    expect(missingWarnings.answer).toBe(VISION_QA_NOT_FOUND_MESSAGE);
  });

  it("routes to loopback Local VLM when enabled and falls back cleanly to offline OCR Q&A on failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ response: "Take 1 tablet by mouth once daily (verified)." }),
      })
    );

    const vlmTurn = await askVisionFollowUpQuestion({
      question: "What is the dosage?",
      capturedText: RX_SAMPLE,
      localVlmConfig: {
        enabled: true,
        endpoint: "http://127.0.0.1:11434/api/generate",
        model: "qwen2.5vl",
      },
    });

    expect(vlmTurn.source).toBe("local_vlm");
    expect(vlmTurn.answer).toContain("Take 1 tablet by mouth once daily (verified).");

    // Simulate local server unreachable -> automatic fallback to deterministic offline Q&A
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Connection refused")));

    const fallbackTurn = await askVisionFollowUpQuestion({
      question: "What is the expiry date?",
      capturedText: RX_SAMPLE,
      localVlmConfig: {
        enabled: true,
        endpoint: "http://127.0.0.1:11434/api/generate",
        model: "qwen2.5vl",
      },
    });

    expect(fallbackTurn.source).toBe("offline_ocr_qa");
    expect(fallbackTurn.fallbackNotice).toMatch(/Local VLM unavailable/i);
    expect(fallbackTurn.answer).toContain("12/2027");
  });

  it("keeps Q&A history strictly in volatile memory and wipes it on endKioskSessionAndWipe", async () => {
    await askVisionFollowUpQuestion({
      question: "What is the dosage?",
      capturedText: RX_SAMPLE,
    });
    expect(getVisionQaHistory()).toHaveLength(1);

    await endKioskSessionAndWipe();
    expect(getVisionQaHistory()).toHaveLength(0);
  });
});
