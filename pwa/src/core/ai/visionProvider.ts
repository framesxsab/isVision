/**
 * Vision Provider — Provider-neutral client service for visual descriptions & safety triage.
 *
 * Implements Articles 10, 18, and 30 of the isVision Production Engineering Master Instructions,
 * and Sections 6, 9, 10, and 11 of Step 11:
 * - Decoupled from generative vision models and UI state.
 * - Normalized VisionResult and VisionTriage domain contracts.
 * - Grounded warning detection and timeout-isolated fallbacks.
 *
 * IMPORTANT: AI Vision is assistive only. It is NOT certified for physical navigation,
 * mobility assistance, or guaranteed obstacle detection.
 */

import type { VisionMode } from "../../modules/ai-vision/visionModes";
import {
  recognizeTextOffline,
  type OcrImageDimensions,
  type OcrLineBox,
  type OcrNormalizedBox,
} from "./offlineOcrProvider";

const API_VISION = "/api/vision/describe";
const API_VISION_TRIAGE = "/api/vision/triage";

export type VisionCategory =
  | "scene"
  | "document"
  | "text_dominant"
  | "chart_or_diagram"
  | "interface"
  | "mixed"
  | "unknown"
  | string;

export interface VisionResult {
  mode: VisionMode;
  text: string;
  capturedAt: number;
  source: "camera" | "upload";
  provider?: string;
}

export interface VisionTriage {
  category: VisionCategory;
  categoryConfidence: number;
  priority: 0 | 1 | 2;
  priorityConfidence: number;
  textDominant: number; // 0 to 1
  tactileBenefit: number; // 0 to 1
  structureType: string;
  provider: "jev" | "fallback";
  hasGroundedWarning: boolean;
  groundedWarningText?: string;
  // Backward compatibility shims
  hazardLevel: number;
  hasText: boolean;
  confidence?: number;
}

// Backward-compatibility type alias
export type VisionTriageResult = VisionTriage;

export interface VisionDescriptionResult {
  description: string;
  error?: string;
}

export async function describeVisualScene(
  base64Image: string,
  context?: string,
  signal?: AbortSignal
): Promise<string> {
  const response = await fetch(API_VISION, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base64Image, context }),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(35_000)])
      : AbortSignal.timeout(35_000),
  });

  const data = (await response.json().catch(() => ({}))) as { description?: string; error?: string };

  if (!response.ok || !data.description) {
    throw new Error(data.error ?? "Vision service is not available.");
  }

  return data.description;
}

export type VisionProviderSource = "cloud_ai" | "offline_ocr";
export type VisionSourceLabel = "Cloud AI" | "Offline OCR (On-Device)";

export interface VisionDescriptionWithProvider {
  description: string;
  provider: VisionProviderSource;
  providerLabel: VisionSourceLabel;
  ocrConfidence?: number;
  ocrLines?: OcrLineBox[];
  ocrWords?: OcrNormalizedBox[];
  imageDimensions?: OcrImageDimensions | null;
}

export function isOcrEligibleMode(mode: VisionMode): boolean {
  return mode === "read_text" || mode === "understand_document";
}

function shouldFallbackToOfflineOcr(err: unknown): boolean {
  if (!(err instanceof Error)) return true;
  if (err.name === "AbortError") return false;
  const msg = err.message.toLowerCase();
  return (
    err.name === "TypeError" ||
    err.name === "TimeoutError" ||
    msg.includes("not available") ||
    msg.includes("not configured") ||
    msg.includes("api key") ||
    msg.includes("network") ||
    msg.includes("failed to fetch") ||
    msg.includes("offline") ||
    msg.includes("503") ||
    msg.includes("502")
  );
}

export async function describeVisualSceneWithFallback(params: {
  base64Image: string;
  context?: string;
  mode: VisionMode;
  offlineOcrOnly?: boolean;
  isOnline?: boolean;
  signal?: AbortSignal;
}): Promise<VisionDescriptionWithProvider> {
  const { base64Image, context, mode, offlineOcrOnly = false, signal } = params;
  const online =
    params.isOnline ??
    (typeof navigator !== "undefined" ? navigator.onLine : true);

  if (offlineOcrOnly) {
    const ocr = await recognizeTextOffline(base64Image, { signal });
    return {
      description: ocr.text,
      provider: "offline_ocr",
      providerLabel: "Offline OCR (On-Device)",
      ocrConfidence: ocr.confidence,
      ocrLines: ocr.lines,
      ocrWords: ocr.words,
      imageDimensions: ocr.imageDimensions,
    };
  }

  if (!online && isOcrEligibleMode(mode)) {
    const ocr = await recognizeTextOffline(base64Image, { signal });
    return {
      description: ocr.text,
      provider: "offline_ocr",
      providerLabel: "Offline OCR (On-Device)",
      ocrConfidence: ocr.confidence,
      ocrLines: ocr.lines,
      ocrWords: ocr.words,
      imageDimensions: ocr.imageDimensions,
    };
  }

  try {
    const description = await describeVisualScene(base64Image, context, signal);
    return {
      description,
      provider: "cloud_ai",
      providerLabel: "Cloud AI",
    };
  } catch (err) {
    if (isOcrEligibleMode(mode) && shouldFallbackToOfflineOcr(err)) {
      const ocr = await recognizeTextOffline(base64Image, { signal });
      return {
        description: ocr.text,
        provider: "offline_ocr",
        providerLabel: "Offline OCR (On-Device)",
        ocrConfidence: ocr.confidence,
        ocrLines: ocr.lines,
        ocrWords: ocr.words,
        imageDimensions: ocr.imageDimensions,
      };
    }
    throw err;
  }
}

export async function triageVisualScene(
  input: string | { description: string; mode?: VisionMode; source?: "camera" | "upload" },
  signal?: AbortSignal
): Promise<VisionTriage> {
  const payload =
    typeof input === "string"
      ? { description: input, mode: "describe_scene" as VisionMode, source: "camera" as const }
      : {
          description: input.description,
          mode: input.mode ?? ("describe_scene" as VisionMode),
          source: input.source ?? "camera",
        };

  try {
    const response = await fetch(API_VISION_TRIAGE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return createFallbackVisionTriage(payload.description);
    }

    const data = (await response.json()) as Partial<VisionTriage>;
    return {
      category: data.category ?? "scene",
      categoryConfidence: data.categoryConfidence ?? 0.8,
      priority: (data.priority === 2 ? 2 : data.priority === 1 ? 1 : 0) as 0 | 1 | 2,
      priorityConfidence: data.priorityConfidence ?? 0.8,
      textDominant: data.textDominant ?? (data.hasText ? 1.0 : 0),
      tactileBenefit: data.tactileBenefit ?? 0,
      structureType: data.structureType ?? "scene",
      provider: data.provider ?? "jev",
      hasGroundedWarning: Boolean(data.hasGroundedWarning),
      groundedWarningText: data.groundedWarningText,
      hazardLevel: (data.priority ?? data.hazardLevel ?? 0) as number,
      hasText: Boolean(data.hasText ?? ((data.textDominant ?? 0) >= 0.65)),
      confidence: data.confidence ?? 1.0,
    };
  } catch {
    return createFallbackVisionTriage(payload.description);
  }
}

export function createFallbackVisionTriage(_description = ""): VisionTriage {
  return {
    category: "scene",
    categoryConfidence: 0.5,
    priority: 0,
    priorityConfidence: 0.5,
    textDominant: 0,
    tactileBenefit: 0,
    structureType: "scene",
    provider: "fallback",
    hasGroundedWarning: false,
    hazardLevel: 0,
    hasText: false,
    confidence: 0.5,
  };
}
