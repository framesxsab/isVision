/**
 * Command Registry — Maps voice commands to actions.
 *
 * Matching pipeline (highest confidence wins):
 *   1. Exact match on normalized input                 → 1.00
 *   2. Word-boundary substring match                   → 0.95
 *   3. Word-coverage: all pattern keywords in input    → 0.90
 *   4. Word-coverage: ≥75% pattern keywords in input  → 0.80
 *   5. Levenshtein fuzzy (character similarity)        → 0.55+
 *
 * Patterns cover natural speech variants so users don't need to memorise
 * exact phrases ("I want to open the reader" → open_reader, etc.).
 */

import { resolveVoiceIntent } from "../../core/ai/decisionProvider";
import { confidencePolicy } from "../../core/ai/confidencePolicy";
import {
  commands,
  matchCommand,
  matchCommandWithAlternatives,
  normalizeTranscript,
  parseVoiceCommand,
  parseVoiceCommandAlternatives,
  wordCoverageScore,
  type Command,
  type VoiceCommandParseResult,
  type VoiceParseMatchReason,
} from "./voiceCommandParser";

export {
  commands,
  matchCommand,
  matchCommandWithAlternatives,
  normalizeTranscript,
  parseVoiceCommand,
  parseVoiceCommandAlternatives,
  wordCoverageScore,
  type Command,
  type VoiceCommandParseResult,
  type VoiceParseMatchReason,
};

export interface VoiceCommandResolution {
  command: Command;
  confidence: number;
  matchedAlternative: string;
  source: "local" | "ai";
  urgency?: boolean;
  needsConfirmation?: boolean;
  requiresClarification?: boolean;
  clarificationPrompt?: string;
  alternativeGuesses?: Array<{ command: Command; probability: number }>;
}

export interface ResolveVoiceCommandOptions {
  minLocalConfidence?: number;
  minAiConfidence?: number;
  aiTimeoutMs?: number;
  offline?: boolean;
  intentResolver?: (
    transcript: string,
    availableCommands: string[],
    context: {
      alternatives: string[];
      commandCatalog: CommandIntentCatalogItem[];
    }
  ) => Promise<{
    command: string | null;
    confidence: number;
    urgency?: boolean;
    needsConfirmation?: boolean;
    alternativeGuesses?: Array<{ command: string; probability: number }>;
  }>;
}

export interface CommandIntentCatalogItem {
  name: string;
  description: string;
  module: string;
  action: string;
  patterns: string[];
}

function buildCommandCatalog(): CommandIntentCatalogItem[] {
  return commands.map(({ name, description, module, action, patterns }) => ({
    name,
    description,
    module,
    action,
    patterns,
  }));
}

/**
 * Find the best matching command for a single transcript.
 * Pipeline: normalize → exact → substring → word-coverage → Levenshtein → AI fallback (when online).
 */
export async function resolveVoiceCommand(
  alternatives: string[],
  options: ResolveVoiceCommandOptions = {}
): Promise<VoiceCommandResolution | null> {
  const localMatch = matchCommandWithAlternatives(alternatives);
  const minLocalConfidence = options.minLocalConfidence ?? confidencePolicy.voice.localMinConfidence;
  const minAiConfidence = options.minAiConfidence ?? confidencePolicy.voice.aiExecute;
  const minClarifyConfidence = confidencePolicy.voice.aiClarify;

  if (localMatch && localMatch.confidence >= minLocalConfidence) {
    return { ...localMatch, source: "local" };
  }

  const isOffline =
    options.offline === true ||
    (typeof navigator !== "undefined" && navigator.onLine === false);
  if (isOffline) {
    return localMatch ? { ...localMatch, source: "local" } : null;
  }

  const transcript = localMatch?.matchedAlternative ?? alternatives[0] ?? "";
  if (!transcript.trim()) {
    return localMatch ? { ...localMatch, source: "local" } : null;
  }

  const commandLookup = new Map<string, Command>();
  for (const cmd of commands) {
    commandLookup.set(cmd.name, cmd);
    for (const pattern of cmd.patterns) {
      const normalized = normalizeTranscript(pattern);
      if (normalized) commandLookup.set(normalized, cmd);
    }
  }
  const availableCommands = Array.from(commandLookup.keys());

  const intentResolver =
    options.intentResolver ??
    ((input: string, knownCommands: string[], context) =>
      resolveVoiceIntent(input, knownCommands, {
        alternatives: context.alternatives,
        commandCatalog: context.commandCatalog,
      }));

  let aiMatch: {
    command: string | null;
    confidence: number;
    urgency?: boolean;
    needsConfirmation?: boolean;
    alternativeGuesses?: Array<{ command: string; probability: number }>;
  };
  try {
    aiMatch = await withTimeout(
      intentResolver(transcript, availableCommands, {
        alternatives,
        commandCatalog: buildCommandCatalog(),
      }),
      options.aiTimeoutMs ?? confidencePolicy.voice.aiTimeoutMs
    );
  } catch {
    return localMatch ? { ...localMatch, source: "local" } : null;
  }
  const aiCommand = aiMatch.command
    ? commandLookup.get(normalizeTranscript(aiMatch.command)) ?? commandLookup.get(aiMatch.command)
    : null;

  const alternativeCommands = (aiMatch.alternativeGuesses ?? [])
    .map((guess) => {
      const cmd =
        commandLookup.get(normalizeTranscript(guess.command)) ?? commandLookup.get(guess.command);
      return cmd ? { command: cmd, probability: guess.probability } : null;
    })
    .filter((g): g is { command: Command; probability: number } => g !== null);

  if (aiCommand && aiMatch.confidence >= minAiConfidence) {
    return {
      command: aiCommand,
      confidence: aiMatch.confidence,
      matchedAlternative: transcript,
      source: "ai",
      urgency: aiMatch.urgency,
      needsConfirmation: aiMatch.needsConfirmation,
      requiresClarification: false,
      alternativeGuesses: alternativeCommands,
    };
  }

  // 3-tier confidence: if confidence is moderate (aiClarify <= c < aiExecute), return with clarification prompt
  if (
    aiCommand &&
    aiMatch.confidence >= minClarifyConfidence &&
    (!localMatch || localMatch.confidence < minLocalConfidence)
  ) {
    return {
      command: aiCommand,
      confidence: aiMatch.confidence,
      matchedAlternative: transcript,
      source: "ai",
      urgency: aiMatch.urgency,
      needsConfirmation: aiMatch.needsConfirmation,
      requiresClarification: true,
      clarificationPrompt: `Did you mean ${aiCommand.description}? Say yes to confirm.`,
      alternativeGuesses: alternativeCommands,
    };
  }

  return localMatch ? { ...localMatch, source: "local" } : null;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Intent resolver timed out")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (err) => {
        clearTimeout(timeout);
        reject(err);
      }
    );
  });
}
