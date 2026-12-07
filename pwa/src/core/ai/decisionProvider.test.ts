import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { resolveVoiceIntent } from "./decisionProvider";

describe("decisionProvider", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves voice intent with high confidence and tags decision as execute", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        command: "open_reader",
        confidence: 0.88,
        urgency: false,
        needsConfirmation: false,
        alternativeGuesses: [],
      }),
    } as Response);

    const result = await resolveVoiceIntent("open reader", ["open_reader", "open_vision"]);
    expect(result.command).toBe("open_reader");
    expect(result.confidence).toBe(0.88);
    expect(result.decision).toBe("execute");
    expect(result.urgency).toBe(false);
    expect(result.telemetry.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.telemetry.decision).toBe("execute");
  });

  it("tags moderate confidence intent as clarify with alternatives", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        command: "open_reader",
        confidence: 0.58,
        urgency: false,
        needsConfirmation: false,
        alternativeGuesses: [{ command: "play", probability: 0.22 }],
      }),
    } as Response);

    const result = await resolveVoiceIntent("read this please", ["open_reader", "play"]);
    expect(result.command).toBe("open_reader");
    expect(result.decision).toBe("clarify");
    expect(result.alternativeGuesses).toEqual([{ command: "play", probability: 0.22 }]);
  });

  it("tags low confidence intent as reject", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        command: "open_reader",
        confidence: 0.35,
      }),
    } as Response);

    const result = await resolveVoiceIntent("something indistinct", ["open_reader"]);
    expect(result.decision).toBe("reject");
  });

  it("handles urgency and needsConfirmation flags", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        command: "stop",
        confidence: 0.95,
        urgency: true,
        needsConfirmation: true,
      }),
    } as Response);

    const result = await resolveVoiceIntent("stop right now and clear everything", ["stop"]);
    expect(result.urgency).toBe(true);
    expect(result.needsConfirmation).toBe(true);
    expect(result.decision).toBe("execute");
  });

  it("handles fetch errors gracefully by returning reject and logging error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Network connection dropped"));

    const result = await resolveVoiceIntent("open reader", ["open_reader"]);
    expect(result.command).toBeNull();
    expect(result.confidence).toBe(0);
    expect(result.decision).toBe("reject");
    expect(result.error).toContain("Network connection dropped");
  });

  it("handles non-200 HTTP responses by rejecting gracefully", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 503,
    } as Response);

    const result = await resolveVoiceIntent("open reader", ["open_reader"]);
    expect(result.command).toBeNull();
    expect(result.decision).toBe("reject");
    expect(result.error).toContain("503");
  });
});
