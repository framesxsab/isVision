/**
 * Decision Provider — Provider-neutral client service for typed AI decisions.
 *
 * Implements Article 18 of the isVision Production Engineering Master Instructions.
 * Decouples consumer components from specific model vendors (Jev, Nvidia NIM, etc.).
 */

import { confidencePolicy, evaluateVoiceConfidence, type VoiceActionDecision } from "./confidencePolicy";

const API_INTENT = "/api/voice/intent";

export interface IntentAlternativeGuess {
  command: string;
  probability: number;
}

export interface IntentCommandCatalogItem {
  name: string;
  description: string;
  module: string;
  action: string;
  patterns: string[];
}

export interface DecisionTelemetry {
  durationMs: number;
  decision: VoiceActionDecision;
}

export interface VoiceIntentResolutionResult {
  command: string | null;
  confidence: number;
  urgency: boolean;
  needsConfirmation: boolean;
  decision: VoiceActionDecision;
  alternativeGuesses: IntentAlternativeGuess[];
  telemetry: DecisionTelemetry;
  error?: string;
}

export async function resolveVoiceIntent(
  transcript: string,
  availableCommands: string[],
  options: {
    alternatives?: string[];
    commandCatalog?: IntentCommandCatalogItem[];
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {}
): Promise<VoiceIntentResolutionResult> {
  const start = performance.now();
  const timeoutMs = options.timeoutMs ?? confidencePolicy.voice.aiTimeoutMs;

  const combinedSignal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);

  try {
    const response = await fetch(API_INTENT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript,
        availableCommands,
        alternatives: options.alternatives,
        commandCatalog: options.commandCatalog,
      }),
      signal: combinedSignal,
    });

    const durationMs = Math.round(performance.now() - start);

    if (!response.ok) {
      return {
        command: null,
        confidence: 0,
        urgency: false,
        needsConfirmation: false,
        decision: "reject",
        alternativeGuesses: [],
        telemetry: { durationMs, decision: "reject" },
        error: `Server responded with ${response.status}`,
      };
    }

    const data = await response.json().catch(() => ({}));
    const confidence = typeof data.confidence === "number" ? data.confidence : 0;
    const decision = evaluateVoiceConfidence(confidence);

    return {
      command: typeof data.command === "string" ? data.command : null,
      confidence,
      urgency: Boolean(data.urgency),
      needsConfirmation: Boolean(data.needsConfirmation),
      decision,
      alternativeGuesses: Array.isArray(data.alternativeGuesses) ? data.alternativeGuesses : [],
      telemetry: { durationMs, decision },
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - start);
    return {
      command: null,
      confidence: 0,
      urgency: false,
      needsConfirmation: false,
      decision: "reject",
      alternativeGuesses: [],
      telemetry: { durationMs, decision: "reject" },
      error: err instanceof Error ? err.message : "Intent resolution failed",
    };
  }
}
