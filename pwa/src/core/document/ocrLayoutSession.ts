/**
 * Volatile In-Memory OCR Layout Session Store
 *
 * Holds the most recent captured document spatial layout (normalized [0..1]
 * line and word bounding boxes) strictly in volatile memory — never written to
 * localStorage or IndexedDB so sensitive prescriptions, lab results, and
 * receipts leave zero persistent trace.
 */

import { create } from "zustand";
import { normalizeForSpeech } from "../a11y/speechTextNormalizer";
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

/**
 * Merge fragmented OCR boxes into clean, non-overlapping horizontal reading
 * lines sorted top-to-bottom, left-to-right, discarding tiny low-confidence
 * noise boxes.
 */
export function mergeOcrLayoutLines(lines: OcrLineBox[]): OcrLineBox[] {
  const candidates = lines
    .map((line) => {
      const cleanText = normalizeForSpeech(line.text);
      const width = Math.max(0, line.x1 - line.x0);
      const height = Math.max(0, line.y1 - line.y0);
      const area = width * height;
      return { line, cleanText, height, area };
    })
    .filter(({ line, cleanText, area }) => {
      if (!cleanText) return false;
      if (line.confidence < 25 && area < 0.0004) return false;
      if (cleanText.length === 1 && !/[A-Za-z0-9]/.test(cleanText)) return false;
      return true;
    })
    .sort((a, b) => a.line.y0 - b.line.y0 || a.line.x0 - b.line.x0);

  if (candidates.length === 0) return [];

  interface LineGroup {
    items: typeof candidates;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    centerY: number;
  }

  const groups: LineGroup[] = [];

  for (const item of candidates) {
    const itemCenterY = (item.line.y0 + item.line.y1) / 2;
    const itemHeight = Math.max(0.001, item.height);

    let matchedGroup: LineGroup | null = null;
    for (const group of groups) {
      const groupHeight = Math.max(0.001, group.y1 - group.y0);
      const overlapY =
        Math.min(item.line.y1, group.y1) - Math.max(item.line.y0, group.y0);
      const minHeight = Math.min(itemHeight, groupHeight);
      const hasVerticalOverlap = overlapY >= 0.5 * minHeight;
      const closeCenters = Math.abs(itemCenterY - group.centerY) <= 0.025;
      const horizontalGap = Math.max(
        0,
        item.line.x0 - group.x1,
        group.x0 - item.line.x1
      );

      if ((hasVerticalOverlap || closeCenters) && horizontalGap <= 0.06) {
        matchedGroup = group;
        break;
      }
    }

    if (matchedGroup) {
      matchedGroup.items.push(item);
      matchedGroup.x0 = Math.min(matchedGroup.x0, item.line.x0);
      matchedGroup.x1 = Math.max(matchedGroup.x1, item.line.x1);
      matchedGroup.y0 = Math.min(matchedGroup.y0, item.line.y0);
      matchedGroup.y1 = Math.max(matchedGroup.y1, item.line.y1);
      matchedGroup.centerY = (matchedGroup.y0 + matchedGroup.y1) / 2;
    } else {
      groups.push({
        items: [item],
        x0: item.line.x0,
        x1: item.line.x1,
        y0: item.line.y0,
        y1: item.line.y1,
        centerY: itemCenterY,
      });
    }
  }

  const merged: OcrLineBox[] = groups.map((group, idx) => {
    const sortedItems = [...group.items].sort((a, b) => a.line.x0 - b.line.x0);
    const first = sortedItems[0]!.line;
    const text = normalizeForSpeech(sortedItems.map((i) => i.cleanText).join(" "));
    const x0 = Math.min(...sortedItems.map((i) => i.line.x0));
    const y0 = Math.min(...sortedItems.map((i) => i.line.y0));
    const x1 = Math.max(...sortedItems.map((i) => i.line.x1));
    const y1 = Math.max(...sortedItems.map((i) => i.line.y1));
    const avgConfidence = Math.round(
      sortedItems.reduce((sum, i) => sum + i.line.confidence, 0) /
        sortedItems.length
    );

    return {
      id: first.id || `ocr-line-${idx}`,
      blockIndex: first.blockIndex,
      lineIndex: idx,
      x0,
      y0,
      x1,
      y1,
      text,
      confidence: avgConfidence,
      words: sortedItems.flatMap((i) => i.line.words),
    };
  });

  merged.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  for (let i = 1; i < merged.length; i++) {
    const prev = merged[i - 1]!;
    const cur = merged[i]!;
    const prevCenterY = (prev.y0 + prev.y1) / 2;
    const curCenterY = (cur.y0 + cur.y1) / 2;
    if (Math.abs(curCenterY - prevCenterY) > 0.025 && cur.y0 < prev.y1 + 0.002) {
      const clampedY0 = Math.min(0.99, Number((prev.y1 + 0.002).toFixed(4)));
      if (clampedY0 < cur.y1) {
        cur.y0 = clampedY0;
      }
    }
  }

  return merged;
}

export const useOcrLayoutStore = create<OcrLayoutSessionState>()((set) => ({
  activeLayout: null,
  setActiveLayout: (layout) =>
    set({
      activeLayout: layout
        ? { ...layout, lines: mergeOcrLayoutLines(layout.lines) }
        : null,
    }),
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
