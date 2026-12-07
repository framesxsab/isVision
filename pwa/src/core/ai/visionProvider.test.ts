import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createFallbackVisionTriage,
  describeVisualScene,
  triageVisualScene,
} from "./visionProvider";

describe("visionProvider — Provider-Neutral Vision Client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("describeVisualScene", () => {
    it("returns description when upstream succeeds", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ description: "A wooden table with books." }),
      }));

      const res = await describeVisualScene("base64-fake-data");
      expect(res).toBe("A wooden table with books.");
    });

    it("throws a user-friendly error when upstream fails", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        json: () => Promise.resolve({ error: "Rate limit exceeded" }),
      }));

      await expect(describeVisualScene("base64-fake-data")).rejects.toThrow(
        "Rate limit exceeded"
      );
    });
  });

  describe("triageVisualScene", () => {
    it("normalizes Jev response and extracts grounded warning", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          category: "scene",
          categoryConfidence: 0.92,
          priority: 2,
          priorityConfidence: 0.95,
          textDominant: 0.1,
          tactileBenefit: 0.8,
          structureType: "scene",
          provider: "jev",
          hasGroundedWarning: true,
          groundedWarningText: "Stairs directly ahead.",
        }),
      }));

      const triage = await triageVisualScene({
        description: "Stairs directly ahead.",
        mode: "describe_scene",
      });

      expect(triage.provider).toBe("jev");
      expect(triage.priority).toBe(2);
      expect(triage.hasGroundedWarning).toBe(true);
      expect(triage.groundedWarningText).toBe("Stairs directly ahead.");
      expect(triage.tactileBenefit).toBe(0.8);
    });

    it("returns fallback triage safely when endpoint is unreachable", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network offline")));

      const triage = await triageVisualScene("A sunny room.");
      expect(triage.provider).toBe("fallback");
      expect(triage.priority).toBe(0);
      expect(triage.hasGroundedWarning).toBe(false);
    });
  });

  describe("createFallbackVisionTriage", () => {
    it("returns an immutable fallback object with 0 priority", () => {
      const fallback = createFallbackVisionTriage("Some text");
      expect(fallback.provider).toBe("fallback");
      expect(fallback.priority).toBe(0);
      expect(fallback.hasGroundedWarning).toBe(false);
      expect(fallback.category).toBe("scene");
    });
  });
});
