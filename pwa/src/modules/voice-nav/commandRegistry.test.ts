import { describe, expect, it } from "vitest";
import {
  matchCommand,
  matchCommandWithAlternatives,
  normalizeTranscript,
  resolveVoiceCommand,
  wordCoverageScore,
} from "./commandRegistry";

describe("normalizeTranscript", () => {
  it("strips punctuation and lowercases", () => {
    expect(normalizeTranscript("Open Camera, please!")).toBe("open camera");
  });

  it("removes filler words", () => {
    expect(normalizeTranscript("could you please open the camera now")).toBe(
      "open camera"
    );
  });

  it("collapses whitespace", () => {
    expect(normalizeTranscript("go   home")).toBe("go home");
  });

  it("returns empty string when only fillers", () => {
    expect(normalizeTranscript("please could you")).toBe("");
  });
});

describe("matchCommand", () => {
  it("matches an exact command pattern with confidence 1.0", () => {
    const result = matchCommand("help");
    expect(result?.command.name).toBe("help");
    expect(result?.confidence).toBe(1.0);
  });

  it("strips filler words before matching", () => {
    const result = matchCommand("please open the camera");
    expect(result?.command.name).toBe("open_vision");
  });

  it("matches with word boundaries — 'back' does not match inside 'background'", () => {
    // "background noise" should NOT trigger the back/go_back command.
    const result = matchCommand("background noise from outside");
    expect(result).toBeNull();
  });

  it("prefers the longest matching pattern (go home beats home)", () => {
    // "go home" and "home" both exist; the longer pattern should win.
    const result = matchCommand("go home now");
    expect(result?.command.name).toBe("go_home");
  });

  it("prefers 'previous paragraph' over 'previous' when both could match", () => {
    const result = matchCommand("previous paragraph");
    expect(result?.command.name).toBe("previous");
    expect(result?.confidence).toBeGreaterThanOrEqual(0.95);
  });

  it("rejects short fuzzy matches that are below the strict threshold", () => {
    // "soup" is a single-edit away from "stop" but should not trigger stop.
    expect(matchCommand("soup")).toBeNull();
  });

  it("accepts close fuzzy matches on longer patterns", () => {
    // 'tactile drll' (typo for 'tactile drill') should still match.
    const result = matchCommand("tactile drll");
    expect(result?.command.name).toBe("open_tactile_drill");
  });

  it("matches the missing voice-nav route that the help text advertises", () => {
    const result = matchCommand("open voice navigation");
    expect(result?.command.name).toBe("open_voice_nav");
    expect(result?.command.action).toBe("navigate_voice_nav");
  });

  it("matches natural outcome phrases without needing the AI fallback", () => {
    expect(matchCommand("can you read a website for me")?.command.name).toBe("open_reader");
    expect(matchCommand("tell me what the camera sees")?.command.name).toBe("open_vision");
    expect(matchCommand("help me practice braille")?.command.name).toBe("open_tactile_drill");
    expect(matchCommand("turn text into braille")?.command.name).toBe("open_tactile_output");
  });

  it("matches explicit tactile drill controls without stealing generic reader commands", () => {
    expect(matchCommand("next prompt")?.command.name).toBe("drill_next");
    expect(matchCommand("repeat prompt")?.command.name).toBe("drill_repeat");
    expect(matchCommand("reset drill")?.command.name).toBe("drill_reset");
    expect(matchCommand("next")?.command.name).toBe("next");
  });

  it("leaves contextual questions for the assistant layer", () => {
    expect(matchCommand("what is this")).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(matchCommand("")).toBeNull();
    expect(matchCommand("please the")).toBeNull();
  });
});

describe("wordCoverageScore", () => {
  it("returns 0 when coverage is below 75% (one of two words missing)", () => {
    // "open reader" needs both "open" and "reader"; input only has "open" → 50% → 0
    expect(wordCoverageScore("open", "open reader")).toBe(0);
  });

  it("returns ~0.90 when 100% of pattern words match with no noise", () => {
    // Exact words, no extra noise → maximum score
    const score = wordCoverageScore("open reader", "open reader");
    expect(score).toBeGreaterThan(0.80);
    expect(score).toBeLessThanOrEqual(0.90);
  });

  it("penalizes extra noise words in the input", () => {
    // "help" found in input, but 3 extra words → penalty applied
    const clean = wordCoverageScore("help", "help");
    const noisy = wordCoverageScore("help me please now", "help");
    expect(noisy).toBeLessThan(clean);
  });

  it("returns 0 for an empty pattern", () => {
    expect(wordCoverageScore("open reader", "")).toBe(0);
  });

  it("returns 0 for empty input", () => {
    expect(wordCoverageScore("", "open reader")).toBe(0);
  });

  it("handles natural speech that contains all pattern keywords", () => {
    // "please open the accessible reader now" → normalised → "open accessible reader"
    // pattern "open reader" words ["open","reader"] both present → coverage match
    const score = wordCoverageScore("open accessible reader", "open reader");
    expect(score).toBeGreaterThan(0);
  });
});

describe("resolveVoiceCommand", () => {
  it("uses the AI fallback when the local heuristic is too weak", async () => {
    const result = await resolveVoiceCommand(
      ["the weather is nice", "gibberish phrase"],
      {
        minLocalConfidence: 0.75,
        intentResolver: async () => ({ command: "open_reader", confidence: 0.92 }),
      }
    );

    expect(result?.command.name).toBe("open_reader");
    expect(result?.confidence).toBe(0.92);
    expect(result?.source).toBe("ai");
  });

  it("sends speech alternatives and command metadata to the AI fallback", async () => {
    const seenContext: {
      current: { alternatives: string[]; commandCatalog: Array<{ name: string }> } | null;
    } = { current: null };

    const result = await resolveVoiceCommand(["newspaper helper", "read a web article"], {
      minLocalConfidence: 0.95,
      intentResolver: async (_transcript, _availableCommands, context) => {
        seenContext.current = context;
        return { command: "open_reader", confidence: 0.91 };
      },
    });

    expect(result?.command.name).toBe("open_reader");
    expect(seenContext.current).not.toBeNull();
    const context = seenContext.current as { alternatives: string[]; commandCatalog: Array<{ name: string }> };
    expect(context.alternatives).toEqual(["newspaper helper", "read a web article"]);
    expect(context.commandCatalog.some((command) => command.name === "open_reader")).toBe(true);
  });

  it("keeps the local match when it is already strong enough", async () => {
    const result = await resolveVoiceCommand(["open reader"], {
      minLocalConfidence: 0.75,
      intentResolver: async () => ({ command: "open_home", confidence: 0.95 }),
    });

    expect(result?.command.name).toBe("open_reader");
    expect(result?.confidence).toBeGreaterThanOrEqual(0.95);
    expect(result?.source).toBe("local");
  });

  it("falls back to a weak local match when AI resolution fails", async () => {
    const result = await resolveVoiceCommand(["tactile drll"], {
      minLocalConfidence: 0.95,
      intentResolver: async () => {
        throw new Error("offline");
      },
    });

    expect(result?.command.name).toBe("open_tactile_drill");
    expect(result?.source).toBe("local");
  });

  it("returns null instead of hanging when the AI resolver times out", async () => {
    const result = await resolveVoiceCommand(["start the newspaper thing"], {
      minLocalConfidence: 0.95,
      aiTimeoutMs: 25,
      // Never settles — the timeout must reject and fall through.
      intentResolver: () => new Promise<{ command: string | null; confidence: number }>(() => {}),
    });

    expect(result).toBeNull();
  });

  it("accepts AI responses that use an allowed command pattern", async () => {
    const result = await resolveVoiceCommand(["start the newspaper thing"], {
      intentResolver: async () => ({ command: "open reader", confidence: 0.92 }),
    });

    expect(result?.command.name).toBe("open_reader");
    expect(result?.source).toBe("ai");
  });

  it("rejects low-confidence AI matches instead of executing them", async () => {
    const result = await resolveVoiceCommand(["start the newspaper thing"], {
      intentResolver: async () => ({ command: "open reader", confidence: 0.42 }),
    });

    expect(result).toBeNull();
  });

  it("does not let an unrelated weak local match boost an AI command", async () => {
    const result = await resolveVoiceCommand(["tactile drll"], {
      minLocalConfidence: 0.95,
      minAiConfidence: 0.70,
      intentResolver: async () => ({ command: "navigate_settings", confidence: 0.41 }),
    });

    expect(result?.source).toBe("local");
    expect(result?.command.name).toBe("open_tactile_drill");
  });

  it("passes Jev urgency and confirmation flags with resolved command", async () => {
    const result = await resolveVoiceCommand(["shut everything down immediately"], {
      intentResolver: async () => ({
        command: "stop",
        confidence: 0.95,
        urgency: true,
        needsConfirmation: false,
      }),
    });

    expect(result?.command.name).toBe("stop");
    expect(result?.urgency).toBe(true);
    expect(result?.needsConfirmation).toBe(false);
    expect(result?.requiresClarification).toBe(false);
  });

  it("marks moderate-confidence AI matches for clarification instead of immediate execution", async () => {
    const result = await resolveVoiceCommand(["read something"], {
      intentResolver: async () => ({
        command: "open_reader",
        confidence: 0.60,
        alternativeGuesses: [{ command: "play", probability: 0.25 }],
      }),
    });

    expect(result?.command.name).toBe("open_reader");
    expect(result?.confidence).toBe(0.60);
    expect(result?.requiresClarification).toBe(true);
    expect(result?.alternativeGuesses?.[0]?.command.name).toBe("play");
  });
});

describe("matchCommandWithAlternatives", () => {
  it("picks the alternative that matches when the top guess does not", () => {
    // Browser's top guess is gibberish; alt #2 is a valid command.
    const result = matchCommandWithAlternatives([
      "stoplight ahead",
      "open camera",
    ]);
    expect(result?.command.name).toBe("open_vision");
    expect(result?.matchedAlternative).toBe("open camera");
  });

  it("returns null when no alternative matches", () => {
    const result = matchCommandWithAlternatives([
      "the weather is nice",
      "tell me a story",
    ]);
    expect(result).toBeNull();
  });

  it("short-circuits on an exact-match alternative", () => {
    const result = matchCommandWithAlternatives(["help"]);
    expect(result?.confidence).toBe(1.0);
  });

  it("picks the highest-confidence match across alternatives", () => {
    // First alt is a fuzzy match, second is exact — the exact should win.
    const result = matchCommandWithAlternatives([
      "tactile drll",
      "tactile drill",
    ]);
    expect(result?.matchedAlternative).toBe("tactile drill");
    expect(result?.confidence).toBeGreaterThanOrEqual(0.95);
  });
});

describe("Vision mode switching voice commands", () => {
  it("matches natural vision mode phrases deterministically", () => {
    expect(matchCommand("describe scene")?.command.name).toBe("vision_mode_scene");
    expect(matchCommand("scene mode")?.command.name).toBe("vision_mode_scene");
    expect(matchCommand("read text")?.command.name).toBe("vision_mode_text");
    expect(matchCommand("text mode")?.command.name).toBe("vision_mode_text");
    expect(matchCommand("understand document")?.command.name).toBe("vision_mode_document");
    expect(matchCommand("document mode")?.command.name).toBe("vision_mode_document");
    expect(matchCommand("explain layout")?.command.name).toBe("vision_mode_layout");
    expect(matchCommand("layout mode")?.command.name).toBe("vision_mode_layout");
    expect(matchCommand("find object")?.command.name).toBe("vision_mode_find");
    expect(matchCommand("object mode")?.command.name).toBe("vision_mode_find");
  });

  it("assigns mode switching actions without triggering capture_image", () => {
    const textCmd = matchCommand("read text");
    expect(textCmd?.command.action).toBe("vision_mode_text");
    expect(textCmd?.command.action).not.toBe("capture_image");

    const layoutCmd = matchCommand("explain layout");
    expect(layoutCmd?.command.action).toBe("vision_mode_layout");
    expect(layoutCmd?.command.action).not.toBe("capture_image");
  });
});
