/**
 * Follow-Up Visual Q&A (`Phase D.4b`).
 *
 * Allows blind and visually impaired users to ask targeted follow-up questions
 * ("What is the expiry date?", "What is the dosage?", "What is the total amount?",
 * "Any warnings?", or free-form questions) about a captured image or OCR text:
 * - Routes to the Loopback-Only Local VLM plugin (`builtin.local-vlm-bridge`)
 *   when enabled and reachable.
 * - Automatically falls back to deterministic 100% offline OCR Q&A powered by
 *   `structuredExtractors` and grounded line matching when Local VLM is off or
 *   unreachable.
 * - Never fabricates answers: explicitly responds with
 *   `VISION_QA_NOT_FOUND_MESSAGE` when requested information is absent.
 * - Stores Q&A turns strictly in volatile memory and wipes cleanly via
 *   `clearVisionQaHistory()` (wired into Clinic Kiosk `endKioskSessionAndWipe`).
 */

import { extractHighStakesSummary } from "../document/structuredExtractors";
import type { LocalVlmConfig } from "./localVlmPlugin";

export const VISION_QA_QUICK_QUESTIONS = [
  "What is the expiry date?",
  "What is the dosage?",
  "What is the total amount?",
  "Any warnings?",
] as const;

export const VISION_QA_NOT_FOUND_MESSAGE =
  "Not found in the captured text; verify with a caregiver or pharmacist.";

export interface VisionQaTurn {
  id: string;
  question: string;
  answer: string;
  source: "local_vlm" | "offline_ocr_qa";
  sourceLabel: string;
  found: boolean;
  fallbackNotice?: string;
  timestamp: number;
}

const MAX_QA_HISTORY = 20;
let volatileQaHistory: VisionQaTurn[] = [];
const listeners = new Set<() => void>();

function notifyQaListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getVisionQaHistory(): readonly VisionQaTurn[] {
  return volatileQaHistory;
}

export function clearVisionQaHistory(): void {
  if (volatileQaHistory.length === 0) return;
  volatileQaHistory = [];
  notifyQaListeners();
}

export function subscribeVisionQaHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function appendQaTurn(turn: VisionQaTurn): void {
  volatileQaHistory = [...volatileQaHistory, turn].slice(-MAX_QA_HISTORY);
  notifyQaListeners();
}

function makeTurnId(): string {
  return `qa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const STOPWORDS = new Set([
  "what",
  "is",
  "the",
  "are",
  "any",
  "there",
  "this",
  "that",
  "for",
  "with",
  "about",
  "does",
  "say",
  "tell",
  "me",
  "please",
  "can",
  "you",
  "how",
  "much",
  "many",
  "when",
  "where",
  "which",
  "who",
  "from",
  "on",
  "in",
  "at",
  "of",
  "to",
  "a",
  "an",
  "and",
  "or",
]);

function withLowConfidenceReminder(
  answer: string,
  ocrConfidence?: number
): string {
  if (
    typeof ocrConfidence === "number" &&
    Number.isFinite(ocrConfidence) &&
    ocrConfidence < 80
  ) {
    return `${answer} (Low OCR confidence: verify directly or with a caregiver/pharmacist.)`;
  }
  return answer;
}

/**
 * Deterministically answer a follow-up question from captured OCR text without
 * any network calls or generative fabrication.
 */
export function answerQuestionOfflineFromText(
  capturedText: string,
  question: string,
  options?: { ocrConfidence?: number }
): Omit<VisionQaTurn, "id" | "timestamp"> {
  const cleanText = (capturedText ?? "").trim();
  const cleanQuestion = (question ?? "").trim();

  const notFound = (): Omit<VisionQaTurn, "id" | "timestamp"> => ({
    question: cleanQuestion,
    answer: VISION_QA_NOT_FOUND_MESSAGE,
    source: "offline_ocr_qa",
    sourceLabel: "Offline OCR Q&A",
    found: false,
  });

  if (!cleanText || !cleanQuestion) {
    return notFound();
  }

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const qLower = cleanQuestion.toLowerCase();
  const extraction = extractHighStakesSummary(cleanText, {
    ocrConfidence: options?.ocrConfidence,
  });

  // 1. Expiry / discard / use-by date intent
  if (/\b(expir|expiry|expires|expiration|discard|use\s+by|best\s+before)\b/i.test(qLower)) {
    const exp = extraction.medication?.expiryDate;
    if (exp) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(
          `Expiry / discard date: ${exp}.`,
          options?.ocrConfidence
        ),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    const expLine = lines.find((l) =>
      /\b(?:exp(?:iry|ires|iration)?|discard(?:\s+after|\s+by)?|use\s+by|best\s+before)\b/i.test(
        l
      )
    );
    if (expLine) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(expLine, options?.ocrConfidence),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    return notFound();
  }

  // 2. Dosage / strength / how to take intent
  if (
    !/\b(total|amount\s+due|balance\s+due|grand\s+total|cost|price|subtotal|tax)\b/i.test(
      qLower
    ) &&
    /\b(dosage|dose|how\s+much|how\s+often|directions|instructions|strength|mg|mcg|take|tablet|puff|drop)\b/i.test(
      qLower
    )
  ) {
    const med = extraction.medication;
    if (med && (med.dosageInstructions.length > 0 || med.strength)) {
      const parts: string[] = [];
      if (med.medicationName) parts.push(`Medication: ${med.medicationName}`);
      else if (med.strength) parts.push(`Strength: ${med.strength}`);
      if (med.dosageInstructions.length > 0) {
        parts.push(`Directions: ${med.dosageInstructions.join(" ")}`);
      }
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(parts.join(". "), options?.ocrConfidence),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    const dosageLine = lines.find((l) =>
      /\b(take|apply|inhale|instill|inject|chew|dissolve|swallow|by mouth|orally|once daily|twice daily|three times daily|every\s+\d+\s+hours?|at bedtime)\b/i.test(
        l
      )
    );
    if (dosageLine) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(dosageLine, options?.ocrConfidence),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    return notFound();
  }

  // 3. Receipt / invoice total, subtotal, tax intent
  if (/\b(total|amount\s+due|balance\s+due|grand\s+total|cost|price|subtotal|tax)\b/i.test(qLower)) {
    const rec = extraction.receipt;
    if (/\bsubtotal\b/i.test(qLower)) {
      if (rec?.subtotal) {
        return {
          question: cleanQuestion,
          answer: withLowConfidenceReminder(
            `Subtotal: ${rec.subtotal}.`,
            options?.ocrConfidence
          ),
          source: "offline_ocr_qa",
          sourceLabel: "Offline OCR Q&A",
          found: true,
        };
      }
      const subtotalLine = lines.find((l) =>
        /\bsubtotal\b\s*[:.]?\s*[$€£]?\s*\d/i.test(l)
      );
      if (subtotalLine) {
        return {
          question: cleanQuestion,
          answer: withLowConfidenceReminder(subtotalLine, options?.ocrConfidence),
          source: "offline_ocr_qa",
          sourceLabel: "Offline OCR Q&A",
          found: true,
        };
      }
      return notFound();
    }
    if (/\btax\b/i.test(qLower)) {
      if (rec?.tax) {
        return {
          question: cleanQuestion,
          answer: withLowConfidenceReminder(`Tax: ${rec.tax}.`, options?.ocrConfidence),
          source: "offline_ocr_qa",
          sourceLabel: "Offline OCR Q&A",
          found: true,
        };
      }
      const taxLine = lines.find((l) =>
        /\b(?:sales\s+)?tax\b(?:\s*\([^)]+\))?\s*[:.]?\s*[$€£]?\s*\d/i.test(l)
      );
      if (taxLine) {
        return {
          question: cleanQuestion,
          answer: withLowConfidenceReminder(taxLine, options?.ocrConfidence),
          source: "offline_ocr_qa",
          sourceLabel: "Offline OCR Q&A",
          found: true,
        };
      }
      return notFound();
    }
    if (rec?.total) {
      const details = [`Total amount: ${rec.total}`];
      if (rec.subtotal) details.push(`Subtotal: ${rec.subtotal}`);
      if (rec.tax) details.push(`Tax: ${rec.tax}`);
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(
          details.join(" · "),
          options?.ocrConfidence
        ),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    const totalLine = lines.find((l) =>
      /\b(?:grand\s+total|total\s+due|amount\s+due|balance\s+due|total)\b\s*[:.]?\s*[$€£]?\s*\d/i.test(
        l
      )
    );
    if (totalLine) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(totalLine, options?.ocrConfidence),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    return notFound();
  }

  // 4. Warnings / red flags / out-of-range intent
  if (
    /\b(warning|warnings|caution|side\s+effects?|alert|danger|risk|red\s+flag|abnormal|out\s+of\s+range|high|low)\b/i.test(
      qLower
    )
  ) {
    const warnings: string[] = [];
    if (extraction.medication?.warnings.length) {
      warnings.push(...extraction.medication.warnings);
    }
    if (extraction.clinicalLab?.outOfRangeRows.length) {
      for (const row of extraction.clinicalLab.outOfRangeRows) {
        warnings.push(
          `${row.testName}: ${row.value} (${row.flag ?? "OUT OF RANGE"})`
        );
      }
    }
    if (warnings.length === 0) {
      for (const line of lines) {
        if (
          /\b(warning|caution|important|alert|side\s+effect|do\s+not|may\s+cause|avoid|keep\s+out\s+of\s+reach|seek\s+(?:care|medical)|red\s+flag)\b/i.test(
            line
          )
        ) {
          warnings.push(line);
        }
      }
    }
    if (warnings.length > 0) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(
          `Warnings found: ${warnings.join(" | ")}`,
          options?.ocrConfidence
        ),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    return notFound();
  }

  // 5. Rx number & refills
  if (/\b(rx|prescription\s*(?:number|no|#)|refill|refills)\b/i.test(qLower)) {
    const parts: string[] = [];
    if (/\brefill/i.test(qLower) && extraction.medication?.refills) {
      parts.push(`Refills: ${extraction.medication.refills}`);
    } else if (/\b(rx|prescription)/i.test(qLower) && extraction.medication?.rxNumber) {
      parts.push(`Rx Number: ${extraction.medication.rxNumber}`);
    } else {
      if (extraction.medication?.rxNumber) {
        parts.push(`Rx Number: ${extraction.medication.rxNumber}`);
      }
      if (extraction.medication?.refills) {
        parts.push(`Refills: ${extraction.medication.refills}`);
      }
    }
    if (parts.length > 0) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(parts.join(" · "), options?.ocrConfidence),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    return notFound();
  }

  // 6. Follow-up / appointment / date
  if (/\b(follow[\s-]?up|appointment|next\s+visit|return\s+visit|date)\b/i.test(qLower)) {
    if (extraction.clinicalLab?.followUpDates.length) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(
          extraction.clinicalLab.followUpDates.join(" | "),
          options?.ocrConfidence
        ),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    if (extraction.receipt?.date && /\bdate\b/i.test(qLower)) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(
          `Date: ${extraction.receipt.date}.`,
          options?.ocrConfidence
        ),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    const dateLine = lines.find((l) =>
      /\b(follow[\s-]?up|appointment|next\s+visit|date)\b/i.test(l)
    );
    if (dateLine) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(dateLine, options?.ocrConfidence),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
    return notFound();
  }

  // 7. Generic keyword-grounded line matching for free-form factual questions
  const keywords = qLower
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));

  if (keywords.length > 0) {
    let bestLine: string | null = null;
    let bestHits = 0;
    for (const line of lines) {
      const lineLower = line.toLowerCase();
      let hits = 0;
      for (const kw of keywords) {
        if (lineLower.includes(kw)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestLine = line;
      }
    }
    if (bestLine && bestHits > 0) {
      return {
        question: cleanQuestion,
        answer: withLowConfidenceReminder(bestLine, options?.ocrConfidence),
        source: "offline_ocr_qa",
        sourceLabel: "Offline OCR Q&A",
        found: true,
      };
    }
  }

  return notFound();
}

export async function askVisionFollowUpQuestion(params: {
  question: string;
  capturedText: string;
  imageBase64?: string | null;
  ocrConfidence?: number | null;
  localVlmConfig?: Partial<LocalVlmConfig>;
  signal?: AbortSignal;
}): Promise<VisionQaTurn> {
  const question = params.question.trim();
  const capturedText = params.capturedText ?? "";
  const ocrConfidence =
    typeof params.ocrConfidence === "number" ? params.ocrConfidence : undefined;

  if (params.localVlmConfig?.enabled) {
    try {
      const { askLocalVlmFollowUp } = await import("./localVlmPlugin");
      const res = await askLocalVlmFollowUp({
        question,
        capturedText,
        imageBase64: params.imageBase64,
        config: params.localVlmConfig,
        signal: params.signal,
      });
      const turn: VisionQaTurn = {
        id: makeTurnId(),
        question,
        answer: res.answer,
        source: "local_vlm",
        sourceLabel: res.providerLabel,
        found: !res.answer
          .toLowerCase()
          .includes("not found in the captured text"),
        timestamp: Date.now(),
      };
      appendQaTurn(turn);
      return turn;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw err;
      }
      const offline = answerQuestionOfflineFromText(capturedText, question, {
        ocrConfidence,
      });
      const turn: VisionQaTurn = {
        id: makeTurnId(),
        ...offline,
        fallbackNotice:
          "Local VLM unavailable; answered offline from captured text.",
        timestamp: Date.now(),
      };
      appendQaTurn(turn);
      return turn;
    }
  }

  const offline = answerQuestionOfflineFromText(capturedText, question, {
    ocrConfidence,
  });
  const turn: VisionQaTurn = {
    id: makeTurnId(),
    ...offline,
    timestamp: Date.now(),
  };
  appendQaTurn(turn);
  return turn;
}
