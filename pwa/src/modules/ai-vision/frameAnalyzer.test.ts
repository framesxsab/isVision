import { describe, expect, it } from "vitest";
import {
  analyzeFrame,
  MAX_ANALYSIS_WIDTH,
  type ImageDataLike,
} from "./frameAnalyzer";

function makeSolidFrame(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number
): ImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  return { data, width, height };
}

function makeSharpCheckerboardFrame(
  width: number,
  height: number,
  low = 70,
  high = 190
): ImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const val = (x + y) % 2 === 0 ? high : low;
      const idx = (y * width + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  return { data, width, height };
}

describe("frameAnalyzer", () => {
  it("flags dark frames as too_dark", () => {
    const dark = makeSolidFrame(80, 60, 15, 15, 15);
    const res = analyzeFrame(dark);
    expect(res.brightness).toBe("too_dark");
    expect(res.readyToCapture).toBe(false);
    expect(res.guidanceMessage.toLowerCase()).toContain("dark");
  });

  it("flags overexposed frames as too_bright", () => {
    const bright = makeSolidFrame(80, 60, 245, 245, 245);
    const res = analyzeFrame(bright);
    expect(res.brightness).toBe("too_bright");
    expect(res.readyToCapture).toBe(false);
    expect(res.guidanceMessage.toLowerCase()).toContain("bright");
  });

  it("flags flat/uniform frames as blurry", () => {
    const flat = makeSolidFrame(80, 60, 128, 128, 128);
    const res = analyzeFrame(flat, null);
    expect(res.brightness).toBe("ok");
    expect(res.sharpness).toBe("blurry");
    expect(res.readyToCapture).toBe(false);
  });

  it("detects sharp frames and requires a steady previous frame for readyToCapture", () => {
    const sharp = makeSharpCheckerboardFrame(80, 60, 70, 190);

    // First frame has no previous frame -> not yet stable
    const first = analyzeFrame(sharp, null);
    expect(first.brightness).toBe("ok");
    expect(first.sharpness).toBe("ok");
    expect(first.stable).toBe(false);
    expect(first.readyToCapture).toBe(false);

    // Second identical frame -> steady and readyToCapture
    const second = analyzeFrame(sharp, first.gray);
    expect(second.brightness).toBe("ok");
    expect(second.sharpness).toBe("ok");
    expect(second.stable).toBe(true);
    expect(second.readyToCapture).toBe(true);
    expect(second.motionDelta).toBe(0);
  });

  it("flags moving frames as unstable", () => {
    const frameA = makeSharpCheckerboardFrame(80, 60, 60, 200);
    const frameB = makeSharpCheckerboardFrame(80, 60, 200, 60); // inverted phase = high motion delta

    const first = analyzeFrame(frameA, null);
    const second = analyzeFrame(frameB, first.gray);
    expect(second.stable).toBe(false);
    expect(second.readyToCapture).toBe(false);
    expect(second.motionDelta).toBeGreaterThan(20);
  });

  it("downscales frames wider than 160px while preserving aspect ratio", () => {
    const large = makeSharpCheckerboardFrame(640, 480, 70, 190);
    const res = analyzeFrame(large);
    expect(res.width).toBe(MAX_ANALYSIS_WIDTH);
    expect(res.height).toBe(120);
    expect(res.gray.length).toBe(160 * 120);
  });
});
