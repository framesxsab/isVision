
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/Button";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { resolveOnboardingFastPath } from "@/core/a11y/rovingFocus";
import { useSettingsStore } from "@/core/store/settingsStore";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { platform } from "@/core/utils/platform";
import { queryMediaPermission } from "@/core/utils/capabilities";
import {
  checkReadiness,
  isOfflineBrailleReady,
  type ReadinessReport,
  type Status,
} from "@/core/utils/offlineReadiness";

type StepId = "welcome" | "touch" | "permissions" | "voice" | "readiness";

const steps: Array<{
  id: StepId;
  title: string;
  description: string;
  speech: string;
}> = [
  {
    id: "welcome",
    title: "Welcome to isVisible",
    description:
      "An accessibility platform that lets you touch, hear, and navigate the visual world. Built for blind and visually impaired users.",
    speech:
      "Welcome to isVisible. I am your accessibility assistant. This setup is audio guided. I will move focus to the next control for you.",
  },
  {
    id: "touch",
    title: "Touch Explorer",
    description:
      "Slide your finger across the screen to hear what's there. Buttons, links, headings, and page sections can speak with sound and vibration feedback.",
    speech:
      "Touch Explorer lets you slide your finger across the screen. Each element you touch is spoken aloud with haptic feedback when your device supports vibration.",
  },
  {
    id: "permissions",
    title: "Permissions",
    description:
      "Camera access powers AI Vision. Microphone access powers Voice Navigation. Both are optional and can be granted later.",
    speech:
      "Camera and microphone access are optional. Use the camera button for AI Vision, or the microphone button for Voice Navigation. Your browser will ask you to allow or block each permission.",
  },
  {
    id: "voice",
    title: "Voice",
    description:
      "Choose the speech voice used by the app. The system default is selected unless you choose a different voice.",
    speech:
      "Choose the speech voice used by the app. The system default is already selected. Move to the list if you want another voice.",
  },
  {
    id: "readiness",
    title: "Readiness",
    description:
      "Review what is ready on this device. You can start now and finish any missing item later from Settings.",
    speech:
      "Review the setup checklist. Camera, microphone, voice, haptics, and offline braille table readiness are shown here.",
  },
];

const SHORTCUT_HELP =
  "Press Enter for the focused action. Press R to repeat this guidance. Press S to skip setup.";

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return (
    tagName === "input" ||
    tagName === "select" ||
    tagName === "textarea" ||
    target.isContentEditable
  );
}

function BrandMark() {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto mb-6 w-20 h-20 rounded-2xl flex items-center justify-center
                 bg-gradient-to-br from-primary-400/25 via-primary-500/10 to-yellow-500/15
                 border border-primary-400/30
                 shadow-[0_10px_40px_-12px_rgba(251,146,60,0.5),inset_0_1px_0_rgba(255,255,255,0.08)]"
    >
      <span className="absolute inset-0 rounded-2xl bg-primary-400/10 blur-xl -z-10" />
      <svg viewBox="0 0 48 48" className="w-10 h-10 text-primary-200" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="24" cy="24" r="6" />
        <path d="M4 24c4-8 11-13 20-13s16 5 20 13c-4 8-11 13-20 13S8 32 4 24z" />
      </svg>
    </div>
  );
}

function setupCopy(state: "granted" | "denied" | "unknown") {
  if (state === "granted") return { label: "Ready", tone: "text-emerald-300", dot: "bg-emerald-400" };
  if (state === "denied") return { label: "Blocked", tone: "text-rose-300", dot: "bg-rose-400" };
  return { label: "Not set", tone: "text-amber-300", dot: "bg-amber-400" };
}

function readinessCopy(status: Status) {
  if (status === "cached") return { label: "Cached", tone: "text-emerald-300", dot: "bg-emerald-400" };
  if (status === "missing") return { label: "Missing", tone: "text-amber-300", dot: "bg-amber-400" };
  return { label: "Not checked", tone: "text-stone-300", dot: "bg-stone-500" };
}

function offlineBrailleStatus(report: ReadinessReport | null): Status {
  if (!report) return "unknown";
  if (isOfflineBrailleReady(report)) return "cached";
  const statuses = [report.liblouisRuntime, ...Object.values(report.tables)];
  if (statuses.some((status) => status === "missing")) return "missing";
  return "unknown";
}

function ReadinessItem({
  label,
  status,
  hint,
}: {
  label: string;
  status: { label: string; tone: string; dot: string };
  hint: string;
}) {
  return (
    <li
      className="flex items-start gap-3 rounded-xl border border-surface-border bg-surface-2 p-3"
      aria-label={`${label}: ${status.label}. ${hint}`}
    >
      <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 rounded-full ${status.dot}`} />
      <div className="flex-1 min-w-0" aria-hidden="true">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <span className="text-stone-50 font-medium">{label}</span>
          <span className={`text-sm ${status.tone}`}>{status.label}</span>
        </div>
        <p className="text-xs text-stone-400 mt-1 leading-relaxed">{hint}</p>
      </div>
    </li>
  );
}

export default function OnboardingPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const isRestart = params.get("restart") === "1";
  const nextPath = readNextPath(params.get("next"));
  const [step, setStep] = useState(0);
  // Skip the audio-gate splash on restart — returning users have already
  // tapped past it once and shouldn't be forced through it again.
  const [audioStarted, setAudioStarted] = useState(isRestart);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [readinessReport, setReadinessReport] = useState<ReadinessReport | null>(null);
  const [readinessBusy, setReadinessBusy] = useState(false);
  const setupStatus = useSettingsStore((s) => s.setupStatus);
  const [cameraGranted, setCameraGranted] = useState<boolean | null>(
    setupStatus.camera === "unknown" ? null : setupStatus.camera === "granted"
  );
  const [micGranted, setMicGranted] = useState<boolean | null>(
    setupStatus.microphone === "unknown" ? null : setupStatus.microphone === "granted"
  );
  const [liveMessage, setLiveMessage] = useState(
    isRestart
      ? "Setup re-opened. You can change permissions and voice here."
      : "Setup loaded. Choose Start Immediately in Screen Reader Mode, Start spoken setup, or Skip setup."
  );
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const hasMountedRef = useRef(false);
  const appAnnounce = useAnnounce();
  const completeOnboarding = useSettingsStore((s) => s.completeOnboarding);
  const setVoiceURI = useSettingsStore((s) => s.setVoiceURI);
  const voiceURI = useSettingsStore((s) => s.voiceURI);
  const screenReaderMode = useSettingsStore((s) => s.screenReaderMode);
  const setScreenReaderMode = useSettingsStore((s) => s.setScreenReaderMode);
  const setSetupStatus = useSettingsStore((s) => s.setSetupStatus);

  useEffect(() => {
    let cancelled = false;
    async function refreshPermissionStatus() {
      const [camera, microphone] = await Promise.all([
        queryMediaPermission("camera"),
        queryMediaPermission("microphone"),
      ]);
      if (cancelled) return;

      const patch = {
        ...(camera ? { camera } : {}),
        ...(microphone ? { microphone } : {}),
      };
      if (camera) setCameraGranted(camera === "granted" ? true : camera === "denied" ? false : null);
      if (microphone) {
        setMicGranted(microphone === "granted" ? true : microphone === "denied" ? false : null);
      }
      setSetupStatus(patch);
    }

    void refreshPermissionStatus();
    return () => {
      cancelled = true;
    };
  }, [setSetupStatus]);

  const announce = useCallback((message: string) => {
    setLiveMessage(message);
    speechEngine.interrupt(message);
  }, []);

  useEffect(() => {
    speechEngine.init();
    const loadVoices = () => setVoices(speechEngine.getVoices());
    loadVoices();
    window.speechSynthesis?.addEventListener("voiceschanged", loadVoices);
    return () =>
      window.speechSynthesis?.removeEventListener("voiceschanged", loadVoices);
  }, []);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (!audioStarted) {
        return;
      }
    }
    const id = window.setTimeout(() => stepHeadingRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [audioStarted, step]);

  const repeatCurrentStep = useCallback(() => {
    const currentStep = steps[step] ?? steps[0]!;
    announce(`${currentStep.speech} ${SHORTCUT_HELP}`);
  }, [announce, step]);

  useEffect(() => {
    if (audioStarted) {
      repeatCurrentStep();
    }
  }, [audioStarted, repeatCurrentStep]);

  const handleSkip = useCallback(() => {
    speechEngine.stop();
    completeOnboarding();
    navigate(nextPath, { replace: true });
  }, [completeOnboarding, navigate, nextPath]);

  const handleFastStartScreenReader = useCallback(() => {
    speechEngine.stop();
    setScreenReaderMode(true);
    completeOnboarding();
    appAnnounce("Screen Reader Mode enabled. Opening Accessible Reader.", "polite");
    const dest = resolveOnboardingFastPath(params.get("next"));
    navigate(dest, { replace: true });
  }, [appAnnounce, completeOnboarding, navigate, params, setScreenReaderMode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;

      if (!audioStarted && event.key === "Enter") {
        if (
          event.target instanceof HTMLElement &&
          event.target.closest("button, a, input, select, textarea, [role='switch'], [role='button']")
        ) {
          return;
        }
        event.preventDefault();
        setAudioStarted(true);
        return;
      }

      if (!audioStarted) return;

      if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        repeatCurrentStep();
      }
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        handleSkip();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [audioStarted, handleSkip, repeatCurrentStep]);

  const requestCamera = async () => {
    announce(
      "Opening the camera permission prompt. Choose Allow if you want AI Vision to describe what the camera sees."
    );
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach((t) => t.stop());
      setCameraGranted(true);
      setSetupStatus({ camera: "granted" });
      announce("Camera access granted.");
    } catch {
      setCameraGranted(false);
      setSetupStatus({ camera: "denied" });
      announce("Camera access was not granted. AI Vision can ask again later.");
    }
  };

  const requestMic = async () => {
    announce(
      "Opening the microphone permission prompt. Choose Allow if you want hands-free voice navigation."
    );
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicGranted(true);
      setSetupStatus({ microphone: "granted" });
      announce("Microphone access granted.");
    } catch {
      setMicGranted(false);
      setSetupStatus({ microphone: "denied" });
      announce("Microphone access was not granted. Voice Navigation can ask again later.");
    }
  };

  const refreshOfflineReadiness = useCallback(async () => {
    setReadinessBusy(true);
    try {
      const report = await checkReadiness();
      const ready = isOfflineBrailleReady(report);
      setReadinessReport(report);
      setSetupStatus({ offlineTablesCached: ready });
      announce(
        ready
          ? "Offline braille tables are cached."
          : "Offline braille tables are not fully cached yet."
      );
    } finally {
      setReadinessBusy(false);
    }
  }, [announce, setSetupStatus]);

  const currentStep = steps[step]!;
  const isLast = step === steps.length - 1;
  const isPermissionsStep = currentStep.id === "permissions";
  const isVoiceStep = currentStep.id === "voice";
  const isReadinessStep = currentStep.id === "readiness";

  useEffect(() => {
    if (audioStarted && isReadinessStep && !readinessReport && !readinessBusy) {
      void refreshOfflineReadiness();
    }
  }, [
    audioStarted,
    isReadinessStep,
    readinessBusy,
    readinessReport,
    refreshOfflineReadiness,
  ]);

  const handleNext = () => {
    if (!audioStarted) {
      setAudioStarted(true);
      return;
    }

    if (isLast) {
      announce("Setup complete. Opening the home screen.");
      completeOnboarding();
      navigate(nextPath, { replace: true });
    } else {
      if (isVoiceStep) {
        // Leaving the voice step means the user accepted the selected voice,
        // including the system default.
        setSetupStatus({ voiceConfirmed: true });
      }
      setStep((s) => s + 1);
    }
  };

  const finishLater = useCallback(() => {
    // "Finish later" — let the user out without forcing remaining steps,
    // but keep the partial setupStatus so Settings + module pages can
    // remind them what's still pending.
    speechEngine.stop();
    announce("Setup paused. You can finish it any time from Settings.");
    completeOnboarding();
    navigate(nextPath, { replace: true });
  }, [announce, completeOnboarding, navigate, nextPath]);

  if (!audioStarted) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 py-8 max-w-lg mx-auto">
        <div className="sr-only" role="status" aria-live="polite">
          {liveMessage}
        </div>

        <div className="text-center mb-10 animate-fade-up">
          <BrandMark />
          <p className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] font-semibold px-3 py-1 rounded-full bg-primary-500/10 text-primary-200 border border-primary-400/25 mb-5">
            <span className="w-1.5 h-1.5 rounded-full bg-primary-300 animate-pulse-soft" />
            Audio-first setup
          </p>
          <h1
            ref={stepHeadingRef}
            tabIndex={-1}
            className="text-4xl font-bold tracking-tight mb-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:rounded-lg"
          >
            <span className="text-stone-50">is</span>
            <span className="text-gradient-warm">Visible</span>
          </h1>
          <p className="text-lg text-stone-300 leading-relaxed max-w-md mx-auto">
            Start spoken setup to continue with voice guidance, or skip and configure later from Settings.
          </p>
        </div>

        <div className="w-full mb-6 rounded-2xl surface-panel border border-surface-border p-4 animate-fade-up">
          <label className="flex items-center justify-between gap-4 min-h-touch cursor-pointer rounded-lg px-2 py-1 focus-within:ring-2 focus-within:ring-primary-400 focus-within:ring-offset-2 focus-within:ring-offset-surface-0">
            <div className="flex-1 min-w-0 text-left">
              <span className="text-stone-50 font-medium block">Screen Reader Mode</span>
              <span className="text-stone-400 text-xs block mt-0.5">
                Silences built-in speech so your screen reader (NVDA, JAWS, Narrator, or VoiceOver) handles speech. Toggle anytime with Alt+Shift+S.
              </span>
            </div>
            <span className="relative inline-flex shrink-0">
              <input
                type="checkbox"
                role="switch"
                aria-checked={screenReaderMode}
                checked={screenReaderMode}
                onChange={(e) => {
                  const next = e.target.checked;
                  setScreenReaderMode(next);
                  setLiveMessage(
                    next
                      ? "Screen Reader Mode enabled. Built-in speech muted."
                      : "Screen Reader Mode disabled. Built-in speech active."
                  );
                }}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none block w-12 h-7 rounded-full bg-surface-3 border border-surface-border peer-checked:bg-primary-500/40 peer-checked:border-primary-400/60 transition-colors"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 left-1 w-5 h-5 rounded-full bg-stone-400 peer-checked:bg-primary-200 peer-checked:translate-x-5 transition-all duration-200"
              />
            </span>
          </label>
        </div>

        <div className="w-full space-y-3 animate-fade-up">
          <Button
            onClick={handleFastStartScreenReader}
            size="lg"
            className="w-full"
            data-testid="onboarding-fast-sr-start"
            aria-describedby="fast-sr-hint"
          >
            Start Immediately in Screen Reader Mode
          </Button>
          <p id="fast-sr-hint" className="sr-only">
            Enables Screen Reader Mode, skips guided setup in one action, and opens Accessible Reader.
          </p>
          <Button
            onClick={handleNext}
            variant="secondary"
            size="lg"
            className="w-full"
            aria-describedby="spoken-setup-hint"
          >
            Start spoken setup
          </Button>
          <p id="spoken-setup-hint" className="sr-only">
            This turns on spoken guidance and moves focus to each setup control.
          </p>
          <Button onClick={handleSkip} variant="ghost" className="w-full">
            Skip setup
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-10 max-w-lg mx-auto">
      <div className="sr-only" role="status" aria-live="polite">
        {liveMessage}
      </div>

      {/* Step counter + progress dots */}
      <div className="w-full mb-8 animate-fade-up">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs uppercase tracking-[0.18em] font-semibold text-primary-300">
            Step {step + 1} of {steps.length}
          </span>
          <button
            onClick={handleSkip}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-xs uppercase tracking-[0.16em] font-semibold text-stone-400 hover:text-stone-200 transition-colors px-3 py-2 rounded"
            aria-label="Skip setup"
          >
            Skip
          </button>
        </div>
        <div
          className="flex gap-1.5"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={step + 1}
          aria-label={`Step ${step + 1} of ${steps.length}: ${currentStep.title}`}
        >
          {steps.map((_, i) => (
            <div
              key={i}
              aria-hidden="true"
              className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
                i < step
                  ? "bg-primary-400"
                  : i === step
                    ? "bg-primary-400 shadow-[0_0_12px_rgba(251,146,60,0.5)]"
                    : "bg-surface-3"
              }`}
            />
          ))}
        </div>
      </div>

      <div className="text-center mb-10 animate-fade-up">
        <BrandMark />
        <h1
          ref={stepHeadingRef}
          tabIndex={-1}
          className="text-3xl font-bold text-stone-50 mb-4 tracking-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:rounded-lg"
        >
          {currentStep.title}
        </h1>
        <p className="text-lg text-stone-300/90 leading-relaxed">{currentStep.description}</p>
      </div>

      {currentStep.id === "welcome" && (
        <div className="w-full mb-8 rounded-2xl surface-panel border border-surface-border p-4 animate-fade-up">
          <label className="flex items-center justify-between gap-4 min-h-touch cursor-pointer rounded-lg px-2 py-1 focus-within:ring-2 focus-within:ring-primary-400 focus-within:ring-offset-2 focus-within:ring-offset-surface-0">
            <div className="flex-1 min-w-0 text-left">
              <span className="text-stone-50 font-medium block">Screen Reader Mode</span>
              <span className="text-stone-400 text-xs block mt-0.5">
                Silences built-in speech so your screen reader handles speech. Earcons, haptics, and Braille stay active.
              </span>
            </div>
            <span className="relative inline-flex shrink-0">
              <input
                type="checkbox"
                role="switch"
                aria-checked={screenReaderMode}
                checked={screenReaderMode}
                onChange={(e) => {
                  const next = e.target.checked;
                  setScreenReaderMode(next);
                  setLiveMessage(
                    next
                      ? "Screen Reader Mode enabled. Built-in speech muted."
                      : "Screen Reader Mode disabled. Built-in speech active."
                  );
                }}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none block w-12 h-7 rounded-full bg-surface-3 border border-surface-border peer-checked:bg-primary-500/40 peer-checked:border-primary-400/60 transition-colors"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 left-1 w-5 h-5 rounded-full bg-stone-400 peer-checked:bg-primary-200 peer-checked:translate-x-5 transition-all duration-200"
              />
            </span>
          </label>
          <Button
            onClick={handleFastStartScreenReader}
            variant="secondary"
            className="w-full mt-3"
            data-testid="onboarding-welcome-fast-sr-start"
          >
            Start Immediately in Screen Reader Mode
          </Button>
        </div>
      )}

      {isPermissionsStep && (
        <div className="w-full space-y-3 mb-8">
          <Button
            onClick={requestCamera}
            variant={cameraGranted === true ? "primary" : "secondary"}
            className="w-full"
            disabled={cameraGranted === true}
          >
            {cameraGranted === true
              ? "Camera granted"
              : cameraGranted === false
                ? "Camera not granted. Try again"
                : "Grant camera access"}
          </Button>
          <Button
            onClick={requestMic}
            variant={micGranted === true ? "primary" : "secondary"}
            className="w-full"
            disabled={micGranted === true}
          >
            {micGranted === true
              ? "Microphone granted"
              : micGranted === false
                ? "Microphone not granted. Try again"
                : "Grant microphone access"}
          </Button>
        </div>
      )}

      {isVoiceStep && (
        <div className="w-full mb-8">
          <label htmlFor="onboard-voice" className="block text-sm text-stone-300 mb-2 text-center">
            Select a voice
          </label>
          <select
            id="onboard-voice"
            value={voiceURI ?? ""}
            onChange={(e) => {
              const uri = e.target.value || null;
              setVoiceURI(uri);
              speechEngine.setVoice(uri);
              setSetupStatus({ voiceConfirmed: true });
              announce("This is how I sound.");
            }}
            className="w-full min-h-touch bg-surface-2 text-stone-50 border border-surface-border rounded-xl px-4 py-3 focus:border-primary-400/60 transition-colors"
          >
            <option value="">System default</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </div>
      )}

      {isReadinessStep && (
        <div className="w-full mb-8 space-y-3">
          <ul className="space-y-2" aria-label="Setup readiness checklist">
            <ReadinessItem
              label="Camera access"
              status={setupCopy(setupStatus.camera)}
              hint="Used by AI Vision. You can grant it later inside setup or AI Vision."
            />
            <ReadinessItem
              label="Microphone access"
              status={setupCopy(setupStatus.microphone)}
              hint="Used by Voice Navigation. The app still works without it."
            />
            <ReadinessItem
              label="Voice"
              status={
                setupStatus.voiceConfirmed
                  ? setupCopy("granted")
                  : setupCopy("unknown")
              }
              hint="The selected voice is used for reader, guidance, and confirmations."
            />
            <ReadinessItem
              label="Haptic feedback"
              status={
                platform.supportsVibration
                  ? setupCopy("granted")
                  : { label: "Audio fallback", tone: "text-amber-300", dot: "bg-amber-400" }
              }
              hint="Vibration adds touch cues on supported devices."
            />
            <ReadinessItem
              label="Offline braille tables"
              status={
                setupStatus.offlineTablesCached
                  ? readinessCopy("cached")
                  : readinessCopy(offlineBrailleStatus(readinessReport))
              }
              hint="Cached Liblouis assets keep Grade 2 braille translation available offline."
            />
          </ul>
          <Button
            onClick={refreshOfflineReadiness}
            disabled={readinessBusy}
            variant="secondary"
            className="w-full"
          >
            {readinessBusy ? "Checking..." : "Check offline readiness"}
          </Button>
          {readinessReport && !readinessReport.cacheApiAvailable && (
            <p className="text-sm text-amber-200 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-400/20" role="alert">
              Offline caching needs an installed app, HTTPS, or localhost.
            </p>
          )}
        </div>
      )}

      {step === 1 && !platform.supportsVibration && (
        <p className="text-amber-300 text-sm mb-4 px-4 py-2 rounded-lg bg-amber-500/10 border border-amber-400/20" role="status">
          Haptic feedback isn't available on this device. Audio feedback will be used instead.
        </p>
      )}

      <p className="sr-only" id="setup-shortcuts">
        {SHORTCUT_HELP}
      </p>

      <div className="w-full space-y-3">
        {!isPermissionsStep && (
          <Button
            onClick={handleNext}
            size="lg"
            className="w-full"
            aria-describedby="setup-shortcuts"
          >
            {isLast ? "Get started" : "Next"}
          </Button>
        )}
        {isPermissionsStep && (
          <Button onClick={handleNext} size="lg" className="w-full">
            Continue
          </Button>
        )}
        <Button onClick={repeatCurrentStep} variant="secondary" className="w-full">
          Repeat guidance
        </Button>
        {(isPermissionsStep || isReadinessStep) && (
          <button
            type="button"
            onClick={finishLater}
            className="w-full min-h-touch text-sm text-stone-400 hover:text-stone-200 transition-colors py-2 rounded focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
          >
            Finish later
          </button>
        )}
      </div>
    </div>
  );
}

function readNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}
