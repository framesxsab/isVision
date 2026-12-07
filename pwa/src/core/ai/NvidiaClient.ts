/**
 * Client-side AI helpers (Backwards-compatibility shim).
 *
 * Per Article 18 of the isVision Master Instructions, UI components and
 * modules should prefer the provider-neutral abstractions:
 *   - `@/core/ai/decisionProvider` (for typed decision & intent routing)
 *   - `@/core/ai/visionProvider` (for visual descriptions & triage)
 *
 * This file re-exports those services to maintain full backwards compatibility.
 */

export {
  type IntentAlternativeGuess,
  type IntentCommandCatalogItem,
  type VoiceIntentResolutionResult as IntentResponse,
  resolveVoiceIntent as parseIntent,
} from "./decisionProvider";

export {
  type VisionTriageResult,
  describeVisualScene as describeImage,
  triageVisualScene as triageVisionDescription,
} from "./visionProvider";
