/**
 * Real-time Camera Framing Guidance Analyzer
 *
 * Pure, dependency-free frame evaluator for blind and low-vision users.
 * Downscales frames to <= 160px wide and evaluates brightness, Laplacian
 * sharpness, and frame-to-frame stability so guidance can run at ~2-3 FPS
 * without blocking the UI thread.
 */

export interface ImageDataLike {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export type BrightnessStatus = "too_dark" | "too_bright" | "ok";
export type SharpnessStatus = "blurry" | "ok";

export interface FrameAnalysisResult {
  brightness: BrightnessStatus;
  sharpness: SharpnessStatus;
  stable: boolean;
  readyToCapture: boolean;
  meanBrightness: number;
  sharpnessScore: number;
  motionDelta: number;
  guidanceMessage: string;
  gray: Uint8Array;
  width: number;
  height: number;
}

export const MAX_ANALYSIS_WIDTH = 160;
export const DARK_THRESHOLD = 45;
export const BRIGHT_THRESHOLD = 220;
export const SHARPNESS_THRESHOLD = 40;
export const MOTION_DELTA_THRESHOLD = 12;

export function analyzeFrame(
  frame: ImageDataLike,
  previousGray?: Uint8Array | null
): FrameAnalysisResult {
  const srcW = Math.max(0, Math.floor(frame.width));
  const srcH = Math.max(0, Math.floor(frame.height));

  if (srcW === 0 || srcH === 0 || frame.data.length < srcW * srcH * 4) {
    return {
      brightness: "too_dark",
      sharpness: "blurry",
      stable: false,
      readyToCapture: false,
      meanBrightness: 0,
      sharpnessScore: 0,
      motionDelta: Number.POSITIVE_INFINITY,
      guidanceMessage: "Too dark. Move to brighter light.",
      gray: new Uint8Array(0),
      width: 0,
      height: 0,
    };
  }

  const scale = srcW > MAX_ANALYSIS_WIDTH ? MAX_ANALYSIS_WIDTH / srcW : 1;
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));
  const count = outW * outH;
  const gray = new Uint8Array(count);

  let brightnessSum = 0;
  for (let y = 0; y < outH; y++) {
    const srcY = Math.min(srcH - 1, Math.floor((y * srcH) / outH));
    for (let x = 0; x < outW; x++) {
      const srcX = Math.min(srcW - 1, Math.floor((x * srcW) / outW));
      const rgbaIdx = (srcY * srcW + srcX) * 4;
      const r = frame.data[rgbaIdx] ?? 0;
      const g = frame.data[rgbaIdx + 1] ?? 0;
      const b = frame.data[rgbaIdx + 2] ?? 0;
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      gray[y * outW + x] = lum;
      brightnessSum += lum;
    }
  }

  const meanBrightness = brightnessSum / count;
  const brightness: BrightnessStatus =
    meanBrightness < DARK_THRESHOLD
      ? "too_dark"
      : meanBrightness > BRIGHT_THRESHOLD
        ? "too_bright"
        : "ok";

  // 4-neighbor Laplacian variance across interior pixels
  let lapSum = 0;
  let lapSumSq = 0;
  let lapCount = 0;
  for (let y = 1; y < outH - 1; y++) {
    for (let x = 1; x < outW - 1; x++) {
      const idx = y * outW + x;
      const center = gray[idx] ?? 0;
      const left = gray[idx - 1] ?? 0;
      const right = gray[idx + 1] ?? 0;
      const up = gray[idx - outW] ?? 0;
      const down = gray[idx + outW] ?? 0;
      const lap = 4 * center - left - right - up - down;
      lapSum += lap;
      lapSumSq += lap * lap;
      lapCount++;
    }
  }

  const sharpnessScore =
    lapCount > 0 ? lapSumSq / lapCount - (lapSum / lapCount) ** 2 : 0;
  const sharpness: SharpnessStatus =
    sharpnessScore < SHARPNESS_THRESHOLD ? "blurry" : "ok";

  let motionDelta = Number.POSITIVE_INFINITY;
  let stable = false;
  if (previousGray && previousGray.length === count) {
    let diffSum = 0;
    for (let i = 0; i < count; i++) {
      diffSum += Math.abs((gray[i] ?? 0) - (previousGray[i] ?? 0));
    }
    motionDelta = diffSum / count;
    stable = motionDelta < MOTION_DELTA_THRESHOLD;
  }

  const readyToCapture =
    brightness === "ok" && sharpness === "ok" && stable;

  let guidanceMessage: string;
  if (brightness === "too_dark") {
    guidanceMessage = "Too dark. Move to brighter light.";
  } else if (brightness === "too_bright") {
    guidanceMessage = "Too bright. Reduce glare or tilt slightly.";
  } else if (sharpness === "blurry") {
    guidanceMessage = "Image is blurry. Hold the camera steady.";
  } else if (!stable) {
    guidanceMessage = "Hold steady to align the frame.";
  } else {
    guidanceMessage = "Frame steady and clear. Ready to capture.";
  }

  return {
    brightness,
    sharpness,
    stable,
    readyToCapture,
    meanBrightness,
    sharpnessScore,
    motionDelta,
    guidanceMessage,
    gray,
    width: outW,
    height: outH,
  };
}
