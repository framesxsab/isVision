/**
 * useVisionAssistant — Camera capture → AI description → Jev triage → Speech pipeline.
 *
 * Implements Articles 10, 18, and 30 of the isVision Production Engineering Master Instructions,
 * and Step 11:
 * - Task-oriented vision execution across 5 standardized modes.
 * - Single source of truth for prompts (visionModes.ts) with prompt injection defenses.
 * - Normalized Jev System One triage integration with timeout isolation and fallbacks.
 * - Grounded anti-hallucination warning enforcement (no invented warnings).
 * - Canonical AccessibleDocument conversion for structured cross-modal handoff.
 * - Privacy-safe telemetry metrics without sensitive image or text logging.
 */

import { useState, useCallback, useRef, useEffect } from "react";
import {
  describeVisualSceneWithFallback,
  triageVisualScene,
  type VisionDescriptionWithProvider,
  type VisionProviderSource,
  type VisionSourceLabel,
  type VisionTriage,
} from "@/core/ai/visionProvider";
import {
  terminateOfflineOcrWorker,
  type OcrImageDimensions,
  type OcrLineBox,
  type OcrNormalizedBox,
} from "@/core/ai/offlineOcrProvider";
import {
  buildFallbackSpatialLines,
  useOcrLayoutStore,
  type CapturedOcrLayout,
} from "@/core/document/ocrLayoutSession";
import { KIOSK_WIPE_EVENT } from "@/core/privacy/kioskSession";
import {
  analyzeFrame,
  MAX_ANALYSIS_WIDTH,
} from "./frameAnalyzer";
import {
  type VisionMode,
  VISION_MODES,
  DEFAULT_VISION_MODE,
  buildVisionPrompt,
} from "./visionModes";
import {
  createDocumentFromVision,
  type AccessibleDocument,
} from "@/core/document/AccessibleDocument";
import { recordVisionTelemetry } from "@/core/ai/visionTelemetry";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { earcons } from "@/core/audio/Earcons";
import { hapticEngine } from "@/core/haptics/HapticEngine";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { useSettingsStore } from "@/core/store/settingsStore";

export type VisionState = "idle" | "capturing" | "analyzing" | "speaking";

export interface FramingStatusSummary {
  guidanceMessage: string;
  readyToCapture: boolean;
}

export interface HistoryEntry {
  id: string;
  description: string;
  mode: VisionMode;
  timestamp: number;
  providerLabel?: VisionSourceLabel;
}

// How long to wait between the "hold still" prompt and the actual frame
// grab. Blind users can't see when the shutter fires, so we need to give
// them a real moment to stabilize the device after they tap capture.
const HOLD_STILL_DELAY_MS = 700;

// Minimum sharpness score (variance of Laplacian) before we accept a frame.
const MIN_SHARPNESS = 10;

// Framing guidance cadence (~2.5 FPS) and spoken/ARIA debounce (>= 2.5s).
const FRAMING_INTERVAL_MS = 400;
const GUIDANCE_DEBOUNCE_MS = 2500;
const AUTO_CAPTURE_STEADY_FRAMES = 3;

export function useVisionAssistant() {
  const [state, setState] = useState<VisionState>("idle");
  const [mode, setModeState] = useState<VisionMode>(DEFAULT_VISION_MODE);
  const [target, setTarget] = useState<string>("");
  const [description, setDescription] = useState("");
  const [document, setDocument] = useState<AccessibleDocument | null>(null);
  const [triage, setTriage] = useState<VisionTriage | null>(null);
  const [tactileRecommendation, setTactileRecommendation] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [framingStatus, setFramingStatus] = useState<FramingStatusSummary | null>(null);
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(false);
  const [resultProviderLabel, setResultProviderLabel] = useState<VisionSourceLabel | null>(null);
  const [providerFallbackNotice, setProviderFallbackNotice] = useState<string | null>(null);
  const [ocrLayout, setOcrLayout] = useState<CapturedOcrLayout | null>(null);
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);

  const announce = useAnnounce();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const captureAbortRef = useRef<AbortController | null>(null);
  const lastCapturedImageRef = useRef<string | null>(null);
  const retainHistory = useSettingsStore((s) => s.visionRetainHistory);
  const retainHistoryRef = useRef(retainHistory);
  retainHistoryRef.current = retainHistory;
  const offlineOcrOnly = useSettingsStore((s) => s.offlineOcrOnly);
  const offlineOcrOnlyRef = useRef(offlineOcrOnly);
  offlineOcrOnlyRef.current = offlineOcrOnly;
  const kioskMode = useSettingsStore((s) => s.kioskMode);
  const kioskModeRef = useRef(kioskMode);
  kioskModeRef.current = kioskMode;
  const localVlmEnabled = useSettingsStore((s) => s.localVlmEnabled);
  const localVlmEnabledRef = useRef(localVlmEnabled);
  localVlmEnabledRef.current = localVlmEnabled;

  const autoCaptureRef = useRef(autoCaptureEnabled);
  autoCaptureRef.current = autoCaptureEnabled;
  const stateRef = useRef(state);
  stateRef.current = state;
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const steadyFramesRef = useRef(0);
  const lastGuidanceAtRef = useRef(0);
  const lastGuidanceTextRef = useRef("");
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const targetRef = useRef(target);
  targetRef.current = target;

  const setMode = useCallback(
    (newMode: VisionMode, options?: { silent?: boolean }) => {
      setModeState(newMode);
      const def = VISION_MODES[newMode] ?? VISION_MODES[DEFAULT_VISION_MODE];
      if (!options?.silent) {
        announce(def.spokenConfirmation);
        speechEngine.interrupt(def.spokenConfirmation);
      }
    },
    [announce]
  );

  const startCamera = useCallback(async (video: HTMLVideoElement) => {
    videoRef.current = video;

    const attempts: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      },
      { video: { facingMode: { ideal: "environment" } }, audio: false },
      { video: true, audio: false },
    ];

    let stream: MediaStream | null = null;
    let lastErr: unknown;
    for (const constraints of attempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastErr = err;
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") break;
      }
    }

    if (!stream) {
      const msg = explainCameraError(lastErr);
      setError(msg);
      speechEngine.interrupt(msg);
      return;
    }

    try {
      video.srcObject = stream;
      video.setAttribute("playsinline", "true");
      await video.play();

      if (video.readyState < 2) {
        await new Promise<void>((resolve) => {
          const onReady = () => {
            video.removeEventListener("loadeddata", onReady);
            resolve();
          };
          video.addEventListener("loadeddata", onReady);
        });
      }

      const track = stream.getVideoTracks()[0];
      setCameraActive(true);
      setError(null);
      if (track && "getCapabilities" in track) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const caps = (track as any).getCapabilities?.() ?? {};
          const wanted: Record<string, unknown> = {};
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
            wanted.focusMode = "continuous";
          }
          if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes("continuous")) {
            wanted.exposureMode = "continuous";
          }
          if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes("continuous")) {
            wanted.whiteBalanceMode = "continuous";
          }
          if (Object.keys(wanted).length > 0) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await (track as any).applyConstraints?.({ advanced: [wanted] });
          }
        } catch {
          // Best effort constraint application
        }
      }
    } catch (err) {
      const msg = explainCameraError(err);
      setError(msg);
      speechEngine.interrupt(msg);
    }
  }, []);

  const stopCamera = useCallback(() => {
    captureAbortRef.current?.abort();
    captureAbortRef.current = null;
    setCameraActive(false);
    setFramingStatus(null);
    prevGrayRef.current = null;
    steadyFramesRef.current = 0;
    if (videoRef.current?.srcObject) {
      const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
      tracks.forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      void terminateOfflineOcrWorker();
    };
  }, []);

  const processVisionResult = useCallback(
    async ({
      rawDescription,
      activeMode,
      activeTarget,
      source,
      visionProvider,
      providerLabel,
      visionDurationMs,
      captureStartMs,
      abortSignal,
      ocrConfidence: resultOcrConfidence,
      ocrLines,
      ocrWords,
      imageDimensions,
    }: {
      rawDescription: string;
      activeMode: VisionMode;
      activeTarget?: string;
      source: "camera" | "upload";
      visionProvider: VisionProviderSource;
      providerLabel: VisionSourceLabel;
      visionDurationMs: number;
      captureStartMs: number;
      abortSignal: AbortSignal;
      ocrConfidence?: number;
      ocrLines?: OcrLineBox[];
      ocrWords?: OcrNormalizedBox[];
      imageDimensions?: OcrImageDimensions | null;
    }) => {
      setDescription(rawDescription);
      setResultProviderLabel(providerLabel);
      setOcrConfidence(typeof resultOcrConfidence === "number" ? resultOcrConfidence : null);
      setError(null);

      const spatialLines =
        ocrLines && ocrLines.length > 0
          ? ocrLines
          : buildFallbackSpatialLines(rawDescription);
      const capturedLayout: CapturedOcrLayout = {
        id: `ocr-${Date.now().toString(36)}`,
        title: `AI Vision (${VISION_MODES[activeMode]?.label ?? activeMode})`,
        text: rawDescription,
        confidence: typeof resultOcrConfidence === "number" ? resultOcrConfidence : 85,
        lines: spatialLines,
        words: ocrWords ?? [],
        imageDimensions: imageDimensions ?? null,
        capturedAt: Date.now(),
      };
      setOcrLayout(capturedLayout);
      useOcrLayoutStore.getState().setActiveLayout(capturedLayout);

      const triageStart = performance.now();
      const triageResult = await triageVisualScene(
        { description: rawDescription, mode: activeMode, source },
        abortSignal
      );
      const triageDurationMs = performance.now() - triageStart;
      setTriage(triageResult);

      const docStart = performance.now();
      const doc = createDocumentFromVision(rawDescription, {
        triage: triageResult,
        mode: activeMode,
        source,
        title: `AI Vision (${VISION_MODES[activeMode]?.label ?? activeMode})`,
      });
      const docDurationMs = performance.now() - docStart;
      setDocument(doc);

      const entry: HistoryEntry = {
        id: Date.now().toString(),
        description: rawDescription,
        mode: activeMode,
        timestamp: Date.now(),
        providerLabel,
      };
      const maxHistory = retainHistoryRef.current && !kioskModeRef.current ? 10 : 1;
      setHistory((prev) => [entry, ...prev].slice(0, maxHistory));

      // Tactile recommendation hint (Section 16: purely advisory)
      if (triageResult.tactileBenefit >= 0.7 || activeMode === "explain_layout") {
        setTactileRecommendation(
          "This result contains spatial structure. Tactile exploration may be useful."
        );
      } else {
        setTactileRecommendation(null);
      }

      // Speech prioritization (Section 11 & 13)
      let spokenText = rawDescription;
      if (triageResult.hasGroundedWarning && triageResult.groundedWarningText) {
        earcons.error();
        spokenText = `Warning! ${triageResult.groundedWarningText}. ${rawDescription}`;
      } else if (triageResult.priority === 1) {
        earcons.warning();
        spokenText = `Important scene information: ${rawDescription}`;
      } else {
        earcons.success();
      }

      if (activeMode === "find_object" && activeTarget) {
        if (!spokenText.toLowerCase().includes(activeTarget.toLowerCase())) {
          spokenText = `Searching for ${activeTarget}: ${spokenText}`;
        }
      }

      if (
        (activeMode === "read_text" || triageResult.hasText) &&
        !rawDescription.toLowerCase().includes("text")
      ) {
        spokenText += " Readable text detected in view.";
      }

      const speechStart = performance.now();
      const firstUsefulAudioMs = speechStart - captureStartMs;

      recordVisionTelemetry({
        vision_mode: activeMode,
        capture_source: source,
        vision_provider: visionProvider,
        vision_duration_ms: visionDurationMs,
        triage_duration_ms: triageDurationMs,
        triage_provider: triageResult.provider,
        triage_fallback: triageResult.provider === "fallback",
        document_conversion_ms: docDurationMs,
        speech_start_ms: firstUsefulAudioMs,
        total_first_useful_audio_ms: firstUsefulAudioMs,
      });

      setState("speaking");
      announce("Description ready");
      speechEngine.interrupt(spokenText);
      setState("idle");
    },
    [announce]
  );

  const runVisionWithSdkOrFallback = useCallback(
    async ({
      base64Image,
      prompt,
      activeMode,
      activeTarget,
      signal,
    }: {
      base64Image: string;
      prompt: string;
      activeMode: VisionMode;
      activeTarget?: string;
      signal: AbortSignal;
    }): Promise<VisionDescriptionWithProvider> => {
      lastCapturedImageRef.current = base64Image;

      if (localVlmEnabledRef.current && !kioskModeRef.current) {
        const { pluginRegistry } = await import("@/sdk/pluginRegistry");
        const vlmResult = await pluginRegistry.runVisionRecognition(
          "builtin.local-vlm-bridge",
          {
            image: base64Image,
            promptMode: activeMode,
            targetObject: activeTarget,
            signal,
          }
        );

        if (vlmResult.ok && vlmResult.data) {
          setProviderFallbackNotice(null);
          return {
            description: vlmResult.data.text,
            provider: "local_vlm",
            providerLabel: vlmResult.data.providerLabel,
          };
        }

        if (signal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }

        const fallbackMsg =
          "Local VLM unavailable. Switched automatically to Offline OCR.";
        setProviderFallbackNotice(fallbackMsg);
        announce(fallbackMsg, "polite");

        const ocrResult = await pluginRegistry.runVisionRecognition(
          "builtin.offline-ocr",
          {
            image: base64Image,
            promptMode: activeMode,
            signal,
          }
        );
        if (ocrResult.ok && ocrResult.data) {
          return {
            description: ocrResult.data.text,
            provider: "offline_ocr",
            providerLabel: "Offline OCR (On-Device)",
            ocrConfidence: ocrResult.data.confidence,
            ocrLines: ocrResult.data.boxes?.map((box, idx) => ({
              id: `ocr-line-${idx}`,
              x0: box.x0,
              y0: box.y0,
              x1: box.x1,
              y1: box.y1,
              text: box.text,
              confidence: box.confidence,
              blockIndex: 0,
              lineIndex: idx,
              words: [],
            })),
            imageDimensions: ocrResult.data.imageDimensions ?? null,
          };
        }

        throw new Error(
          ocrResult.error ||
            vlmResult.error ||
            "Both Local VLM and Offline OCR failed."
        );
      }

      setProviderFallbackNotice(null);
      return describeVisualSceneWithFallback({
        base64Image,
        context: prompt,
        mode: activeMode,
        offlineOcrOnly: offlineOcrOnlyRef.current,
        signal,
      });
    },
    [announce]
  );

  const captureAndDescribe = useCallback(
    async (customContext?: string) => {
      if (state === "analyzing" || state === "capturing") return;
      const video = videoRef.current;
      if (!video) return;

      if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        const msg = "Camera is still warming up. Please wait a moment and try again.";
        setError(msg);
        earcons.error();
        speechEngine.interrupt(msg);
        return;
      }

      const activeMode = modeRef.current;
      const activeTarget = targetRef.current;
      const captureStartMs = performance.now();

      setState("capturing");
      setError(null);
      earcons.capture();
      announce("Hold still");
      speechEngine.interrupt("Hold still.");

      await new Promise((resolve) => setTimeout(resolve, HOLD_STILL_DELAY_MS));

      if (!videoRef.current || videoRef.current.readyState < 2) {
        setState("idle");
        return;
      }

      const liveVideo = videoRef.current;
      const frame = await captureSharpFrame(liveVideo);
      if (!frame) {
        const msg =
          "Image was too blurry to use. Please hold the camera steady and try again.";
        setError(msg);
        earcons.error();
        setState("idle");
        speechEngine.interrupt(msg);
        return;
      }

      setState("analyzing");
      announce("Analyzing image");
      speechEngine.interrupt("Analyzing.");

      const abort = new AbortController();
      captureAbortRef.current = abort;

      try {
        const prompt =
          customContext || buildVisionPrompt(activeMode, { target: activeTarget });
        const visionStart = performance.now();
        const result = await runVisionWithSdkOrFallback({
          base64Image: frame.base64,
          prompt,
          activeMode,
          activeTarget,
          signal: abort.signal,
        });
        const visionDurationMs = performance.now() - visionStart;

        if (abort.signal.aborted) return;

        await processVisionResult({
          rawDescription: result.description,
          activeMode,
          activeTarget,
          source: "camera",
          visionProvider: result.provider,
          providerLabel: result.providerLabel,
          visionDurationMs,
          captureStartMs,
          abortSignal: abort.signal,
          ocrConfidence: result.ocrConfidence,
          ocrLines: result.ocrLines,
          ocrWords: result.ocrWords,
          imageDimensions: result.imageDimensions,
        });
      } catch (err) {
        if (abort.signal.aborted) return;
        const msg =
          err instanceof Error && err.name === "TimeoutError"
            ? "Vision service took too long. Check your connection and try again."
            : err instanceof Error
              ? `Error: ${err.message}`
              : "Could not analyze image. Check your internet connection.";
        setError(msg);
        earcons.error();
        setState("idle");
        speechEngine.interrupt(msg);

        recordVisionTelemetry({
          vision_mode: activeMode,
          capture_source: "camera",
          vision_provider: "nvidia",
          vision_duration_ms: performance.now() - captureStartMs,
          triage_duration_ms: 0,
          triage_provider: "none",
          triage_fallback: true,
          document_conversion_ms: 0,
          speech_start_ms: 0,
          total_first_useful_audio_ms: 0,
          error_class: err instanceof Error ? err.name : "UnknownError",
        });
      } finally {
        if (captureAbortRef.current === abort) captureAbortRef.current = null;
      }
    },
    [state, announce, processVisionResult, runVisionWithSdkOrFallback]
  );

  const describeFromFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) {
        const msg = "That file is not an image. Please pick a JPEG or PNG.";
        setError(msg);
        speechEngine.interrupt(msg);
        return;
      }

      const activeMode = modeRef.current;
      const activeTarget = targetRef.current;
      const captureStartMs = performance.now();

      setState("analyzing");
      setError(null);
      announce("Analyzing uploaded image");
      speechEngine.interrupt("Analyzing uploaded image.");

      const abort = new AbortController();
      captureAbortRef.current = abort;

      try {
        const base64 = await fileToBase64(file);
        if (abort.signal.aborted) return;

        const prompt = buildVisionPrompt(activeMode, { target: activeTarget });
        const visionStart = performance.now();
        const result = await runVisionWithSdkOrFallback({
          base64Image: base64,
          prompt,
          activeMode,
          activeTarget,
          signal: abort.signal,
        });
        const visionDurationMs = performance.now() - visionStart;

        if (abort.signal.aborted) return;

        await processVisionResult({
          rawDescription: result.description,
          activeMode,
          activeTarget,
          source: "upload",
          visionProvider: result.provider,
          providerLabel: result.providerLabel,
          visionDurationMs,
          captureStartMs,
          abortSignal: abort.signal,
          ocrConfidence: result.ocrConfidence,
          ocrLines: result.ocrLines,
          ocrWords: result.ocrWords,
          imageDimensions: result.imageDimensions,
        });
      } catch (err) {
        if (abort.signal.aborted) return;
        const msg =
          err instanceof Error && err.name === "TimeoutError"
            ? "Vision service took too long. Check your connection and try again."
            : err instanceof Error
              ? `Error: ${err.message}`
              : "Could not analyze image.";
        setError(msg);
        setState("idle");
        speechEngine.interrupt(msg);

        recordVisionTelemetry({
          vision_mode: activeMode,
          capture_source: "upload",
          vision_provider: "nvidia",
          vision_duration_ms: performance.now() - captureStartMs,
          triage_duration_ms: 0,
          triage_provider: "none",
          triage_fallback: true,
          document_conversion_ms: 0,
          speech_start_ms: 0,
          total_first_useful_audio_ms: 0,
          error_class: err instanceof Error ? err.name : "UnknownError",
        });
      } finally {
        if (captureAbortRef.current === abort) captureAbortRef.current = null;
      }
    },
    [announce, processVisionResult, runVisionWithSdkOrFallback]
  );

  const repeatDescription = useCallback(() => {
    if (description) {
      speechEngine.interrupt(description);
    } else {
      speechEngine.interrupt("No description available. Capture an image first.");
    }
  }, [description]);

  const getLastCapturedImage = useCallback(() => lastCapturedImageRef.current, []);

  const clearHistory = useCallback(() => {
    lastCapturedImageRef.current = null;
    setDescription("");
    setDocument(null);
    setTriage(null);
    setResultProviderLabel(null);
    setProviderFallbackNotice(null);
    setTactileRecommendation(null);
    setOcrLayout(null);
    setOcrConfidence(null);
    useOcrLayoutStore.getState().clearLayout();
    setHistory([]);
    setError(null);
    announce("Vision history cleared");
    speechEngine.interrupt("Vision history cleared.");
  }, [announce]);

  useEffect(() => {
    function handleWipe() {
      lastCapturedImageRef.current = null;
      setDescription("");
      setDocument(null);
      setTriage(null);
      setResultProviderLabel(null);
      setProviderFallbackNotice(null);
      setTactileRecommendation(null);
      setOcrLayout(null);
      setOcrConfidence(null);
      setHistory([]);
      setError(null);
    }
    window.addEventListener(KIOSK_WIPE_EVENT, handleWipe);
    return () => window.removeEventListener(KIOSK_WIPE_EVENT, handleWipe);
  }, []);

  // Real-time framing guidance loop (~2.5 FPS) while camera preview is active.
  useEffect(() => {
    if (!cameraActive) return;

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || stateRef.current !== "idle") return;
      if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return;
      }

      const scale = Math.min(1, MAX_ANALYSIS_WIDTH / video.videoWidth);
      const targetW = Math.max(16, Math.round(video.videoWidth * scale));
      const targetH = Math.max(16, Math.round(video.videoHeight * scale));

      let canvas = analysisCanvasRef.current;
      if (!canvas) {
        canvas = window.document.createElement("canvas");
        analysisCanvasRef.current = canvas;
      }
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, targetW, targetH);
      const imageData = ctx.getImageData(0, 0, targetW, targetH);
      const analysis = analyzeFrame(imageData, prevGrayRef.current);
      prevGrayRef.current = analysis.gray;
      setFramingStatus((prev) => {
        if (
          prev &&
          prev.guidanceMessage === analysis.guidanceMessage &&
          prev.readyToCapture === analysis.readyToCapture
        ) {
          return prev;
        }
        return {
          guidanceMessage: analysis.guidanceMessage,
          readyToCapture: analysis.readyToCapture,
        };
      });

      const now = Date.now();
      const shouldAnnounce =
        now - lastGuidanceAtRef.current >= GUIDANCE_DEBOUNCE_MS &&
        (analysis.guidanceMessage !== lastGuidanceTextRef.current ||
          now - lastGuidanceAtRef.current >= GUIDANCE_DEBOUNCE_MS * 2);

      if (shouldAnnounce) {
        lastGuidanceAtRef.current = now;
        lastGuidanceTextRef.current = analysis.guidanceMessage;
        announce(analysis.guidanceMessage, "polite");
        speechEngine.speak(analysis.guidanceMessage, {
          priority: "status",
          remember: false,
        });
      }

      if (autoCaptureRef.current) {
        if (analysis.readyToCapture) {
          steadyFramesRef.current += 1;
          if (steadyFramesRef.current >= AUTO_CAPTURE_STEADY_FRAMES) {
            steadyFramesRef.current = 0;
            earcons.capture();
            hapticEngine.vibrate([40]);
            void captureAndDescribe();
          }
        } else {
          steadyFramesRef.current = 0;
        }
      } else {
        steadyFramesRef.current = 0;
      }
    }, FRAMING_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [cameraActive, announce, captureAndDescribe]);

  return {
    state,
    mode,
    setMode,
    target,
    setTarget,
    description,
    document,
    triage,
    resultProviderLabel,
    providerFallbackNotice,
    ocrLayout,
    ocrConfidence,
    getLastCapturedImage,
    tactileRecommendation,
    framingStatus,
    autoCaptureEnabled,
    setAutoCaptureEnabled,
    cameraActive,
    history,
    error,
    startCamera,
    stopCamera,
    captureAndDescribe,
    describeFromFile,
    repeatDescription,
    clearHistory,
  };
}

async function captureSharpFrame(
  video: HTMLVideoElement
): Promise<{ base64: string; sharpness: number } | null> {
  const maxDim = 1600;
  const scale = Math.min(
    maxDim / video.videoWidth,
    maxDim / video.videoHeight,
    1
  );
  const width = Math.round(video.videoWidth * scale);
  const height = Math.round(video.videoHeight * scale);

  let best: { base64: string; sharpness: number } | null = null;

  for (let i = 0; i < 3; i++) {
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 150));
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) continue;

    ctx.drawImage(video, 0, 0, width, height);
    const sharpness = measureSharpness(ctx, width, height);
    const base64 = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
    if (!base64) continue;

    if (!best || sharpness > best.sharpness) {
      best = { base64, sharpness };
    }
  }

  if (!best) return null;
  if (best.sharpness < MIN_SHARPNESS) return null;
  return best;
}

function measureSharpness(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): number {
  const cropSize = Math.min(width, height, 300);
  const cx = Math.floor((width - cropSize) / 2);
  const cy = Math.floor((height - cropSize) / 2);
  const img = ctx.getImageData(cx, cy, cropSize, cropSize);
  const data = img.data;

  const gray = new Float32Array(cropSize * cropSize);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    gray[j] = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
  }

  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < cropSize - 1; y++) {
    for (let x = 1; x < cropSize - 1; x++) {
      const i = y * cropSize + x;
      const lap =
        4 * gray[i]! -
        gray[i - 1]! -
        gray[i + 1]! -
        gray[i - cropSize]! -
        gray[i + cropSize]!;
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }

  if (count === 0) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

function explainCameraError(err: unknown): string {
  if (!(err instanceof Error)) {
    return "Could not access the camera. Please grant camera permission.";
  }
  const name = err.name;
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in your browser settings and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found. Please connect a camera and try again.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "The camera is in use by another app. Close that app and try again.";
  }
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
    return "The camera does not support the requested resolution. Try a different device.";
  }
  if (name === "SecurityError") {
    return "Camera access is blocked. The page must be served over HTTPS or localhost.";
  }
  return `Could not access the camera: ${err.message}`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(",")[1];
      if (base64) resolve(base64);
      else reject(new Error("Failed to encode file"));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
