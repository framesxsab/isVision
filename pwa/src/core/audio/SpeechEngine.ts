/**
 * SpeechEngine — Core text-to-speech system for isVisible.
 *
 * Handles the Chrome mobile bug where long utterances silently stop
 * by chunking text at sentence boundaries (~200 chars per chunk).
 * Provides queue management and interrupt capability.
 *
 * Priority model:
 *   - 'status' (default) — queues behind anything already playing. Used
 *     for aria-live announcements, mount greetings, progress updates.
 *   - 'user' — preempts the current utterance and the queue. Used for
 *     direct user action (button taps, voice commands, F6 hotkey).
 *
 * All call sites should go through `speak()` with an explicit priority
 * rather than mixing `speak`/`interrupt` ad-hoc. `interrupt()` and the
 * default-priority form are kept as thin wrappers for back-compat.
 */

import { normalizeForSpeech } from "../a11y/speechTextNormalizer";

type SpeechSettings = {
  rate: number;
  pitch: number;
  volume: number;
  voiceURI: string | null;
};

type SpeechEventHandler = (event: "start" | "end" | "error") => void;

export type SpeechPriority = "user" | "status";

export interface SpeakOptions {
  priority?: SpeechPriority;
  explicit?: boolean;
  allowInScreenReaderMode?: boolean;
  remember?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}

interface SpeechQueueItem {
  text: string;
  first: boolean;
  final: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}

const MAX_CHUNK_LENGTH = 200;

class SpeechEngineImpl {
  private synth: SpeechSynthesis | null = null;
  private queue: SpeechQueueItem[] = [];
  private isSpeaking = false;
  private settings: SpeechSettings = {
    rate: 1.0,
    pitch: 1.0,
    volume: 1.0,
    voiceURI: null,
  };
  private onEvent: SpeechEventHandler | null = null;
  private initialized = false;
  private lastSpokenText: string | null = null;
  private screenReaderMode = false;
  private explicitSpeechOnly = false;
  // True while a deliberate cancel (stop() / interrupt() / user-priority
  // speak) is in flight. Lets onerror tell "the browser stole audio mid-
  // utterance" apart from "the user told us to stop", so we don't advance
  // callers on the latter.
  private aborting = false;
  // Monotonic generation token to isolate utterances and prevent stale
  // async onend/onerror callbacks after cancel() from corrupting state.
  private activeToken = 0;
  private cancelTimer: ReturnType<typeof setTimeout> | null = null;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private voicesListenerAttached = false;

  init() {
    if (this.initialized) return;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      this.synth = window.speechSynthesis;
      this.initialized = true;
      try {
        this.cachedVoices = this.synth.getVoices?.() ?? [];
      } catch {
        this.cachedVoices = [];
      }
      if (
        !this.voicesListenerAttached &&
        typeof this.synth.addEventListener === "function"
      ) {
        this.voicesListenerAttached = true;
        this.synth.addEventListener("voiceschanged", () => {
          try {
            this.cachedVoices = this.synth?.getVoices?.() ?? [];
          } catch {
            // ignore
          }
        });
      }
    }
  }

  setEventHandler(handler: SpeechEventHandler) {
    this.onEvent = handler;
  }

  setRate(rate: number) {
    this.settings.rate = Math.max(0.1, Math.min(10, rate));
  }

  setPitch(pitch: number) {
    this.settings.pitch = Math.max(0, Math.min(2, pitch));
  }

  setVolume(volume: number) {
    this.settings.volume = Math.max(0, Math.min(1, volume));
  }

  setVoice(voiceURI: string | null) {
    this.settings.voiceURI = voiceURI;
  }

  /**
   * Enable or disable Screen Reader Mode.
   * When enabled, Web Speech TTS is suppressed and any active utterance is
   * immediately cancelled so external screen readers (NVDA, JAWS, Narrator,
   * VoiceOver) can speak without overlapping built-in TTS.
   */
  setScreenReaderMode(enabled: boolean) {
    this.screenReaderMode = Boolean(enabled);
    if (this.screenReaderMode) {
      this.stop();
    }
  }

  isScreenReaderMode(): boolean {
    return this.screenReaderMode;
  }

  /**
   * When enabled, passive `status` announcements never auto-speak; only
   * explicit user-triggered speech (`explicit: true` or `priority: 'user'`)
   * is spoken, and `screenReaderMode` always silences all Web Speech TTS.
   */
  setExplicitSpeechOnly(enabled: boolean) {
    this.explicitSpeechOnly = Boolean(enabled);
  }

  isExplicitSpeechOnly(): boolean {
    return this.explicitSpeechOnly;
  }

  getSettings(): Readonly<SpeechSettings> {
    return { ...this.settings };
  }

  getVoices(): SpeechSynthesisVoice[] {
    const liveVoices = this.synth?.getVoices?.() ?? [];
    if (liveVoices.length > 0) {
      this.cachedVoices = liveVoices;
      return liveVoices;
    }
    return this.cachedVoices;
  }

  private clearPendingCancelTimer() {
    if (this.cancelTimer !== null) {
      clearTimeout(this.cancelTimer);
      this.cancelTimer = null;
    }
  }

  /**
   * Queue text for speech. Text is chunked at sentence boundaries.
   *
   * `priority: 'status'` (default) appends to the queue.
   * `priority: 'user'` cancels in-flight speech and the queue, then
   * speaks the new text immediately — same as `interrupt()`.
   *
   * Returns `true` when queued/started, or `false` when suppressed or unavailable.
   */
  speak(text: string, options?: SpeakOptions): boolean {
    const normalizedText = normalizeForSpeech(text);
    if (!normalizedText) {
      return false;
    }

    if (options?.remember !== false) {
      this.lastSpokenText = normalizedText;
    }

    if (this.screenReaderMode && !options?.allowInScreenReaderMode) {
      return false;
    }

    if (
      this.explicitSpeechOnly &&
      !options?.explicit &&
      options?.priority !== "user"
    ) {
      return false;
    }

    this.init();
    if (!this.synth) return false;

    let needsCancelDelay = false;
    if (options?.priority === "user") {
      this.clearPendingCancelTimer();
      this.activeToken += 1;
      needsCancelDelay = Boolean(this.synth.speaking || this.synth.pending);
      this.aborting = true;
      this.synth.cancel();
      this.queue = [];
      this.isSpeaking = false;
    }

    const chunks = this.chunkText(normalizedText);
    this.queue.push(
      ...chunks.map((chunk, index) => ({
        text: chunk,
        first: index === 0,
        final: index === chunks.length - 1,
        onStart: options?.onStart,
        onEnd: options?.onEnd,
        onError: options?.onError,
      }))
    );

    if (!this.isSpeaking) {
      if (needsCancelDelay) {
        this.isSpeaking = true;
        const scheduledToken = this.activeToken;
        this.cancelTimer = setTimeout(() => {
          this.cancelTimer = null;
          if (scheduledToken !== this.activeToken) return;
          this.processQueue();
        }, 40);
      } else {
        this.processQueue();
      }
    }
    return true;
  }

  /**
   * Cancel everything and speak this immediately.
   * Equivalent to `speak(text, { priority: 'user' })`. Kept as a named
   * convenience for the common "user just acted" case.
   */
  interrupt(text: string, options?: Omit<SpeakOptions, "priority">): boolean {
    return this.speak(text, { ...options, priority: "user" });
  }

  /** Replay the most recent spoken text, if any. */
  repeatLast(): boolean {
    if (!this.lastSpokenText) return false;
    return this.interrupt(this.lastSpokenText);
  }

  /** Stop all speech and clear the queue. */
  stop() {
    this.clearPendingCancelTimer();
    this.activeToken += 1;
    if (!this.synth) {
      this.queue = [];
      this.isSpeaking = false;
      return;
    }
    this.aborting = true;
    this.synth.cancel();
    this.queue = [];
    this.isSpeaking = false;
  }

  /** Pause current speech. */
  pause() {
    this.synth?.pause();
  }

  /** Resume paused speech. */
  resume() {
    this.synth?.resume();
  }

  get speaking(): boolean {
    return this.isSpeaking;
  }

  private processQueue() {
    if (!this.synth || this.queue.length === 0) {
      this.isSpeaking = false;
      this.onEvent?.("end");
      return;
    }

    this.isSpeaking = true;
    // A stale abort flag (from a cancel whose onerror never surfaced) must
    // not swallow the error path of the next utterance we actually start.
    this.aborting = false;
    const token = ++this.activeToken;
    const item = this.queue.shift()!;
    const utterance = new SpeechSynthesisUtterance(item.text);

    utterance.rate = this.settings.rate;
    utterance.pitch = this.settings.pitch;
    utterance.volume = this.settings.volume;

    // Set voice if specified and available; fall back gracefully if getVoices() is empty
    if (this.settings.voiceURI) {
      const voice = this.getVoices().find(
        (v) => v.voiceURI === this.settings.voiceURI
      );
      if (voice) utterance.voice = voice;
    }

    utterance.onstart = () => {
      if (token !== this.activeToken) return;
      if (item.first) {
        item.onStart?.();
        this.onEvent?.("start");
      }
    };

    utterance.onend = () => {
      if (token !== this.activeToken) return;
      if (this.queue.length === 0) {
        this.isSpeaking = false;
      }
      if (item.final) item.onEnd?.();
      if (token !== this.activeToken) return;
      if (this.queue.length > 0) {
        this.processQueue(); // Speak next chunk
      } else {
        this.isSpeaking = false;
        this.onEvent?.("end");
      }
    };

    utterance.onerror = (e) => {
      if (token !== this.activeToken) return;
      // "interrupted" is normal when we call cancel(). We distinguish a
      // deliberate cancel (stop()/interrupt()/user-priority speak set the
      // `aborting` flag) from a browser-initiated interruption so a user
      // stop never advances callers, but a browser steal doesn't strand the
      // rest of the queue.
      if (this.aborting) {
        this.aborting = false;
        this.isSpeaking = false;
        this.onEvent?.("end");
        return;
      }
      if (e.error !== "interrupted") {
        console.error("Speech error:", e.error);
        item.onError?.();
        this.onEvent?.("error");
      }
      if (token !== this.activeToken) return;
      if (this.queue.length === 0) {
        this.isSpeaking = false;
      }
      // A browser interruption/error on the final chunk still counts as
      // "done" — callers like the Reader advance on onEnd, so firing it here
      // prevents a silent mid-article stall. onend and onerror are mutually
      // exclusive per utterance, so this can't double-fire.
      if (item.final) item.onEnd?.();
      if (token !== this.activeToken) return;
      if (this.queue.length > 0) {
        this.processQueue();
      } else {
        this.isSpeaking = false;
        this.onEvent?.("end");
      }
    };

    if (this.synth.paused && typeof this.synth.resume === "function") {
      try {
        this.synth.resume();
      } catch {
        // ignore resume failures
      }
    }

    try {
      this.synth.speak(utterance);
    } catch (err) {
      if (token !== this.activeToken) return;
      console.error("Speech speak() threw:", err);
      item.onError?.();
      this.onEvent?.("error");
      if (this.queue.length === 0) {
        this.isSpeaking = false;
      }
      if (item.final) item.onEnd?.();
      if (token !== this.activeToken) return;
      if (this.queue.length > 0) {
        this.processQueue();
      } else {
        this.isSpeaking = false;
        this.onEvent?.("end");
      }
    }
  }

  /**
   * Split text into chunks at sentence boundaries.
   * Keeps chunks under MAX_CHUNK_LENGTH to avoid Chrome mobile bug.
   */
  private chunkText(text: string): string[] {
    if (text.length <= MAX_CHUNK_LENGTH) return [text];

    const chunks: string[] = [];
    let remaining = text;

    while (remaining.length > 0) {
      if (remaining.length <= MAX_CHUNK_LENGTH) {
        chunks.push(remaining);
        break;
      }

      // Find the best break point: sentence end, then comma, then space
      let breakAt = -1;
      const searchRange = remaining.slice(0, MAX_CHUNK_LENGTH);

      // Try sentence boundaries first
      const sentenceEnd = Math.max(
        searchRange.lastIndexOf(". "),
        searchRange.lastIndexOf("! "),
        searchRange.lastIndexOf("? ")
      );
      if (sentenceEnd > MAX_CHUNK_LENGTH * 0.3) {
        breakAt = sentenceEnd + 2;
      }

      // Try comma
      if (breakAt === -1) {
        const comma = searchRange.lastIndexOf(", ");
        if (comma > MAX_CHUNK_LENGTH * 0.3) {
          breakAt = comma + 2;
        }
      }

      // Try any space
      if (breakAt === -1) {
        const space = searchRange.lastIndexOf(" ");
        if (space > 0) {
          breakAt = space + 1;
        }
      }

      // Last resort: hard break
      if (breakAt === -1) {
        breakAt = MAX_CHUNK_LENGTH;
      }

      chunks.push(remaining.slice(0, breakAt).trim());
      remaining = remaining.slice(breakAt).trim();
    }

    return chunks.filter((c) => c.length > 0);
  }
}

// Singleton instance
export const speechEngine = new SpeechEngineImpl();

// Test-only factory: lets unit tests stand up a clean engine against
// mocked globals without poisoning the singleton's state. Not exported
// from the module's public surface — tests import this file directly.
export function createSpeechEngineForTest() {
  return new SpeechEngineImpl();
}
