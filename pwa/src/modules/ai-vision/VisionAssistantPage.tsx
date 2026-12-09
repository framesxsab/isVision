/**
 * VisionAssistantPage — Point camera at anything, AI describes it.
 * Large capture button, accessible vision mode selector, description panel,
 * upload alternative, history, and structured Reader/Tactile handoff.
 */

import { useRef, useEffect, useCallback, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useVisionAssistant } from "./useVisionAssistant";
import {
  VISION_MODE_LIST,
  VISION_MODES,
} from "./visionModes";
import { Button } from "@/components/Button";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { Skeleton } from "@/components/Skeleton";
import { HighStakesSummaryPanel } from "@/components/HighStakesSummaryPanel";
import { OcrDocumentSurface } from "@/modules/touch-explorer/OcrDocumentSurface";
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
import {
  extractHighStakesSummary,
  prependKeyHighlightsToDocument,
} from "@/core/document/structuredExtractors";
import {
  detectCodesOpportunistically,
  extractCodesFromText,
  matchCapturedItem,
  type VaultItemCategory,
  type VaultItemMatch,
} from "@/core/vault/itemMatcher";
import {
  listKnownItems,
  saveKnownItem,
  VAULT_UPDATED_EVENT,
} from "@/core/vault/personalVaultStore";

import { KIOSK_WIPE_EVENT } from "@/core/privacy/kioskSession";
import type { VisionQaTurn } from "@/core/ai/visionFollowUpQa";

const QUICK_FOLLOWUP_QUESTIONS = [
  "What is the expiry date?",
  "What is the dosage?",
  "What is the total amount?",
  "Any warnings?",
] as const;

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
  const kioskMode = useSettingsStore((s) => s.kioskMode);
  const localVlmEnabled = useSettingsStore((s) => s.localVlmEnabled);
  const localVlmEndpoint = useSettingsStore((s) => s.localVlmEndpoint);
  const localVlmModel = useSettingsStore((s) => s.localVlmModel);
  const fontSize = useSettingsStore((s) => s.fontSize);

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
  } = useVisionAssistant();

  const [exploreLayoutOpen, setExploreLayoutOpen] = useState(false);
  const [clinicalSummaryOpen, setClinicalSummaryOpen] = useState(false);
  const [highStakesDismissed, setHighStakesDismissed] = useState(false);
  const [vaultMatch, setVaultMatch] = useState<VaultItemMatch | null>(null);
  const [detectedVaultCodes, setDetectedVaultCodes] = useState<string[]>([]);
  const [saveVaultOpen, setSaveVaultOpen] = useState(false);
  const [vaultLabelInput, setVaultLabelInput] = useState("");
  const [vaultNoteInput, setVaultNoteInput] = useState("");
  const [vaultCategoryInput, setVaultCategoryInput] =
    useState<VaultItemCategory>("personal");
  const [vaultCodesInput, setVaultCodesInput] = useState("");
  const [vaultSaveFeedback, setVaultSaveFeedback] = useState<string | null>(null);
  const [qaQuestion, setQaQuestion] = useState("");
  const [qaTurns, setQaTurns] = useState<VisionQaTurn[]>([]);
  const [qaBusy, setQaBusy] = useState(false);
  const lastAnnouncedMatchIdRef = useRef<string | null>(null);
  const saveVaultTriggerRef = useRef<HTMLButtonElement | null>(null);
  const saveVaultLabelRef = useRef<HTMLInputElement | null>(null);
  const exploreLayoutTriggerRef = useRef<HTMLButtonElement | null>(null);

  const highStakesExtraction = useMemo(
    () =>
      extractHighStakesSummary(description, {
        ocrConfidence: ocrConfidence ?? undefined,
      }),
    [description, ocrConfidence]
  );

  useEffect(() => {
    setExploreLayoutOpen(false);
    setHighStakesDismissed(false);
    setClinicalSummaryOpen(highStakesExtraction.kind !== "none");
    setSaveVaultOpen(false);
    setVaultSaveFeedback(null);
    setQaTurns([]);
    setQaQuestion("");
    setQaBusy(false);
    void import("@/core/ai/visionFollowUpQa").then((mod) => mod.clearVisionQaHistory());
  }, [description, highStakesExtraction.kind]);

  useEffect(() => {
    function handleKioskWipe() {
      setQaTurns([]);
      setQaQuestion("");
      setQaBusy(false);
    }
    window.addEventListener(KIOSK_WIPE_EVENT, handleKioskWipe);
    return () => window.removeEventListener(KIOSK_WIPE_EVENT, handleKioskWipe);
  }, []);

  const handleClearVisionAndQa = useCallback(() => {
    setQaTurns([]);
    setQaQuestion("");
    setQaBusy(false);
    void import("@/core/ai/visionFollowUpQa").then((mod) => mod.clearVisionQaHistory());
    clearHistory();
  }, [clearHistory]);

  const handleAskFollowUp = useCallback(
    async (rawQuestion: string) => {
      const clean = rawQuestion.trim();
      if (!clean || !description.trim() || qaBusy) return;
      setQaBusy(true);
      try {
        const { askVisionFollowUpQuestion } = await import(
          "@/core/ai/visionFollowUpQa"
        );
        const turn = await askVisionFollowUpQuestion({
          question: clean,
          capturedText: description,
          imageBase64: getLastCapturedImage(),
          ocrConfidence,
          localVlmConfig: {
            enabled: Boolean(localVlmEnabled && !kioskMode),
            endpoint: localVlmEndpoint,
            model: localVlmModel,
          },
        });
        setQaTurns((prev) => [...prev, turn]);
        setQaQuestion("");
        const speechMsg = turn.fallbackNotice
          ? `${turn.fallbackNotice} ${turn.answer}`
          : turn.answer;
        announce(speechMsg, "polite");
        speechEngine.interrupt(speechMsg);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Could not answer follow-up question.";
        announce(msg, "assertive");
      } finally {
        setQaBusy(false);
      }
    },
    [
      announce,
      description,
      getLastCapturedImage,
      kioskMode,
      localVlmEnabled,
      localVlmEndpoint,
      localVlmModel,
      ocrConfidence,
      qaBusy,
    ]
  );

  const evaluateVaultMatch = useCallback(async () => {
    if (!description.trim()) {
      setVaultMatch(null);
      setDetectedVaultCodes([]);
      lastAnnouncedMatchIdRef.current = null;
      return;
    }

    const [savedItems, barcodeCodes] = await Promise.all([
      listKnownItems().catch(() => []),
      detectCodesOpportunistically(videoRef.current),
    ]);
    const extracted = extractCodesFromText(description);
    const mergedCodes = Array.from(new Set([...barcodeCodes, ...extracted]));
    setDetectedVaultCodes(mergedCodes);

    const match = matchCapturedItem(description, mergedCodes, savedItems);
    setVaultMatch(match);

    if (match && lastAnnouncedMatchIdRef.current !== `${match.item.id}:${description.slice(0, 32)}`) {
      lastAnnouncedMatchIdRef.current = `${match.item.id}:${description.slice(0, 32)}`;
      const notePart = match.item.spokenNote ? ` ${match.item.spokenNote}` : "";
      announce(`Matched saved item: ${match.item.label}.${notePart}`, "polite");
    }
  }, [description, announce]);

  useEffect(() => {
    void evaluateVaultMatch();
    const handleVaultUpdate = () => {
      void evaluateVaultMatch();
    };
    window.addEventListener(VAULT_UPDATED_EVENT, handleVaultUpdate);
    return () => window.removeEventListener(VAULT_UPDATED_EVENT, handleVaultUpdate);
  }, [evaluateVaultMatch]);

  const closeSaveVaultForm = useCallback(() => {
    setSaveVaultOpen(false);
    requestAnimationFrame(() => saveVaultTriggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!saveVaultOpen) return;
    const frame = requestAnimationFrame(() => saveVaultLabelRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [saveVaultOpen]);

  const openSaveToVaultForm = useCallback(() => {
    const firstLine =
      description
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean) ?? "Scanned Item";
    setVaultLabelInput(firstLine.slice(0, 48));
    setVaultNoteInput(
      highStakesExtraction.kind === "medication" &&
        highStakesExtraction.summaryLines[0]
        ? highStakesExtraction.summaryLines[0]
        : ""
    );
    setVaultCategoryInput(
      highStakesExtraction.kind === "medication" ? "medication" : "document"
    );
    setVaultCodesInput(detectedVaultCodes.join(", "));
    setVaultSaveFeedback(null);
    setSaveVaultOpen((open) => !open);
  }, [description, highStakesExtraction, detectedVaultCodes]);

  const handleQuickSaveToVault = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!vaultLabelInput.trim()) return;
      const codes = vaultCodesInput
        .split(/[\s,;]+/)
        .map((c) => c.trim())
        .filter(Boolean);
      const saved = await saveKnownItem({
        label: vaultLabelInput,
        spokenNote: vaultNoteInput,
        category: vaultCategoryInput,
        codes,
        ocrSampleText: description,
      });
      setSaveVaultOpen(false);
      setVaultSaveFeedback(`Saved "${saved.label}" to Personal Item Vault.`);
      announce(`Saved ${saved.label} to your Personal Item Vault.`, "polite");
      requestAnimationFrame(() => saveVaultTriggerRef.current?.focus());
      await evaluateVaultMatch();
    },
    [
      vaultLabelInput,
      vaultNoteInput,
      vaultCategoryInput,
      vaultCodesInput,
      description,
      announce,
      evaluateVaultMatch,
    ]
  );

  useEffect(() => {
    if (videoRef.current) {
      startCamera(videoRef.current);
    }

    return () => stopCamera();
  }, [startCamera, stopCamera]);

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
    const baseDoc =
      visionDoc ??
      createDocumentFromVision(description, {
        triage: triage ?? undefined,
        mode,
        source: "camera",
        title: `AI Vision (${VISION_MODES[mode]?.label ?? mode})`,
      });
    const doc =
      highStakesExtraction.kind !== "none"
        ? prependKeyHighlightsToDocument(baseDoc, highStakesExtraction)
        : baseDoc;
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
  }, [description, visionDoc, triage, mode, highStakesExtraction, navigate, stopCamera]);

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
      accent="amber"
      onBack={() => {
        stopCamera();
        navigate("/");
      }}
      headerRight={
        <span className="text-sm text-stone-300" role="status">
          {stateLabel[state]}
        </span>
      }
    >
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-4 space-y-4">
        {/* Bounded Camera Viewfinder */}
        <div className="space-y-2">
          <div
            className="relative w-full aspect-[16/10] max-h-[38vh] min-h-[180px] rounded-2xl overflow-hidden bg-black border border-surface-border"
            aria-busy={state === "analyzing"}
          >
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
                      <p className="text-xs text-stone-300 leading-relaxed mt-3">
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

          {cameraActive && framingStatus && (
            <div
              aria-live="off"
              data-testid="vision-framing-status"
              className="px-3.5 py-2 rounded-xl bg-surface-1 border border-surface-border text-xs text-stone-200 flex items-center justify-between gap-2"
            >
              <span>{framingStatus.guidanceMessage}</span>
              <span
                aria-hidden="true"
                className={`font-mono text-[11px] font-semibold ${
                  framingStatus.readyToCapture ? "text-emerald-300" : "text-amber-300"
                }`}
              >
                {framingStatus.readyToCapture ? "Ready" : "Adjusting"}
              </span>
            </div>
          )}
        </div>

        {/* Anchored Primary Capture / Upload / Repeat Bar */}
        <div className="rounded-2xl bg-surface-1 border border-surface-border px-4 py-3">
          <div className="flex items-center justify-center gap-4">
            <Button
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload an image"
            >
              <IconUpload className="w-5 h-5 inline mr-1.5" /> Upload
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={() => captureAndDescribe()}
              disabled={state === "analyzing"}
              className={`
                w-20 h-20 rounded-full border-4
                flex items-center justify-center
                transition-colors
                focus-visible:ring-4 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0
                ${
                  state === "analyzing"
                    ? "bg-surface-3 border-surface-border text-stone-200 cursor-wait"
                    : "bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] active:bg-[var(--accent-primary-active)] border-amber-200 text-[var(--accent-primary-ink)]"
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
                <IconCaptureCircle className="w-11 h-11 text-[var(--accent-primary-ink)]" />
              )}
            </button>

            <Button
              variant="secondary"
              onClick={repeatDescription}
              disabled={!description}
              aria-label="Repeat last description"
            >
              <IconRefresh className="w-5 h-5 inline mr-1.5" /> Repeat
            </Button>
          </div>
        </div>

        {/* Result-First Description Panel (Natural Page Scroll) */}
        {state === "analyzing" && (
          <div
            className="rounded-2xl bg-surface-1 border border-surface-border p-4 sm:p-5"
            aria-busy="true"
            data-testid="vision-analyzing-skeleton"
          >
            <Skeleton
              label={`Analyzing in ${VISION_MODES[mode]?.label ?? mode} mode. Description will appear here.`}
              lines={3}
            />
          </div>
        )}

        {!description && state !== "analyzing" && !error && history.length === 0 && (
          <div
            className="rounded-2xl bg-surface-1 border border-surface-border px-4 py-4"
            role="status"
            aria-live="polite"
          >
            <p className="text-sm text-stone-300 text-center leading-relaxed">
              No descriptions yet. Point your camera at something and tap the capture button,
              or tap Upload to pick a photo.
            </p>
          </div>
        )}

        {description && (
          <section
            aria-labelledby="vision-result-heading"
            className="rounded-2xl bg-surface-1 border border-surface-border p-4 sm:p-5 space-y-4"
          >
            <h2 id="vision-result-heading" className="sr-only">
              Recognized Description and Actions
            </h2>

            {/* Grounded Warning Alert (Section 11) */}
            {triage?.hasGroundedWarning && triage.groundedWarningText && (
              <div
                role="alert"
                className="p-3 rounded-xl border-l-4 border-amber-400 bg-amber-950/40 text-amber-100 text-sm leading-relaxed"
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
                className="p-2.5 rounded-xl border border-surface-border bg-surface-2 text-stone-200 text-xs"
              >
                <p>
                  <strong>Important scene information:</strong> Prioritized observation.
                </p>
              </div>
            )}

            {(resultProviderLabel || providerFallbackNotice) && (
              <div className="space-y-2">
                {resultProviderLabel && (
                  <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
                    <span
                      data-testid="vision-provider-badge"
                      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-surface-2 text-stone-200 border border-surface-border"
                    >
                      Source: {resultProviderLabel}
                    </span>
                  </div>
                )}

                {providerFallbackNotice && (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="vision-provider-fallback-notice"
                    className="px-3 py-2 rounded-xl border border-amber-400/40 bg-amber-950/35 text-xs text-amber-100"
                  >
                    {providerFallbackNotice}
                  </div>
                )}
              </div>
            )}

            {/* 1. Spoken Description & Primary Read Aloud / Repeat action FIRST */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <p
                style={{ fontSize: `${fontSize}px` }}
                className="text-stone-50 leading-relaxed flex-1"
              >
                {description}
              </p>
              <Button
                variant="secondary"
                onClick={repeatDescription}
                aria-label="Repeat description"
                className="shrink-0 self-start"
              >
                <IconRefresh className="w-4 h-4 inline mr-1.5" /> Read Aloud
              </Button>
            </div>

            {/* 2. Concise Vault Match / Tactile Hint / High-Stakes Summary */}
            {vaultMatch && (
              <div
                data-testid="vision-vault-match-banner"
                role="status"
                aria-live="off"
                className="p-3 rounded-xl border border-emerald-400/50 bg-emerald-950/35 text-emerald-100 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-emerald-50">
                    Matched Saved Item: {vaultMatch.item.label}
                  </p>
                  <span
                    aria-hidden="true"
                    className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-900/70 text-emerald-200 border border-emerald-500/30"
                  >
                    {vaultMatch.matchReason === "code"
                      ? `Code Match (${vaultMatch.matchedCode ?? "exact"})`
                      : `Text Match (${Math.round(vaultMatch.confidence * 100)}%)`}
                  </span>
                </div>
                {vaultMatch.item.spokenNote && (
                  <p
                    style={{ fontSize: `${fontSize}px` }}
                    className="text-emerald-100 leading-relaxed"
                  >
                    Your note: {vaultMatch.item.spokenNote}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    navigate("/vault");
                  }}
                  className="text-xs font-medium text-emerald-200 underline hover:text-white min-h-touch inline-flex items-center"
                >
                  Manage in Personal Vault
                </button>
              </div>
            )}

            {tactileRecommendation && (
              <div
                role="status"
                className="bg-surface-2 border border-amber-400/40 rounded-xl p-3 text-xs text-stone-200 flex items-center justify-between gap-2"
              >
                <span>{tactileRecommendation}</span>
                <button
                  type="button"
                  onClick={sendToTactile}
                  className="underline text-amber-200 hover:text-white font-medium whitespace-nowrap ml-2 min-h-touch inline-flex items-center"
                >
                  Explore in Tactile Lab
                </button>
              </div>
            )}

            {!highStakesDismissed && (
              <HighStakesSummaryPanel
                extraction={highStakesExtraction}
                title={VISION_MODES[mode]?.label ?? "Vision Capture"}
                isOpen={clinicalSummaryOpen}
                onToggle={() => setClinicalSummaryOpen((open) => !open)}
                onDismiss={() => {
                  setHighStakesDismissed(true);
                  setClinicalSummaryOpen(false);
                  announce("High-stakes summary dismissed.", "polite");
                }}
              />
            )}

            {/* 3. Follow-Up Visual Q&A */}
            <section
              aria-labelledby="vision-followup-qa-heading"
              data-testid="vision-followup-qa"
              className="pt-3 border-t border-surface-border space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="vision-followup-qa-heading"
                  className="text-xs font-semibold uppercase tracking-wider text-stone-200"
                >
                  Ask a Follow-Up Question
                </h3>
                <span aria-hidden="true" className="text-[11px] font-mono text-stone-300">
                  {localVlmEnabled && !kioskMode
                    ? "Local VLM + Offline Fallback"
                    : "100% Offline OCR Q&A"}
                </span>
              </div>

              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Quick follow-up questions"
              >
                {QUICK_FOLLOWUP_QUESTIONS.map((q, idx) => (
                  <button
                    key={q}
                    type="button"
                    disabled={qaBusy}
                    onClick={() => void handleAskFollowUp(q)}
                    data-testid={`vision-qa-chip-${idx}`}
                    className="min-h-touch px-3 py-1.5 rounded-xl text-xs font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAskFollowUp(qaQuestion);
                }}
                className="flex gap-2"
              >
                <label htmlFor="vision-qa-input" className="sr-only">
                  Ask a follow-up question about this capture
                </label>
                <input
                  id="vision-qa-input"
                  type="text"
                  value={qaQuestion}
                  onChange={(e) => setQaQuestion(e.target.value)}
                  placeholder="Ask about expiry, dosage, total, or warnings..."
                  data-testid="vision-qa-input"
                  className="flex-1 min-h-touch rounded-xl bg-surface-2 border border-surface-border px-3 py-2 text-xs sm:text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                />
                <button
                  type="submit"
                  disabled={qaBusy || !qaQuestion.trim()}
                  data-testid="vision-qa-submit"
                  className="min-h-touch px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-surface-2 hover:bg-surface-3 disabled:opacity-50 text-amber-200 border border-amber-400/50 focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
                >
                  {qaBusy ? "Checking..." : "Ask"}
                </button>
              </form>

              {qaTurns.length > 0 && (
                <ul
                  data-testid="vision-qa-history"
                  className="space-y-2 pt-1"
                  aria-label="Follow-up answers"
                >
                  {qaTurns.map((turn) => (
                    <li
                      key={turn.id}
                      className="rounded-xl bg-surface-2 border border-surface-border p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-amber-200">
                          Q: {turn.question}
                        </span>
                        <span aria-hidden="true" className="font-mono text-[11px] text-stone-300">
                          {turn.sourceLabel}
                        </span>
                      </div>
                      {turn.fallbackNotice && (
                        <p className="text-[11px] text-amber-200">
                          {turn.fallbackNotice}
                        </p>
                      )}
                      <p
                        style={{ fontSize: `${fontSize}px` }}
                        className="text-stone-100 leading-relaxed"
                      >
                        {turn.answer}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 4. Secondary Handoff & Vault Controls */}
            <div
              className="pt-3 border-t border-surface-border flex flex-wrap gap-2"
              role="group"
              aria-label="Description actions"
            >
              <button
                type="button"
                onClick={copyDescription}
                className="min-h-touch px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                Copy
              </button>
              {ocrLayout && ocrLayout.lines.length > 0 && (
                <button
                  ref={exploreLayoutTriggerRef}
                  type="button"
                  onClick={() => setExploreLayoutOpen((open) => !open)}
                  aria-expanded={exploreLayoutOpen}
                  aria-controls="vision-explore-layout-panel"
                  data-testid="vision-explore-layout-btn"
                  className={`min-h-touch px-3 py-2 rounded-xl text-xs sm:text-sm font-medium border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors ${
                    exploreLayoutOpen
                      ? "bg-surface-3 border-amber-400/60 text-amber-200"
                      : "bg-surface-2 hover:bg-surface-3 text-stone-100 border-surface-border"
                  }`}
                >
                  Explore Layout
                </button>
              )}
              <button
                type="button"
                onClick={sendToReader}
                className="min-h-touch px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                Send to Reader
              </button>
              <button
                type="button"
                onClick={sendToTactile}
                className="min-h-touch px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                Send to Tactile
              </button>
              <button
                ref={saveVaultTriggerRef}
                type="button"
                onClick={openSaveToVaultForm}
                aria-expanded={saveVaultOpen}
                aria-controls="vision-quick-save-vault-form"
                data-testid="vision-save-to-vault-btn"
                className="min-h-touch px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-surface-2 hover:bg-surface-3 text-amber-200 border border-amber-400/45 focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                Save to My Item Vault
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  navigate("/vault");
                }}
                data-testid="vision-open-vault-link"
                className="min-h-touch px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                Personal Vault
              </button>
              <button
                type="button"
                onClick={handleClearVisionAndQa}
                className="min-h-touch px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-rose-950/40 hover:bg-rose-900/50 text-rose-200 border border-rose-400/35 focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 ml-auto transition-colors"
                aria-label="Clear vision history"
              >
                Clear
              </button>
            </div>

            {vaultSaveFeedback && (
              <p
                role="status"
                aria-live="off"
                data-testid="vision-vault-save-feedback"
                className="text-xs text-emerald-300 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/25"
              >
                {vaultSaveFeedback}
              </p>
            )}

            {saveVaultOpen && (
              <form
                id="vision-quick-save-vault-form"
                onSubmit={(e) => void handleQuickSaveToVault(e)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    closeSaveVaultForm();
                  }
                }}
                data-testid="vision-quick-save-vault"
                className="p-3.5 rounded-xl bg-surface-2 border border-surface-border space-y-2.5"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-200">
                  Save Personal Item Tag (On-Device Only)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="vision-vault-label" className="block text-xs text-stone-300 mb-1">
                      Label *
                    </label>
                    <input
                      ref={saveVaultLabelRef}
                      id="vision-vault-label"
                      type="text"
                      value={vaultLabelInput}
                      onChange={(e) => setVaultLabelInput(e.target.value)}
                      data-testid="vision-vault-label-input"
                      className="w-full min-h-touch rounded-lg bg-surface-1 border border-surface-border px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                    />
                  </div>
                  <div>
                    <label htmlFor="vision-vault-category" className="block text-xs text-stone-300 mb-1">
                      Category
                    </label>
                    <select
                      id="vision-vault-category"
                      value={vaultCategoryInput}
                      onChange={(e) =>
                        setVaultCategoryInput(e.target.value as VaultItemCategory)
                      }
                      className="w-full min-h-touch rounded-lg bg-surface-1 border border-surface-border px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                    >
                      <option value="medication">Medication</option>
                      <option value="document">Document</option>
                      <option value="household">Household</option>
                      <option value="personal">Personal</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="vision-vault-note" className="block text-xs text-stone-300 mb-1">
                    Personal Spoken Note
                  </label>
                  <input
                    id="vision-vault-note"
                    type="text"
                    value={vaultNoteInput}
                    onChange={(e) => setVaultNoteInput(e.target.value)}
                    placeholder="e.g. Take 1 tablet after dinner"
                    data-testid="vision-vault-note-input"
                    className="w-full min-h-touch rounded-lg bg-surface-1 border border-surface-border px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                  />
                </div>
                <div>
                  <label htmlFor="vision-vault-codes" className="block text-xs text-stone-300 mb-1">
                    Detected / Extra Codes
                  </label>
                  <input
                    id="vision-vault-codes"
                    type="text"
                    value={vaultCodesInput}
                    onChange={(e) => setVaultCodesInput(e.target.value)}
                    placeholder="e.g. RX482910"
                    className="w-full min-h-touch rounded-lg bg-surface-1 border border-surface-border px-2.5 py-1.5 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    data-testid="vision-vault-confirm-save"
                    className="text-xs"
                  >
                    Confirm Save
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={closeSaveVaultForm}
                    className="text-xs"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {exploreLayoutOpen && ocrLayout && (
              <div
                id="vision-explore-layout-panel"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setExploreLayoutOpen(false);
                    requestAnimationFrame(() => exploreLayoutTriggerRef.current?.focus());
                  }
                }}
                className="pt-3 border-t border-surface-border space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-300">
                    Explore Layout by Touch / Pointer
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      navigate("/touch-explorer?mode=document");
                    }}
                    data-testid="vision-open-touch-explorer-btn"
                    className="text-xs font-medium text-amber-200 underline hover:text-white min-h-touch px-2"
                  >
                    Open full screen in Touch Explorer
                  </button>
                </div>
                <OcrDocumentSurface layout={ocrLayout} compact />
              </div>
            )}
          </section>
        )}

        {/* Mode Selection & Privacy Switches (Always Mounted & Accessible) */}
        <section
          className="rounded-2xl bg-surface-1 border border-surface-border p-4 space-y-3"
          aria-label="Vision mode selection"
        >
          <fieldset>
            <legend className="text-xs font-semibold text-stone-300 mb-2 uppercase tracking-wider">
              Vision mode
            </legend>
            <div className="flex flex-wrap gap-2" data-testid="vision-mode-list">
              {VISION_MODE_LIST.map((def) => {
                const isSelected = mode === def.id;
                return (
                  <label
                    key={def.id}
                    className={`min-h-touch min-w-touch flex-auto inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 rounded-xl border cursor-pointer select-none transition-colors ${
                      isSelected
                        ? "bg-surface-3 border-amber-400/60 text-amber-200 font-semibold"
                        : "bg-surface-2 border-surface-border text-stone-200 hover:bg-surface-3"
                    }`}
                  >
                    <input
                      type="radio"
                      name="vision-mode"
                      value={def.id}
                      checked={isSelected}
                      onChange={() => setMode(def.id)}
                      className="accent-primary-400 w-4 h-4 min-w-0 min-h-0 flex-shrink-0"
                      aria-describedby={`desc-${def.id}`}
                    />
                    <span className="text-sm whitespace-nowrap">{def.shortLabel}</span>
                    <span id={`desc-${def.id}`} className="sr-only">
                      {def.description}
                    </span>
                  </label>
                );
              })}
            </div>

            {mode === "find_object" && (
              <div className="mt-2.5 pt-2.5 border-t border-surface-border flex items-center gap-2">
                <label
                  htmlFor="find-object-target"
                  className="text-xs text-stone-200 whitespace-nowrap font-medium"
                >
                  Item to find:
                </label>
                <input
                  id="find-object-target"
                  type="text"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="e.g. water bottle, door, keyboard"
                  className="w-full min-h-touch bg-surface-2 border border-surface-border rounded-xl px-3 py-1.5 text-xs sm:text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                />
              </div>
            )}
          </fieldset>

          {/* Camera Framing & Private Offline OCR Controls */}
          <div
            className="pt-2.5 border-t border-surface-border grid grid-cols-1 sm:grid-cols-2 gap-2"
            aria-label="Camera guidance and privacy controls"
          >
            <label className="flex items-center justify-between gap-3 min-h-touch px-3 py-2 rounded-xl bg-surface-2 border border-surface-border cursor-pointer focus-within:ring-2 focus-within:ring-primary-400">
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
                  className="pointer-events-none absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-stone-300 peer-checked:bg-primary-200 peer-checked:translate-x-5 transition-[transform,background-color] duration-150"
                />
              </span>
            </label>

            <label className="flex items-center justify-between gap-3 min-h-touch px-3 py-2 rounded-xl bg-surface-2 border border-surface-border cursor-pointer focus-within:ring-2 focus-within:ring-primary-400">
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
                  className="pointer-events-none absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-stone-300 peer-checked:bg-primary-200 peer-checked:translate-x-5 transition-[transform,background-color] duration-150"
                />
              </span>
            </label>
          </div>
        </section>

        {/* History */}
        {history.length > 1 && (
          <div className="rounded-2xl bg-surface-1 border border-surface-border px-4 py-2">
            <details>
              <summary className="text-sm text-stone-300 cursor-pointer min-h-touch flex items-center select-none rounded-lg focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0">
                Previous descriptions ({history.length})
              </summary>
              <ul className="mt-2 pb-2 space-y-2">
                {history.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => speechEngine.interrupt(entry.description)}
                      className="w-full text-left bg-surface-2 border border-surface-border rounded-xl p-3 text-sm text-stone-200 hover:bg-surface-3 min-h-touch transition-colors focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
                      aria-label={`Replay (${VISION_MODES[entry.mode]?.label ?? entry.mode}): ${entry.description.slice(0, 50)}...`}
                    >
                      <div
                        aria-hidden="true"
                        className="flex items-center justify-between text-xs text-stone-400 mb-1"
                      >
                        <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                        <span className="font-medium text-stone-300">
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
      </div>
    </PageShell>
  );
}
