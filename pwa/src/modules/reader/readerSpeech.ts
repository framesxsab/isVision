import type { SpeakOptions } from "../../core/audio/SpeechEngine";
import { normalizeForSpeech } from "../../core/a11y/speechTextNormalizer";

export interface ReaderSpeechEngineLike {
  speak: (text: string, options?: SpeakOptions) => boolean;
  isScreenReaderMode: () => boolean;
}

export type ReaderSpeechOutcome =
  | "spoken"
  | "empty"
  | "screen_reader_blocked"
  | "unavailable";

/**
 * Dispatch an explicit user-triggered Reader narration utterance.
 * Always passes `{ explicit: true, priority: "user" }` so `explicitSpeechOnly`
 * never drops block narration, and returns an explicit outcome instead of
 * silently pretending to speak when Screen Reader Mode is active.
 */
export function speakReaderUtterance(
  engine: ReaderSpeechEngineLike,
  text: string,
  callbacks: Pick<SpeakOptions, "onStart" | "onEnd" | "onError">,
  options?: { allowInScreenReaderMode?: boolean }
): ReaderSpeechOutcome {
  if (!normalizeForSpeech(text)) {
    return "empty";
  }
  const allowInSr = Boolean(options?.allowInScreenReaderMode);
  if (engine.isScreenReaderMode() && !allowInSr) {
    return "screen_reader_blocked";
  }
  const started = engine.speak(text, {
    explicit: true,
    priority: "user",
    allowInScreenReaderMode: allowInSr,
    onStart: callbacks.onStart,
    onEnd: callbacks.onEnd,
    onError: callbacks.onError,
  });
  if (started) return "spoken";
  if (engine.isScreenReaderMode() && !allowInSr) {
    return "screen_reader_blocked";
  }
  return "unavailable";
}
