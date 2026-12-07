/**
 * VisionAssistantPage — Point camera at anything, AI describes it.
 * Large capture button, accessible vision mode selector, description panel,
 * upload alternative, history, and structured Reader/Tactile handoff.
 */

import { useRef, useEffect, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useVisionAssistant } from "./useVisionAssistant";
import {
  VISION_MODE_LIST,
  VISION_MODES,
} from "./visionModes";
import { Button } from "@/components/Button";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { Skeleton } from "@/components/Skeleton";
import { IconUpload, IconRefresh, IconCaptureCircle } from "@/components/Icons";
import { PageShell } from "@/components/PageShell";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { useSettingsStore } from "@/core/store/settingsStore";
import { pushTactileHandoff } from "@/modules/tactile-output/inputAdapters";
import {
  MODULE_VOICE_ACTION_EVENT,
  takePendingVoiceAction,
  type VoiceAction,
} from "@/modules/voice-nav/voiceActions";
import { createDocumentFromVision } from "../../core/document/AccessibleDocument";

// Recognize camera-permission errors by their user-facing text.
// useVisionAssistant emits explainCameraError() strings; keep this in sync.
function isPermissionDenied(message: string | null): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return lower.includes("permission") && (lower.includes("denied") || lower.includes("blocked"));
}

export default function VisionAssistantPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const announce = useAnnounce();
  const setSetupStatus = useSettingsStore((s) => s.setSetupStatus);
  const offlineOcrOnly = useSettingsStore((s) => s.offlineOcrOnly);
  const setOfflineOcrOnly = useSettingsStore((s) => s.setOfflineOcrOnly);

  const {
    state,
    mode,
    setMode,
    target,
    setTarget,
    description,
    document: visionDoc,
    triage,
    resultProviderLabel,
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
  } = useVisionAssistant();

  useEffect(() => {
    if (videoRef.current) {
      startCamera(videoRef.current);
    }
    announce("AI Vision is ready. Point your camera at something and tap the capture button.");
    speechEngine.speak(
      "AI Vision is ready. Point your camera at something and tap the large capture button at the bottom."
    );

    return () => stopCamera();
  }, [startCamera, stopCamera, announce]);

  useEffect(() => {
    function runVisionVoiceAction(action: VoiceAction | undefined) {
      if (!action) return;
      if (action === "capture_image") {
        void captureAndDescribe();
      } else if (action === "vision_mode_scene") {
        setMode("describe_scene");
      } else if (action === "vision_mode_text") {
        setMode("read_text");
      } else if (action === "vision_mode_document") {
        setMode("understand_document");
      } else if (action === "vision_mode_layout") {
        setMode("explain_layout");
      } else if (action === "vision_mode_find") {
        setMode("find_object");
      }
    }

    function handleVoiceAction(event: Event) {
      runVisionVoiceAction((event as CustomEvent<{ action: VoiceAction }>).detail?.action);
    }

    window.addEventListener(MODULE_VOICE_ACTION_EVENT, handleVoiceAction);
    const pending = takePendingVoiceAction(location.pathname);
    const timer = pending
      ? window.setTimeout(() => runVisionVoiceAction(pending), 1000)
      : null;
    return () => {
      window.removeEventListener(MODULE_VOICE_ACTION_EVENT, handleVoiceAction);
      if (timer != null) window.clearTimeout(timer);
    };
  }, [captureAndDescribe, setMode, location.pathname]);

  // Stop the camera the moment the tab/page is hidden — battery + privacy.
  // Restart it when the user returns, so the experience is seamless.
  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        stopCamera();
      } else if (document.visibilityState === "visible" && videoRef.current) {
        startCamera(videoRef.current);
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [startCamera, stopCamera]);

  // Reflect the latest camera attempt into setupStatus so the Settings page
  // and any future module-level UIs see a consistent permission picture.
  useEffect(() => {
    if (isPermissionDenied(error)) {
      setSetupStatus({ camera: "denied" });
    }
  }, [error, setSetupStatus]);

  const retryCamera = useCallback(() => {
    if (videoRef.current) {
      startCamera(videoRef.current);
    }
  }, [startCamera]);

  const openSetup = useCallback(() => {
    stopCamera();
    navigate("/onboarding?restart=1");
  }, [navigate, stopCamera]);

  const copyDescription = useCallback(async () => {
    if (!description) return;
    try {
      await navigator.clipboard.writeText(description);
      announce("Copied to clipboard");
      speechEngine.interrupt("Copied.");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = description;
      ta.setAttribute("aria-hidden", "true");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        announce("Copied to clipboard");
        speechEngine.interrupt("Copied.");
      } catch {
        announce("Could not copy. Clipboard access is blocked.");
        speechEngine.interrupt("Could not copy. Clipboard access is blocked.");
      }
      document.body.removeChild(ta);
    }
  }, [announce, description]);

  const sendToReader = useCallback(() => {
    if (!description) return;
    stopCamera();
    const doc =
      visionDoc ??
      createDocumentFromVision(description, {
        triage: triage ?? undefined,
        mode,
        source: "camera",
        title: `AI Vision (${VISION_MODES[mode]?.label ?? mode})`,
      });
    speechEngine.interrupt("Sending to Reader.");
    navigate("/reader", {
      state: {
        preload: {
          title: doc.metadata.title,
          text: description,
          source: "AI Vision",
          document: doc,
        },
      },
    });
  }, [description, visionDoc, triage, mode, navigate, stopCamera]);

  const sendToTactile = useCallback(() => {
    if (!description) return;
    const doc =
      visionDoc ??
      createDocumentFromVision(description, {
        triage: triage ?? undefined,
        mode,
        source: "camera",
        title: `AI Vision (${VISION_MODES[mode]?.label ?? mode})`,
      });
    pushTactileHandoff(doc, "AI Vision");
    speechEngine.interrupt("Sent to Tactile Lab.");
    stopCamera();
    navigate("/tactile-output");
  }, [description, visionDoc, triage, mode, navigate, stopCamera]);

  const handleFileUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) describeFromFile(file);
    },
    [describeFromFile]
  );

  const stateLabel = {
    idle: "Ready",
    capturing: "Capturing...",
    analyzing: "Analyzing...",
    speaking: "Speaking...",
  };

  return (
    <PageShell
      title="AI Vision"
      accent="yellow"
      onBack={() => {
        stopCamera();
        navigate("/");
      }}
      headerRight={
        <span className="text-sm text-stone-400" role="status">
          {stateLabel[state]}
        </span>
      }
      className="flex flex-col"
    >
      {/* Camera feed */}
      <div className="flex-1 relative bg-black" aria-busy={state === "analyzing"}>
        <video
          ref={videoRef}
          className="w-full h-full object-cover"
          aria-hidden="true"
          playsInline
          muted
        />

        {/* Error overlay */}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/85 p-6">
            <div className="max-w-sm w-full text-center">
              <p className="text-rose-300 text-base sm:text-lg leading-relaxed mb-5">{error}</p>
              {isPermissionDenied(error) ? (
                <div className="space-y-3">
                  <Button onClick={retryCamera} size="lg" className="w-full">
                    Try again
                  </Button>
                  <Button onClick={openSetup} variant="secondary" className="w-full">
                    Run setup again
                  </Button>
                  <p className="text-xs text-stone-400 leading-relaxed mt-3">
                    If the prompt doesn't reappear, allow camera access for this site in your
                    browser settings, then tap Try again.
                  </p>
                </div>
              ) : (
                <Button onClick={retryCamera} size="lg" className="w-full">
                  Try again
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mode Selection UI (Native Accessible Fieldset) */}
      <section
        className="bg-surface-1 border-t border-surface-border px-4 py-2.5"
        aria-label="Vision mode selection"
      >
        <fieldset className="max-w-lg mx-auto">
          <legend className="text-xs font-semibold text-stone-400 mb-1.5 uppercase tracking-wider">
            Vision mode
          </legend>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {VISION_MODE_LIST.map((def) => {
              const isSelected = mode === def.id;
              return (
                <label
                  key={def.id}
                  className={`min-h-touch flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer select-none transition-colors ${
                    isSelected
                      ? "bg-primary-500/20 border-primary-400 text-primary-200 font-semibold ring-1 ring-primary-400"
                      : "bg-surface-2 border-surface-border text-stone-300 hover:bg-surface-3"
                  }`}
                >
                  <input
                    type="radio"
                    name="vision-mode"
                    value={def.id}
                    checked={isSelected}
                    onChange={() => setMode(def.id)}
                    className="accent-primary-400 w-4 h-4 flex-shrink-0"
                    aria-describedby={`desc-${def.id}`}
                  />
                  <span className="text-xs sm:text-sm truncate">{def.shortLabel}</span>
                  <span id={`desc-${def.id}`} className="sr-only">
                    {def.description}
                  </span>
                </label>
              );
            })}
          </div>

          {mode === "find_object" && (
            <div className="mt-2.5 pt-2 border-t border-surface-border flex items-center gap-2">
              <label
                htmlFor="find-object-target"
                className="text-xs text-stone-300 whitespace-nowrap font-medium"
              >
                Item to find:
              </label>
              <input
                id="find-object-target"
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="e.g. water bottle, door, keyboard"
                className="w-full bg-surface-2 border border-surface-border rounded-md px-2.5 py-1.5 text-xs sm:text-sm text-stone-100 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-primary-400"
              />
            </div>
          )}
        </fieldset>

        {/* Camera Framing & Private Offline OCR Controls */}
        <div
          className="max-w-lg mx-auto mt-2.5 pt-2.5 border-t border-surface-border grid grid-cols-1 sm:grid-cols-2 gap-2"
          aria-label="Camera guidance and privacy controls"
        >
          <label className="flex items-center justify-between gap-3 min-h-touch px-3 py-1.5 rounded-lg bg-surface-2 border border-surface-border cursor-pointer focus-within:ring-2 focus-within:ring-primary-400">
            <div className="min-w-0">
              <span className="text-xs font-medium text-stone-100 block">
                Auto-Capture when steady
              </span>
              <span className="text-[11px] text-stone-300 block">
                Captures after 3 steady frames
              </span>
            </div>
            <span className="relative inline-flex shrink-0">
              <input
                type="checkbox"
                role="switch"
                aria-checked={autoCaptureEnabled}
                checked={autoCaptureEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAutoCaptureEnabled(next);
                  announce(
                    next
                      ? "Auto-capture when steady enabled."
                      : "Auto-capture when steady disabled.",
                    "polite"
                  );
                }}
                data-testid="vision-auto-capture-switch"
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none block w-11 h-6 rounded-full bg-surface-3 border border-surface-border peer-checked:bg-primary-500/40 peer-checked:border-primary-400/60 transition-colors"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-stone-300 peer-checked:bg-primary-200 peer-checked:translate-x-5 transition-all duration-200"
              />
            </span>
          </label>

          <label className="flex items-center justify-between gap-3 min-h-touch px-3 py-1.5 rounded-lg bg-surface-2 border border-surface-border cursor-pointer focus-within:ring-2 focus-within:ring-primary-400">
            <div className="min-w-0">
              <span className="text-xs font-medium text-stone-100 block">
                Private / Offline OCR Only
              </span>
              <span className="text-[11px] text-stone-300 block">
                On-device text reading, zero cloud calls
              </span>
            </div>
            <span className="relative inline-flex shrink-0">
              <input
                type="checkbox"
                role="switch"
                aria-checked={offlineOcrOnly}
                checked={offlineOcrOnly}
                onChange={(e) => {
                  const next = e.target.checked;
                  setOfflineOcrOnly(next);
                  announce(
                    next
                      ? "Private offline OCR enabled. Images stay on this device."
                      : "Private offline OCR disabled. Cloud AI active when online.",
                    "polite"
                  );
                }}
                data-testid="vision-offline-ocr-switch"
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none block w-11 h-6 rounded-full bg-surface-3 border border-surface-border peer-checked:bg-primary-500/40 peer-checked:border-primary-400/60 transition-colors"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-stone-300 peer-checked:bg-primary-200 peer-checked:translate-x-5 transition-all duration-200"
              />
            </span>
          </label>
        </div>

        {cameraActive && framingStatus && (
          <div
            aria-live="off"
            data-testid="vision-framing-status"
            className="max-w-lg mx-auto mt-2 px-3 py-1.5 rounded-lg bg-surface-2 border border-surface-border text-xs text-stone-200 flex items-center justify-between gap-2"
          >
            <span>{framingStatus.guidanceMessage}</span>
            <span className="font-mono text-[11px] text-stone-300">
              {framingStatus.readyToCapture ? "Ready" : "Adjusting"}
            </span>
          </div>
        )}
      </section>

      {/* Description panel */}
      {state === "analyzing" && (
        <div
          className="bg-surface-1 border-t border-surface-border px-4 py-4"
          aria-busy="true"
          data-testid="vision-analyzing-skeleton"
        >
          <div className="max-w-lg mx-auto">
            <Skeleton
              label={`Analyzing in ${VISION_MODES[mode]?.label ?? mode} mode. Description will appear here.`}
              lines={3}
            />
          </div>
        </div>
      )}

      {!description && state !== "analyzing" && !error && history.length === 0 && (
        <div
          className="bg-surface-1 border-t border-surface-border px-4 py-4"
          role="status"
          aria-live="polite"
        >
          <p className="max-w-lg mx-auto text-sm text-stone-400 text-center leading-relaxed">
            No descriptions yet. Point your camera at something and tap the large capture button,
            or tap Upload to pick a photo.
          </p>
        </div>
      )}

      {description && (
        <div className="bg-surface-1 border-t border-surface-border px-4 py-4 max-h-64 overflow-y-auto">
          <div className="max-w-lg mx-auto">
            {/* Grounded Warning Alert (Section 11) */}
            {triage?.hasGroundedWarning && triage.groundedWarningText && (
              <div
                role="alert"
                className="p-3 mb-3 rounded-lg border-l-4 border-amber-500 bg-amber-950/40 text-amber-200 text-sm leading-relaxed"
              >
                <p>
                  <strong>Warning:</strong> {triage.groundedWarningText}
                </p>
              </div>
            )}

            {/* Advisory Scene Priority Note (Section 24 approved terms) */}
            {!triage?.hasGroundedWarning && triage?.priority === 1 && (
              <div
                role="status"
                className="p-2 mb-3 rounded border border-surface-border bg-surface-2 text-stone-300 text-xs"
              >
                <p>
                  <strong>Important scene information:</strong> Prioritized observation.
                </p>
              </div>
            )}

            {/* Tactile recommendation hint (Section 16) */}
            {tactileRecommendation && (
              <div
                role="status"
                className="bg-primary-950/40 border border-primary-400/40 rounded-lg p-2.5 mb-3 text-xs text-primary-200 flex items-center justify-between gap-2"
              >
                <span>{tactileRecommendation}</span>
                <button
                  onClick={sendToTactile}
                  className="underline hover:text-white font-medium whitespace-nowrap ml-2"
                >
                  Explore in Tactile Lab
                </button>
              </div>
            )}

            {resultProviderLabel && (
              <div className="mb-2 flex items-center gap-2">
                <span
                  data-testid="vision-provider-badge"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-surface-2 text-stone-200 border border-surface-border"
                >
                  Source: {resultProviderLabel}
                </span>
              </div>
            )}

            <div className="flex items-start justify-between gap-2 mb-3">
              <p className="text-stone-200 text-base leading-relaxed flex-1">{description}</p>
              <Button
                variant="ghost"
                onClick={repeatDescription}
                aria-label="Repeat description"
                className="flex-shrink-0"
              >
                <IconRefresh className="w-5 h-5" />
              </Button>
            </div>

            {/* Handoff row — Copy / Send to Reader / Send to Tactile / Clear */}
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Description actions"
            >
              <button
                onClick={copyDescription}
                className="min-h-touch px-3 py-2 rounded-lg text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                Copy
              </button>
              <button
                onClick={sendToReader}
                className="min-h-touch px-3 py-2 rounded-lg text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                Send to Reader
              </button>
              <button
                onClick={sendToTactile}
                className="min-h-touch px-3 py-2 rounded-lg text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                Send to Tactile
              </button>
              <button
                onClick={clearHistory}
                className="min-h-touch px-3 py-2 rounded-lg text-sm font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-400/30 focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 ml-auto transition-colors"
                aria-label="Clear vision history"
              >
                Clear
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="bg-surface-0/95 border-t border-surface-border backdrop-blur px-4 py-4">
        <div className="flex items-center justify-center gap-4 max-w-lg mx-auto">
          {/* Upload button */}
          <Button
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload an image"
          >
            <IconUpload className="w-5 h-5 inline mr-1" /> Upload
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
            aria-hidden="true"
          />

          {/* Capture button — large and prominent */}
          <button
            onClick={() => captureAndDescribe()}
            disabled={state === "analyzing"}
            className={`
              w-20 h-20 rounded-full border-4
              flex items-center justify-center
              text-3xl font-bold transition-colors
              focus-visible:ring-4 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-900
              ${
                state === "analyzing"
                  ? "bg-gray-600 border-gray-500 cursor-wait"
                  : "bg-white border-primary-400 hover:bg-primary-100 active:bg-primary-200"
              }
            `}
            aria-label={
              state === "analyzing"
                ? "Analyzing image, please wait"
                : `Capture and describe in ${VISION_MODES[mode]?.label ?? mode} mode`
            }
          >
            {state === "analyzing" ? (
              <LoadingSpinner size="sm" label="" />
            ) : (
              <IconCaptureCircle className="w-12 h-12 text-primary-600" />
            )}
          </button>

          {/* Repeat button */}
          <Button
            variant="secondary"
            onClick={repeatDescription}
            disabled={!description}
            aria-label="Repeat last description"
          >
            <IconRefresh className="w-5 h-5 inline mr-1" /> Repeat
          </Button>
        </div>
      </div>

      {/* History */}
      {history.length > 1 && (
        <div className="bg-surface-1 border-t border-surface-border px-4 py-3">
          <details className="max-w-3xl mx-auto">
            <summary className="text-sm text-stone-400 cursor-pointer min-h-touch flex items-center select-none rounded-lg focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0">
              Previous descriptions ({history.length})
            </summary>
            <ul className="mt-2 space-y-2">
              {history.map((entry) => (
                <li key={entry.id}>
                  <button
                    onClick={() => speechEngine.interrupt(entry.description)}
                    className="w-full text-left bg-surface-2 border border-surface-border rounded-xl p-3 text-sm text-stone-300 hover:bg-surface-3 min-h-touch transition-colors focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
                    aria-label={`Replay (${VISION_MODES[entry.mode]?.label ?? entry.mode}): ${entry.description.slice(0, 50)}...`}
                  >
                    <div className="flex items-center justify-between text-xs text-stone-500 mb-1">
                      <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                      <span className="font-medium text-stone-400">
                        {VISION_MODES[entry.mode]?.shortLabel ?? entry.mode}
                      </span>
                    </div>
                    {entry.description.slice(0, 150)}
                    {entry.description.length > 150 ? "..." : ""}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </PageShell>
  );
}
