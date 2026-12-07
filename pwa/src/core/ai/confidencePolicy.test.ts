import { describe, expect, it } from "vitest";
import { confidencePolicy, evaluateVoiceConfidence } from "./confidencePolicy";

describe("confidencePolicy", () => {
  it("defines immutable policy tiers for voice, vision, and reader", () => {
    expect(confidencePolicy.voice.localMinConfidence).toBe(0.75);
    expect(confidencePolicy.voice.aiExecute).toBe(0.70);
    expect(confidencePolicy.voice.aiClarify).toBe(0.45);
    expect(confidencePolicy.voice.aiTimeoutMs).toBe(2500);

    expect(confidencePolicy.vision.hazardCautionThreshold).toBe(1);
    expect(confidencePolicy.vision.hazardUrgentThreshold).toBe(2);
    expect(confidencePolicy.vision.textDetectionThreshold).toBe(0.65);

    expect(confidencePolicy.reader.autoClassifyConfidence).toBe(0.75);
  });

  describe("evaluateVoiceConfidence", () => {
    it("returns execute for confidence >= aiExecute threshold (0.70)", () => {
      expect(evaluateVoiceConfidence(1.0)).toBe("execute");
      expect(evaluateVoiceConfidence(0.70)).toBe("execute");
      expect(evaluateVoiceConfidence(0.85)).toBe("execute");
    });

    it("returns clarify for confidence between aiClarify (0.45) and aiExecute (0.70)", () => {
      expect(evaluateVoiceConfidence(0.69)).toBe("clarify");
      expect(evaluateVoiceConfidence(0.55)).toBe("clarify");
      expect(evaluateVoiceConfidence(0.45)).toBe("clarify");
    });

    it("returns reject for confidence below aiClarify threshold (< 0.45)", () => {
      expect(evaluateVoiceConfidence(0.44)).toBe("reject");
      expect(evaluateVoiceConfidence(0.20)).toBe("reject");
      expect(evaluateVoiceConfidence(0.0)).toBe("reject");
    });

    it("handles invalid or NaN values gracefully by returning reject", () => {
      expect(evaluateVoiceConfidence(NaN)).toBe("reject");
      expect(evaluateVoiceConfidence(null as unknown as number)).toBe("reject");
      expect(evaluateVoiceConfidence(undefined as unknown as number)).toBe("reject");
    });
  });
});
