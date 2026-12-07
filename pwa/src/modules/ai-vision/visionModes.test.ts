import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISION_MODE,
  VISION_MODES,
  VISION_MODE_LIST,
  VisionMode,
  buildVisionPrompt,
} from "./visionModes";

describe("visionModes — Single Source of Truth Registry", () => {
  it("defines exactly the 5 required modes with unique IDs", () => {
    const expectedModes: VisionMode[] = [
      "describe_scene",
      "read_text",
      "understand_document",
      "explain_layout",
      "find_object",
    ];

    expect(Object.keys(VISION_MODES)).toEqual(expect.arrayContaining(expectedModes));
    expect(VISION_MODE_LIST).toHaveLength(5);

    const ids = VISION_MODE_LIST.map((m) => m.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(5);
  });

  it("defaults to describe_scene", () => {
    expect(DEFAULT_VISION_MODE).toBe("describe_scene");
    expect(VISION_MODES[DEFAULT_VISION_MODE]).toBeDefined();
  });

  it("ensures every mode has non-empty prompts, descriptions, and spoken confirmations", () => {
    for (const mode of VISION_MODE_LIST) {
      expect(mode.label.trim().length).toBeGreaterThan(0);
      expect(mode.shortLabel.trim().length).toBeGreaterThan(0);
      expect(mode.description.trim().length).toBeGreaterThan(0);
      expect(mode.prompt.trim().length).toBeGreaterThan(0);
      expect(mode.spokenConfirmation.trim().length).toBeGreaterThan(0);
      expect(mode.spokenConfirmation).toContain("Mode set to");
    }
  });

  it("includes untrusted text notice in prompts to mitigate prompt injection", () => {
    for (const mode of VISION_MODE_LIST) {
      expect(mode.prompt).toContain("untrusted user content");
    }
  });

  describe("buildVisionPrompt", () => {
    it("returns the standard prompt for general modes", () => {
      const prompt = buildVisionPrompt("read_text");
      expect(prompt).toContain("Extract and read all visible text");
    });

    it("formats find_object prompt with a specific target item when provided", () => {
      const promptWithTarget = buildVisionPrompt("find_object", { target: "water bottle" });
      expect(promptWithTarget).toContain("Locate the water bottle in this image");
      expect(promptWithTarget).toContain("untrusted user content");
    });

    it("formats find_object prompt generically when no target is provided", () => {
      const promptNoTarget = buildVisionPrompt("find_object");
      expect(promptNoTarget).toContain("Locate any prominent objects of interest");
    });

    it("falls back to default mode if an invalid mode is passed", () => {
      // @ts-expect-error test fallback for unexpected mode value
      const prompt = buildVisionPrompt("non_existent_mode");
      expect(prompt).toBe(VISION_MODES.describe_scene.prompt);
    });
  });
});
