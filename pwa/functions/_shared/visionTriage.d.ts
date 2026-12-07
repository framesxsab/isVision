import type { VisionMode } from "../../src/modules/ai-vision/visionModes";
import type { VisionCategory, VisionTriage } from "../../src/core/ai/visionProvider";

export interface VisionTriageInput {
  description: string;
  mode?: VisionMode;
  source?: "camera" | "upload";
}

export interface GroundedWarning {
  hasGroundedWarning: boolean;
  groundedWarningText?: string;
  matchedCue?: string;
}

export function verifyGroundedWarning(description?: string, priority?: number): GroundedWarning;

export function buildVisionTriagePayload(
  input: VisionTriageInput
): {
  state: string;
  questions: Array<{
    type: "choice" | "score" | "noul";
    instruction?: string;
    question?: string;
    choices?: readonly string[];
    min?: number;
    max?: number;
  }>;
};

export function parseVisionTriageResponse(
  rawResults: unknown,
  input: VisionTriageInput
): VisionTriage;

export function createFallbackTriage(description?: string): VisionTriage;

export function executeVisionTriage(
  input: VisionTriageInput,
  options?: {
    apiKey?: string;
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<VisionTriage>;

export const VISION_CATEGORIES: readonly string[];
export const PRIORITY_LEVELS: readonly number[];
