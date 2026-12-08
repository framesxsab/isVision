/**
 * Volatile In-Memory OCR Layout Session Store
 *
 * Holds the most recent captured document spatial layout (normalized [0..1]
 * line and word bounding boxes) strictly in volatile memory — never written to
 * localStorage or IndexedDB so sensitive prescriptions, lab results, and
 * receipts leave zero persistent trace.
 */

import { create } from "zustand";
import type {
  OcrImageDimensions,
  OcrLineBox,
  OcrNormalizedBox,
} from "../ai/offlineOcrProvider";

export interface CapturedOcrLayout {
  id: string;
  title: string;
  text: string;
  confidence: number;
  lines: OcrLineBox[];
  words: OcrNormalizedBox[];
  imageDimensions: OcrImageDimensions | null;
  capturedAt: number;
}

interface OcrLayoutSessionState {
  activeLayout: CapturedOcrLayout | null;
  setActiveLayout: (layout: CapturedOcrLayout | null) => void;
  clearLayout: () => void;
}

export const useOcrLayoutStore = create<OcrLayoutSessionState>()((set) => ({
  activeLayout: null,
  setActiveLayout: (layout) => set({ activeLayout: layout }),
  clearLayout: () => set({ activeLayout: null }),
}));

/**
 * Construct evenly spaced normalized [0..1] horizontal bands for multi-line
 * text when pixel bounding boxes are not available (e.g. Cloud AI text captures).
 */
export function buildFallbackSpatialLines(text: string): OcrLineBox[] {
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (rawLines.length === 0) return [];

  const total = rawLines.length;
  const paddingY = 0.04;
  const usableHeight = 1 - paddingY * 2;
  const rowStep = usableHeight / total;
  const bandHeight = Math.min(0.14, rowStep * 0.8);

  return rawLines.map((lineText, idx) => {
    const y0 = Number((paddingY + idx * rowStep).toFixed(4));
    const y1 = Number(Math.min(0.98, y0 + bandHeight).toFixed(4));
    return {
      id: `ocr-line-${idx}`,
      blockIndex: 0,
      lineIndex: idx,
      x0: 0.06,
      y0,
      x1: 0.94,
      y1,
      text: lineText,
      confidence: 85,
      words: [],
    };
  });
}

/**
 * Synthetic prescription label layout used for interactive Touch-to-Explore
 * demonstration and keyboard/pointer verification when no physical camera is attached.
 */
export const SAMPLE_PRESCRIPTION_OCR_LAYOUT: CapturedOcrLayout = {
  id: "sample-rx-layout",
  title: "Sample Prescription Label",
  text: [
    "COMMUNITY CARE PHARMACY",
    "Rx #8492014",
    "Exp: 11/2027",
    "Amoxicillin 500 mg Capsules",
    "Take 1 capsule by mouth three times daily for 10 days.",
    "Refills: 2 remaining",
    "WARNING: Take with food. Complete full course.",
  ].join("\n"),
  confidence: 92,
  imageDimensions: { width: 1000, height: 750 },
  capturedAt: 0,
  words: [],
  lines: [
    {
      id: "ocr-line-0",
      blockIndex: 0,
      lineIndex: 0,
      x0: 0.08,
      y0: 0.06,
      x1: 0.92,
      y1: 0.16,
      text: "COMMUNITY CARE PHARMACY",
      confidence: 96,
      words: [],
    },
    {
      id: "ocr-line-1",
      blockIndex: 1,
      lineIndex: 1,
      x0: 0.08,
      y0: 0.21,
      x1: 0.46,
      y1: 0.31,
      text: "Rx #8492014",
      confidence: 94,
      words: [],
    },
    {
      id: "ocr-line-2",
      blockIndex: 1,
      lineIndex: 2,
      x0: 0.54,
      y0: 0.21,
      x1: 0.92,
      y1: 0.31,
      text: "Exp: 11/2027",
      confidence: 93,
      words: [],
    },
    {
      id: "ocr-line-3",
      blockIndex: 2,
      lineIndex: 3,
      x0: 0.08,
      y0: 0.36,
      x1: 0.92,
      y1: 0.48,
      text: "Amoxicillin 500 mg Capsules",
      confidence: 95,
      words: [],
    },
    {
      id: "ocr-line-4",
      blockIndex: 2,
      lineIndex: 4,
      x0: 0.08,
      y0: 0.52,
      x1: 0.92,
      y1: 0.65,
      text: "Take 1 capsule by mouth three times daily for 10 days.",
      confidence: 91,
      words: [],
    },
    {
      id: "ocr-line-5",
      blockIndex: 3,
      lineIndex: 5,
      x0: 0.08,
      y0: 0.69,
      x1: 0.48,
      y1: 0.78,
      text: "Refills: 2 remaining",
      confidence: 90,
      words: [],
    },
    {
      id: "ocr-line-6",
      blockIndex: 4,
      lineIndex: 6,
      x0: 0.08,
      y0: 0.82,
      x1: 0.92,
      y1: 0.94,
      text: "WARNING: Take with food. Complete full course.",
      confidence: 89,
      words: [],
    },
  ],
};
