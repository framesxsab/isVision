/**
 * Confidence Policy — Central authority for decision thresholds and timeouts.
 *
 * Implements Article 9 of the isVision Production Engineering Master Instructions.
 * No UI component or matcher should define magic numbers for confidence.
 */

export const confidencePolicy = {
  voice: {
    // Local deterministic matcher tiers
    localExact: 1.0,
    localSubstring: 0.95,
    localKeywordAll: 0.90,
    localKeywordPartial: 0.80,
    localMinConfidence: 0.75,

    // AI intent resolution tiers
    aiExecute: 0.70, // >= 0.70: Execute command immediately
    aiClarify: 0.45, // 0.45 <= c < 0.70: Request confirmation/clarification
    aiReject: 0.45,  // < 0.45: Treat as unrecognized speech
    aiTimeoutMs: 2500, // Timeout before falling back to local / asking user
  },
  vision: {
    hazardCautionThreshold: 1, // Score 1: caution advised (steps, curbs, doors)
    hazardUrgentThreshold: 2,  // Score 2: immediate obstacle / drop-off
    textDetectionThreshold: 0.65, // Noul threshold for braille transcribable text
    triageTimeoutMs: 10_000,
  },
  reader: {
    autoClassifyConfidence: 0.75, // Threshold for automated braille mode switching
  },
} as const;

export type ConfidencePolicy = typeof confidencePolicy;

/**
 * Categorizes a voice command confidence score into an actionable policy decision.
 */
export type VoiceActionDecision = "execute" | "clarify" | "reject";

export function evaluateVoiceConfidence(confidence: number): VoiceActionDecision {
  if (typeof confidence !== "number" || Number.isNaN(confidence)) {
    return "reject";
  }
  if (confidence >= confidencePolicy.voice.aiExecute) {
    return "execute";
  }
  if (confidence >= confidencePolicy.voice.aiClarify) {
    return "clarify";
  }
  return "reject";
}
