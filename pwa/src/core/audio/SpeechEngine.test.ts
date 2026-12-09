import { afterEach, describe, expect, it, vi } from "vitest";
import { createSpeechEngineForTest } from "./SpeechEngine";
import { speakReaderUtterance } from "../../modules/reader/readerSpeech";

// Minimal fake of SpeechSynthesisUtterance — captures the text and exposes
// the lifecycle hooks so tests can drive the queue forward manually.
class FakeUtterance {
  text: string;
  rate = 1;
  pitch = 1;
  volume = 1;
  voice: unknown = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

interface FakeSynth {
  speak: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
  getVoices: ReturnType<typeof vi.fn>;
}

function makeSynth(): FakeSynth {
  return {
    speak: vi.fn(),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    getVoices: vi.fn(() => []),
  };
}

function stubSpeech(synth: FakeSynth) {
  vi.stubGlobal("window", { speechSynthesis: synth });
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
}

// Pull the FakeUtterance handed to synth.speak on the Nth call. Wrapping
// the indexed access keeps the test bodies free of `!`-assertions and gives
// a useful failure message if a call we expected didn't happen.
function getUtterance(synth: FakeSynth, index: number): FakeUtterance {
  const call = synth.speak.mock.calls[index];
  if (!call) throw new Error(`No synth.speak call at index ${index}`);
  return call[0] as FakeUtterance;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SpeechEngine", () => {
  it("hands a single queued utterance to the synth", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    engine.speak("hello");

    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(getUtterance(synth, 0).text).toBe("hello");
    expect(engine.speaking).toBe(true);
  });

  it("priority 'user' cancels any in-flight speech before queueing", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    engine.speak("status update");
    engine.speak("user action", { priority: "user" });

    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(getUtterance(synth, 1).text).toBe("user action");
  });

  it("interrupt() is sugar for priority 'user'", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    engine.speak("first");
    engine.interrupt("urgent");

    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(getUtterance(synth, 1).text).toBe("urgent");
  });

  it("repeatLast() replays the most recent utterance", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    engine.speak("hello");

    expect(engine.repeatLast()).toBe(true);
    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(getUtterance(synth, 1).text).toBe("hello");
  });

  it("does not replace repeat memory when remember is false", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    engine.speak("content to repeat");
    engine.interrupt("Listening.", { remember: false });

    expect(engine.repeatLast()).toBe(true);
    expect(getUtterance(synth, 2).text).toBe("content to repeat");
  });

  it("default-priority speak queues behind the currently-playing utterance", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    engine.speak("first");
    engine.speak("second"); // status priority — must wait its turn

    // Synth has only seen the first utterance so far.
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(synth.cancel).not.toHaveBeenCalled();

    // Drive the first to completion; the queue should pump the next one.
    getUtterance(synth, 0).onend?.();

    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(getUtterance(synth, 1).text).toBe("second");
  });

  it("keeps per-speech end callbacks scoped to their own queued text", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();
    const firstDone = vi.fn();
    const secondDone = vi.fn();

    engine.speak("first", { onEnd: firstDone });
    engine.speak("second", { onEnd: secondDone });

    getUtterance(synth, 0).onend?.();

    expect(firstDone).toHaveBeenCalledTimes(1);
    expect(secondDone).not.toHaveBeenCalled();

    getUtterance(synth, 1).onend?.();

    expect(secondDone).toHaveBeenCalledTimes(1);
  });

  it("fires a per-speech end callback only after the final chunk", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();
    const onEnd = vi.fn();
    const longText = (
      "First sentence is moderately long. " +
      "Second sentence is also moderately long. " +
      "Third sentence finishes the paragraph nicely. "
    ).repeat(3);

    engine.speak(longText, { onEnd });
    getUtterance(synth, 0).onend?.();

    expect(onEnd).not.toHaveBeenCalled();

    while (synth.speak.mock.calls.length > onEnd.mock.calls.length + 1) {
      const lastIndex = synth.speak.mock.calls.length - 1;
      getUtterance(synth, lastIndex).onend?.();
      if (onEnd.mock.calls.length > 0) break;
    }

    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("chunks text past the 200-char limit into multiple utterances", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    // Build a clearly-multi-sentence string > 200 chars so chunkText splits it.
    const longText = (
      "First sentence is moderately long. " +
      "Second sentence is also moderately long. " +
      "Third sentence finishes the paragraph nicely. "
    ).repeat(3);

    engine.speak(longText);

    // First chunk is sent immediately; the remaining chunks sit in the queue
    // until onend fires.
    expect(synth.speak).toHaveBeenCalledTimes(1);
    const firstChunk = getUtterance(synth, 0);
    expect(firstChunk.text.length).toBeLessThanOrEqual(200);

    // Pump the queue and make sure additional chunks materialize.
    firstChunk.onend?.();
    expect(synth.speak.mock.calls.length).toBeGreaterThan(1);
  });

  it("stop() drops the queue and the next onend doesn't pump anything new", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    engine.speak("first");
    engine.speak("second");
    engine.stop();

    expect(synth.cancel).toHaveBeenCalled();
    expect(engine.speaking).toBe(false);

    // A late onend (after cancel) must not resurrect the queue.
    getUtterance(synth, 0).onend?.();
    expect(synth.speak).toHaveBeenCalledTimes(1);
  });

  it("stop() does not report a natural end event", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();
    const handler = vi.fn();

    engine.setEventHandler(handler);
    engine.speak("first");
    engine.stop();

    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalledWith("end");
  });

  it("a browser interruption advances the queue instead of stalling it", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();

    engine.speak("first");
    engine.speak("second"); // queued behind "first"

    expect(synth.speak).toHaveBeenCalledTimes(1);

    // Simulate the browser stealing audio mid-utterance (no deliberate stop).
    getUtterance(synth, 0).onerror?.({ error: "interrupted" });

    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(getUtterance(synth, 1).text).toBe("second");
  });

  it("an error on the final chunk still fires the onEnd callback", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();
    const onEnd = vi.fn();
    const onError = vi.fn();

    engine.speak("hello", { onEnd, onError });

    getUtterance(synth, 0).onerror?.({ error: "synthesis-failed" });

    // Callers that advance on onEnd (e.g. the Reader) must not hang forever.
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(engine.speaking).toBe(false);
  });

  it("a deliberate stop() does not fire onEnd or onError for a later interrupted event", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();
    const onEnd = vi.fn();
    const onError = vi.fn();

    engine.speak("hello", { onEnd, onError });
    engine.stop();

    // Late "interrupted" from the cancel must not advance the caller.
    getUtterance(synth, 0).onerror?.({ error: "interrupted" });

    expect(onEnd).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("an error on a non-final chunk skips ahead without firing onEnd early", () => {
    const synth = makeSynth();
    stubSpeech(synth);
    const engine = createSpeechEngineForTest();
    const onEnd = vi.fn();
    const longText = (
      "First sentence is moderately long. " +
      "Second sentence is also moderately long. " +
      "Third sentence finishes the paragraph nicely. "
    ).repeat(3);

    engine.speak(longText, { onEnd });

    // Error the first chunk; the queue must keep pumping to the final one.
    getUtterance(synth, 0).onerror?.({ error: "interrupted" });

    expect(synth.speak.mock.calls.length).toBeGreaterThan(1);
    expect(onEnd).not.toHaveBeenCalled();

    while (synth.speak.mock.calls.length > onEnd.mock.calls.length + 1) {
      const lastIndex = synth.speak.mock.calls.length - 1;
      getUtterance(synth, lastIndex).onend?.();
      if (onEnd.mock.calls.length > 0) break;
    }

    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("is a no-op when speechSynthesis is missing", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    const engine = createSpeechEngineForTest();

    expect(() => engine.speak("nope")).not.toThrow();
    expect(() => engine.interrupt("nope")).not.toThrow();
    expect(engine.speaking).toBe(false);
  });

  describe("Screen Reader Mode", () => {
    it("suppresses Web Speech TTS when screenReaderMode is enabled", () => {
      const synth = makeSynth();
      stubSpeech(synth);
      const engine = createSpeechEngineForTest();

      engine.setScreenReaderMode(true);
      expect(engine.isScreenReaderMode()).toBe(true);

      engine.speak("should not speak");
      engine.interrupt("also suppressed");

      expect(synth.speak).not.toHaveBeenCalled();
      expect(engine.speaking).toBe(false);
    });

    it("cancels active speech immediately when screenReaderMode is enabled", () => {
      const synth = makeSynth();
      stubSpeech(synth);
      const engine = createSpeechEngineForTest();

      engine.speak("currently reading");
      expect(synth.speak).toHaveBeenCalledTimes(1);
      expect(engine.speaking).toBe(true);

      engine.setScreenReaderMode(true);

      expect(synth.cancel).toHaveBeenCalledTimes(1);
      expect(engine.speaking).toBe(false);
    });

    it("resumes Web Speech TTS cleanly when screenReaderMode is disabled", () => {
      const synth = makeSynth();
      stubSpeech(synth);
      const engine = createSpeechEngineForTest();

      engine.setScreenReaderMode(true);
      engine.speak("muted");
      expect(synth.speak).not.toHaveBeenCalled();

      engine.setScreenReaderMode(false);
      expect(engine.isScreenReaderMode()).toBe(false);

      engine.speak("back online");
      expect(synth.speak).toHaveBeenCalledTimes(1);
      expect(getUtterance(synth, 0).text).toBe("back online");
      expect(engine.speaking).toBe(true);
    });

    it("honors allowInScreenReaderMode override without leaving silent state stuck", () => {
      const synth = makeSynth();
      stubSpeech(synth);
      const engine = createSpeechEngineForTest();

      engine.setScreenReaderMode(true);
      expect(engine.speak("blocked by default", { explicit: true, priority: "user" })).toBe(false);
      expect(synth.speak).not.toHaveBeenCalled();

      expect(
        engine.speak("explicit override", {
          explicit: true,
          priority: "user",
          allowInScreenReaderMode: true,
        })
      ).toBe(true);
      expect(synth.speak).toHaveBeenCalledTimes(1);
      expect(getUtterance(synth, 0).text).toBe("explicit override");
    });
  });

  describe("v1.1.1 Playback Reliability & Reader Handoff", () => {
    it("allows explicit user-priority playback under explicitSpeechOnly while dropping passive status", () => {
      const synth = makeSynth();
      stubSpeech(synth);
      const engine = createSpeechEngineForTest();
      engine.setExplicitSpeechOnly(true);

      expect(engine.speak("passive status", { priority: "status" })).toBe(false);
      expect(synth.speak).not.toHaveBeenCalled();

      expect(
        engine.speak("Section 1 content", { explicit: true, priority: "user" })
      ).toBe(true);
      expect(synth.speak).toHaveBeenCalledTimes(1);
      expect(getUtterance(synth, 0).text).toBe("Section 1 content");
    });

    it("waits micro-delay on cancel()->speak() when synth is active and ignores stale callbacks", () => {
      vi.useFakeTimers();
      try {
        const synth = makeSynth() as FakeSynth & { speaking: boolean; pending: boolean };
        synth.speaking = true;
        synth.pending = false;
        stubSpeech(synth);
        const engine = createSpeechEngineForTest();

        const staleEnd = vi.fn();
        const staleError = vi.fn();
        engine.speak("greeting announcement", {
          explicit: true,
          onEnd: staleEnd,
          onError: staleError,
        });
        const firstUtterance = getUtterance(synth, 0);

        // User triggers Play right after greeting while synth.speaking is true
        const playEnd = vi.fn();
        engine.speak("Section 1 body", {
          explicit: true,
          priority: "user",
          onEnd: playEnd,
        });

        expect(synth.cancel).toHaveBeenCalledTimes(1);
        // Should not call speak synchronously while Chromium cancel() settles
        expect(synth.speak).toHaveBeenCalledTimes(1);

        // Late stale error/end from cancelled utterance must be ignored
        firstUtterance.onerror?.({ error: "interrupted" });
        firstUtterance.onend?.();
        expect(staleEnd).not.toHaveBeenCalled();
        expect(staleError).not.toHaveBeenCalled();

        vi.advanceTimersByTime(45);
        expect(synth.speak).toHaveBeenCalledTimes(2);
        expect(getUtterance(synth, 1).text).toBe("Section 1 body");

        getUtterance(synth, 1).onend?.();
        expect(playEnd).toHaveBeenCalledTimes(1);
        expect(engine.speaking).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("advances sequential Reader blocks cleanly when onEnd triggers next block", () => {
      const synth = makeSynth();
      stubSpeech(synth);
      const engine = createSpeechEngineForTest();
      engine.setExplicitSpeechOnly(true);

      const blocks = ["Section 1", "Section 2", "Section 3"];
      let idx = 0;
      const playNext = () => {
        if (idx >= blocks.length) return;
        const text = blocks[idx++]!;
        speakReaderUtterance(engine, text, {
          onEnd: () => {
            playNext();
          },
        });
      };

      playNext();
      expect(synth.speak).toHaveBeenCalledTimes(1);
      expect(getUtterance(synth, 0).text).toBe("Section 1");

      getUtterance(synth, 0).onend?.();
      expect(synth.speak).toHaveBeenCalledTimes(2);
      expect(getUtterance(synth, 1).text).toBe("Section 2");

      getUtterance(synth, 1).onend?.();
      expect(synth.speak).toHaveBeenCalledTimes(3);
      expect(getUtterance(synth, 2).text).toBe("Section 3");

      getUtterance(synth, 2).onend?.();
      expect(engine.speaking).toBe(false);
    });

    it("speakReaderUtterance reports screen_reader_blocked instead of pretending to play", () => {
      const synth = makeSynth();
      stubSpeech(synth);
      const engine = createSpeechEngineForTest();
      engine.setScreenReaderMode(true);

      expect(speakReaderUtterance(engine, "Paragraph 1", {})).toBe(
        "screen_reader_blocked"
      );
      expect(synth.speak).not.toHaveBeenCalled();

      expect(
        speakReaderUtterance(
          engine,
          "Paragraph 1",
          {},
          { allowInScreenReaderMode: true }
        )
      ).toBe("spoken");
      expect(synth.speak).toHaveBeenCalledTimes(1);
    });
  });
});
