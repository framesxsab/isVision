/**
 * Human Speech Text Normalizer — strips robotic OCR/markdown/filename artifacts
 * and expands clinical/technical shorthand into natural spoken English.
 *
 * Pure utility used before feeding text into SpeechEngine, AriaLive, and
 * OCR/Extractor spoken summaries.
 */

const PARAGRAPH_BREAK_MARKER = "\u0000PARABREAK\u0000";

/**
 * Normalize raw OCR, UI, or technical text into smooth, human-friendly speech.
 */
export function normalizeForSpeech(rawText: string): string {
  if (!rawText) return "";

  let text = rawText.replace(/\r\n?/g, "\n");
  if (!text.trim()) return "";

  // Preserve real paragraph breaks (\n\n+) before collapsing single mid-sentence wraps
  text = text.replace(/\n{2,}/g, PARAGRAPH_BREAK_MARKER);
  text = text.replace(/\n/g, " ");

  // Strip stray OCR / markdown artifacts
  text = text.replace(/_+/g, " ");
  text = text.replace(/[|~^]/g, " ");
  text = text.replace(/\.{2,}/g, " ");
  text = text.replace(/-{2,}|={2,}|\*{2,}/g, " ");

  // Strip isolated single-character non-alphanumeric symbol tokens surrounded by whitespace
  // while preserving valid single-letter words (a, A, I) and digits
  text = text.replace(/(^|\s)[^A-Za-z0-9\s](\s|$)/g, "$1$2");

  // Expand clinical & technical shorthand (case-insensitive, word-boundary safe)
  text = text.replace(/(\d+(?:\.\d+)?)\s*mg\b/gi, "$1 milligrams");
  text = text.replace(/(\d+(?:\.\d+)?)\s*mcg\b/gi, "$1 micrograms");
  text = text.replace(/(\d+(?:\.\d+)?)\s*ml\b/gi, "$1 milliliters");
  text = text.replace(/(\d+(?:\.\d+)?)\s*kg\b/gi, "$1 kilograms");
  text = text.replace(/(\d+(?:\.\d+)?)\s*g\b/gi, "$1 grams");

  text = text.replace(/\bRx\s*#\s*/gi, "Prescription number ");
  text = text.replace(/\bRx\s*:\s*/gi, "Prescription: ");
  text = text.replace(/\bExp\.?\s*:\s*/gi, "Expires: ");
  text = text.replace(/\bQty\.?\s*:\s*/gi, "Quantity: ");
  text = text.replace(/\bDOB\s*:\s*/gi, "Date of birth: ");

  // Collapse repeated horizontal whitespace, restore paragraph breaks, and trim
  text = text.replace(/[ \t]{2,}/g, " ");
  text = text
    .split(PARAGRAPH_BREAK_MARKER)
    .map((para) => para.trim())
    .filter((para) => para.length > 0)
    .join("\n\n");

  return text.trim();
}

/**
 * Convert a raw filename (e.g. `discharge_summary_2026-04.brf`) into clean spoken text.
 */
export function formatFilenameForSpeech(filename: string): string {
  const withoutExt = filename.trim().replace(/\.[^./\\]+$/, "");
  const spaced = withoutExt.replace(/[_-]+/g, " ");
  return normalizeForSpeech(spaced);
}
