import { describe, expect, it } from "vitest";
import {
  VISION_CATEGORIES,
  STRUCTURE_TYPES,
  buildVisionTriageQuestions,
  buildVisionTriageState,
  createFallbackTriage,
  executeVisionTriage,
  parseVisionTriageResponse,
  verifyGroundedWarning,
} from "./visionTriage.js";

describe("visionTriage — Shared Jev System One Decision Engine", () => {
  describe("buildVisionTriageState", () => {
    it("bounds input state and formats requested mode and source", () => {
      const longText = "A".repeat(2000);
      const state = buildVisionTriageState({
        mode: "read_text",
        source: "camera",
        description: longText,
      });

      expect(state).toContain("Requested vision mode: read_text");
      expect(state).toContain("Source: camera");
      expect(state).toContain("Vision result:");
      // Max 1000 characters for description
      expect(state.length).toBeLessThan(1100);
    });
  });

  describe("buildVisionTriageQuestions", () => {
    it("constructs Choice, Score, and Noul questions in one batch", () => {
      const q = buildVisionTriageQuestions();
      expect(q.category.type).toBe("choice");
      expect(q.priority.type).toBe("score");
      expect(q.text_dominant.type).toBe("noul");
      expect(q.tactile_benefit.type).toBe("noul");
      expect(q.structure_type.type).toBe("choice");

      // Verify category options match VISION_CATEGORIES
      for (const cat of VISION_CATEGORIES) {
        if (cat !== "unknown") {
          expect(q.category.criteria[cat]).toBeDefined();
        }
      }

      // Verify priority has 3 levels (0, 1, 2)
      expect(q.priority.criteria).toHaveLength(3);
    });
  });

  describe("verifyGroundedWarning (Section 11 Grounded Safety Rule)", () => {
    it("verifies grounded warning when concrete hazard is explicitly observed", () => {
      const desc = "A steep staircase begins directly ahead without a handrail.";
      const result = verifyGroundedWarning(desc, 2);
      expect(result.hasGroundedWarning).toBe(true);
      expect(result.groundedWarningText).toContain("staircase");
    });

    it("verifies grounded warning for drop-offs and uneven sidewalks", () => {
      const desc = "Watch out, there is an open hole and uneven pavement on the walkway.";
      const result = verifyGroundedWarning(desc, 1);
      expect(result.hasGroundedWarning).toBe(true);
      expect(result.groundedWarningText).toContain("open hole");
    });

    it("REJECTS warning when priority=2 has NO concrete source evidence (Anti-Hallucination)", () => {
      // Model returned high priority, but text has no concrete environmental hazard
      const ungroundedDesc = "A peaceful wooden dining table with a ceramic coffee mug.";
      const result = verifyGroundedWarning(ungroundedDesc, 2);
      expect(result.hasGroundedWarning).toBe(false);
      expect(result.groundedWarningText).toBeUndefined();
    });

    it("returns false if priority is 0 even if words resemble hazard terms", () => {
      const desc = "A photo of stairs in a magazine advertisement.";
      const result = verifyGroundedWarning(desc, 0);
      expect(result.hasGroundedWarning).toBe(false);
    });
  });

  describe("parseVisionTriageResponse", () => {
    it("normalizes Jev answers into a bounded domain object", () => {
      const jevRaw = {
        answers: {
          category: { choice: "document", confidence: 0.95 },
          priority: { score: 0, confidence: 0.9 },
          text_dominant: { noul: 0.98 },
          tactile_benefit: { noul: 0.4 },
          structure_type: { choice: "table" },
        },
      };

      const parsed = parseVisionTriageResponse(jevRaw, "A printed invoice with a table of fees.");
      expect(parsed.category).toBe("document");
      expect(parsed.categoryConfidence).toBe(0.95);
      expect(parsed.priority).toBe(0);
      expect(parsed.textDominant).toBe(0.98);
      expect(parsed.tactileBenefit).toBe(0.4);
      expect(parsed.structureType).toBe("table");
      expect(parsed.provider).toBe("jev");
      expect(parsed.hasGroundedWarning).toBe(false);
      // Backward compatibility shims
      expect(parsed.hazardLevel).toBe(0);
      expect(parsed.hasText).toBe(true);
    });

    it("clamps unexpected priority scores to [0, 2]", () => {
      const jevRaw = {
        answers: {
          priority: { score: 99 },
        },
      };
      const parsed = parseVisionTriageResponse(jevRaw, "Normal scene");
      expect(parsed.priority).toBe(0);
    });

    it("falls back to fallback triage if jevResponse is invalid", () => {
      const parsed = parseVisionTriageResponse(null, "some text");
      expect(parsed.provider).toBe("fallback");
      expect(parsed.category).toBe("scene");
    });
  });

  describe("executeVisionTriage (Resilience & Fallback)", () => {
    it("returns fallback triage when apiKey is missing without throwing", async () => {
      const res = await executeVisionTriage({ apiKey: null, description: "A quiet room." });
      expect(res.provider).toBe("fallback");
      expect(res.priority).toBe(0);
    });

    it("returns fallback triage when fetch fails without throwing", async () => {
      const failingFetch = () => Promise.reject(new Error("Network disconnect"));
      const res = await executeVisionTriage({
        apiKey: "test-key",
        description: "A room with a sofa.",
        fetchFn: failingFetch,
      });

      expect(res.provider).toBe("fallback");
      expect(res.category).toBe("scene");
    });

    it("parses valid mock response successfully", async () => {
      const mockFetch = () =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              answers: {
                category: { choice: "scene", confidence: 0.9 },
                priority: { score: 2, confidence: 0.95 },
                text_dominant: { noul: 0.1 },
                tactile_benefit: { noul: 0.7 },
                structure_type: { choice: "scene" },
              },
            }),
        });

      const desc = "A busy sidewalk with an oncoming bicycle heading towards you.";
      const res = await executeVisionTriage({
        apiKey: "test-key",
        description: desc,
        fetchFn: mockFetch,
      });

      expect(res.provider).toBe("jev");
      expect(res.priority).toBe(2);
      expect(res.hasGroundedWarning).toBe(true);
      expect(res.groundedWarningText).toContain("bicycle");
    });
  });
});
