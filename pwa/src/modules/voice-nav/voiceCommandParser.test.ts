import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  normalizeTranscript,
  parseVoiceCommand,
  parseVoiceCommandAlternatives,
} from "./voiceCommandParser";
import { resolveVoiceCommand } from "./commandRegistry";
import {
  routeClipboardToBraille,
  routeClipboardToReader,
} from "../../core/platform/desktopShortcuts";
import { takeTactileHandoff } from "../tactile-output/inputAdapters";

describe("voiceCommandParser", () => {
  it("normalizes casing, punctuation, extra whitespace, and filler words", () => {
    expect(normalizeTranscript("  Please, open the Reader!! ")).toBe("open reader");
    expect(normalizeTranscript("Um, could you   go   home now?")).toBe("go home");
    expect(normalizeTranscript("please the and")).toBe("");
  });

  it("maps core navigation intents with structured result", () => {
    const reader = parseVoiceCommand("open reader");
    expect(reader).toMatchObject({
      matched: true,
      action: "navigate_reader",
      confidence: 1.0,
      reason: "exact",
      normalizedTranscript: "open reader",
    });

    const vision = parseVoiceCommand("please open ai vision");
    expect(vision).toMatchObject({
      matched: true,
      action: "navigate_ai_vision",
      confidence: 1.0,
      reason: "exact",
    });

    const tactile = parseVoiceCommand("open tactile output");
    expect(tactile).toMatchObject({
      matched: true,
      action: "navigate_tactile_output",
      confidence: 1.0,
      reason: "exact",
    });

    const settings = parseVoiceCommand("open settings");
    expect(settings).toMatchObject({
      matched: true,
      action: "navigate_settings",
      confidence: 1.0,
      reason: "exact",
    });

    const shortcuts = parseVoiceCommand("keyboard shortcuts");
    expect(shortcuts).toMatchObject({
      matched: true,
      action: "navigate_shortcuts",
      confidence: 1.0,
      reason: "exact",
    });

    const help = parseVoiceCommand("help");
    expect(help).toMatchObject({
      matched: true,
      action: "help",
      confidence: 1.0,
      reason: "exact",
    });
  });

  it("maps reading, tactile drill, and speech stop/clear intents", () => {
    expect(parseVoiceCommand("play")).toMatchObject({
      matched: true,
      action: "reader_play",
      reason: "exact",
    });
    expect(parseVoiceCommand("pause reading")).toMatchObject({
      matched: true,
      action: "reader_pause",
      reason: "exact",
    });
    expect(parseVoiceCommand("next block")).toMatchObject({
      matched: true,
      action: "reader_next",
      reason: "exact",
    });
    expect(parseVoiceCommand("previous block")).toMatchObject({
      matched: true,
      action: "reader_previous",
      reason: "exact",
    });
    expect(parseVoiceCommand("speed up")).toMatchObject({
      matched: true,
      action: "speed_up",
      reason: "exact",
    });
    expect(parseVoiceCommand("slow down")).toMatchObject({
      matched: true,
      action: "slow_down",
      reason: "exact",
    });

    expect(parseVoiceCommand("clear speech")).toMatchObject({
      matched: true,
      action: "stop_speech",
      reason: "exact",
    });
    expect(parseVoiceCommand("stop speech")).toMatchObject({
      matched: true,
      action: "stop_speech",
      reason: "exact",
    });

    expect(parseVoiceCommand("next prompt")).toMatchObject({
      matched: true,
      action: "drill_next",
      reason: "exact",
    });
    expect(parseVoiceCommand("previous prompt")).toMatchObject({
      matched: true,
      action: "drill_previous",
      reason: "exact",
    });
    expect(parseVoiceCommand("repeat prompt")).toMatchObject({
      matched: true,
      action: "drill_repeat",
      reason: "exact",
    });
    expect(parseVoiceCommand("reset drill")).toMatchObject({
      matched: true,
      action: "drill_reset",
      reason: "exact",
    });
  });

  it("reports substring, word_coverage, and fuzzy match reasons accurately", () => {
    const sub = parseVoiceCommand("quickly open reader right here");
    expect(sub).toMatchObject({
      matched: true,
      action: "navigate_reader",
      confidence: 0.95,
      reason: "substring",
    });

    const cov = parseVoiceCommand("tactile screen output");
    expect(cov.matched).toBe(true);
    expect(cov.action).toBe("navigate_tactile_output");
    expect(cov.reason).toBe("word_coverage");
    expect(cov.confidence).toBeGreaterThanOrEqual(0.7);

    const fuzzy = parseVoiceCommand("tactile drll");
    expect(fuzzy.matched).toBe(true);
    expect(fuzzy.action).toBe("navigate_tactile_drill");
    expect(fuzzy.reason).toBe("fuzzy");
    expect(fuzzy.confidence).toBeGreaterThanOrEqual(0.55);
  });

  it("returns structured empty and unrecognized results cleanly", () => {
    expect(parseVoiceCommand("")).toEqual({
      matched: false,
      action: null,
      command: null,
      confidence: 0,
      reason: "empty",
      normalizedTranscript: "",
    });

    expect(parseVoiceCommand("   please could you   ")).toEqual({
      matched: false,
      action: null,
      command: null,
      confidence: 0,
      reason: "empty",
      normalizedTranscript: "",
    });

    expect(parseVoiceCommand("order a pizza")).toEqual({
      matched: false,
      action: null,
      command: null,
      confidence: 0,
      reason: "unrecognized",
      normalizedTranscript: "order pizza",
    });

    expect(parseVoiceCommand("background noise from outside")).toEqual({
      matched: false,
      action: null,
      command: null,
      confidence: 0,
      reason: "unrecognized",
      normalizedTranscript: "background noise from outside",
    });
  });

  it("selects highest-confidence match across recognition alternatives", () => {
    const res = parseVoiceCommandAlternatives(["tactile drll", "tactile drill"]);
    expect(res.matched).toBe(true);
    expect(res.action).toBe("navigate_tactile_drill");
    expect(res.confidence).toBe(1.0);
    expect(res.matchedAlternative).toBe("tactile drill");
  });

  it("skips remote AI intent resolver when offline", async () => {
    const intentResolver = vi.fn(async () => ({
      command: "open_reader",
      confidence: 0.99,
    }));

    const res = await resolveVoiceCommand(["banana sandwich"], {
      offline: true,
      intentResolver,
    });

    expect(res).toBeNull();
    expect(intentResolver).not.toHaveBeenCalled();
  });
});

describe("dynamic desktop shortcut routing", () => {
  beforeEach(() => {
    if (typeof (globalThis as Record<string, unknown>).sessionStorage === "undefined") {
      const store = new Map<string, string>();
      Object.defineProperty(globalThis, "sessionStorage", {
        value: {
          get length() {
            return store.size;
          },
          clear: () => store.clear(),
          getItem: (k: string) => store.get(k) ?? null,
          key: (i: number) => Array.from(store.keys())[i] ?? null,
          removeItem: (k: string) => {
            store.delete(k);
          },
          setItem: (k: string, v: string) => {
            store.set(k, String(v));
          },
        } satisfies Storage,
        configurable: true,
      });
    }
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not navigate on empty or error clipboard payloads", async () => {
    const navigate = vi.fn();
    const announce = vi.fn();

    const emptyReader = await routeClipboardToReader({ text: "   " }, { navigate, announce });
    expect(emptyReader).toEqual({ ok: false, reason: "empty" });
    expect(navigate).not.toHaveBeenCalled();

    const errBraille = await routeClipboardToBraille(
      { error: "Access denied" },
      { navigate, announce }
    );
    expect(errBraille).toEqual({ ok: false, reason: "error" });
    expect(announce).toHaveBeenCalledWith(
      "Could not read clipboard for Braille output: Access denied",
      "assertive"
    );
  });

  it("dynamically loads AccessibleDocument when routing clipboard to Reader", async () => {
    const navigate = vi.fn();
    const announce = vi.fn();

    const res = await routeClipboardToReader(
      { text: "Dynamic clipboard reading sample." },
      { navigate, announce }
    );

    expect(res).toEqual({ ok: true, characterCount: 33 });
    expect(navigate).toHaveBeenCalledWith(
      "/reader",
      expect.objectContaining({
        state: expect.objectContaining({
          preload: expect.objectContaining({
            source: "Desktop Clipboard",
            text: "Dynamic clipboard reading sample.",
          }),
        }),
      })
    );
    expect(announce).toHaveBeenCalledWith(
      "Loaded clipboard text into Reader (33 characters).",
      "polite"
    );
  });

  it("dynamically loads tactile adapters and awaits braille send callback", async () => {
    const navigate = vi.fn();
    const announce = vi.fn();
    const sendToConnectedBraille = vi.fn(async () => Promise.resolve());

    const res = await routeClipboardToBraille(
      { text: "function add(a, b) { return a + b; }" },
      { navigate, announce, sendToConnectedBraille }
    );

    expect(res).toEqual({ ok: true, characterCount: 36 });
    expect(sendToConnectedBraille).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("/tactile-output");
    expect(takeTactileHandoff()?.recommendedMode).toBe("g1");
  });
});
