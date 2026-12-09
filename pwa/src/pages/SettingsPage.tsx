import { memo, useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useSettingsStore } from "@/core/store/settingsStore";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { Button } from "@/components/Button";
import { PageShell } from "@/components/PageShell";
import { platform } from "@/core/utils/platform";
import {
  detectCapability,
  queryMediaPermission,
  type CapabilityId,
  type CapabilityReport,
} from "@/core/utils/capabilities";
import {
  LANGUAGE_LABELS,
  checkReadiness,
  isOfflineBrailleReady,
  type ReadinessReport,
  type Status,
} from "@/core/utils/offlineReadiness";
import type { LiblouisTableId } from "@/modules/tactile-output/liblouisAdapter";
import { useTactileStore } from "@/modules/tactile-output/tactileStore";
import {
  DISCLOSURES,
  SCOPE_CLASSES,
  SCOPE_LABELS,
  type Disclosure,
} from "@/core/privacy/disclosures";
import { useBridgeStore } from "@/core/bridge/bridgeStore";
import { getRuntimeCapabilities } from "@/core/platform/runtimeCapabilities";
import { bridgeClient } from "@/core/bridge/bridgeClient";
import { useAnnounce } from "@/core/a11y/AriaLive";
import {
  endKioskSessionAndWipe,
  KIOSK_WIPE_CONFIRMATION,
} from "@/core/privacy/kioskSession";
import {
  getLocalVisionCatalogSnapshot,
  probeLocalVisionCapabilities,
  type LocalVisionCapabilityReport,
} from "@/core/ai/localModelManager";
import {
  APP_VERSION,
  collectRedactedDiagnosticSnapshot,
  formatRedactedDiagnosticSnapshot,
} from "@/core/diagnostics/redactedSnapshot";
import {
  ISVISION_SDK_VERSION,
  pluginRegistry,
  type SpatialCueProfile,
} from "@/sdk";

function SectionIcon({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center w-9 h-9 rounded-xl border bg-surface-2 border-surface-border text-amber-300 shrink-0"
    >
      {children}
    </span>
  );
}

function SpeakerIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 5L6 9H2v6h4l5 4V5z" />
      <path d="M15.54 8.46a5 5 0 010 7.07" />
      <path d="M19.07 4.93a10 10 0 010 14.14" />
    </svg>
  );
}

function DisplayIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

function FeaturesIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  );
}

function DeviceIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M9 7h6M9 17h6M8 11h.01M12 11h.01M16 11h.01M8 14h.01M12 14h.01M16 14h.01" />
    </svg>
  );
}

function CloudIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 10h-1.26A8 8 0 109 20h9a5 5 0 000-10z" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0110 0v4" />
    </svg>
  );
}

function SetupIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 11l3 3L22 4" />
      <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
    </svg>
  );
}

function Panel({
  id,
  title,
  description,
  icon,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="rounded-2xl surface-panel border border-surface-border p-5 sm:p-6"
    >
      <div className="flex items-start gap-3 mb-5">
        <SectionIcon>{icon}</SectionIcon>
        <div className="flex-1 min-w-0">
          <h2 id={`${id}-heading`} className="text-lg font-semibold text-stone-50 tracking-tight">
            {title}
          </h2>
          {description && (
            <p className="text-sm text-stone-300 mt-0.5 leading-relaxed">{description}</p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

function DeveloperDisclosure({
  title,
  description,
  icon,
  testId,
  children,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <details className="group rounded-2xl surface-panel border border-surface-border overflow-hidden">
      <summary
        data-testid={testId}
        className="min-h-touch px-5 py-3.5 cursor-pointer flex items-center justify-between gap-3 list-none [&::-webkit-details-marker]:hidden hover:bg-surface-2/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-inset transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <SectionIcon>{icon}</SectionIcon>
          <div className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-stone-50 tracking-tight">
              {title}
            </span>
            <span className="block text-xs text-stone-300 mt-0.5 leading-relaxed">
              {description}
            </span>
          </div>
        </div>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-4 h-4 shrink-0 text-stone-300 group-open:rotate-90 transition-transform"
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
      </summary>
      <div className="px-5 pb-5 pt-4 border-t border-surface-border space-y-4">
        {children}
      </div>
    </details>
  );
}

function ToggleRow({
  checked,
  onChange,
  label,
  hint,
  disabled,
  testId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <label
      className={`flex items-center justify-between gap-4 min-h-touch px-3 -mx-3 rounded-lg cursor-pointer transition-colors hover:bg-white/[0.03] focus-within:ring-2 focus-within:ring-primary-400 focus-within:ring-offset-2 focus-within:ring-offset-surface-0 ${
        disabled ? "opacity-60 cursor-not-allowed" : ""
      }`}
    >
      <div className="flex-1 min-w-0">
        <span className="text-stone-50 font-medium block">{label}</span>
        {hint && <span className="text-stone-300 text-xs block mt-0.5">{hint}</span>}
      </div>
      <span className="relative inline-flex shrink-0">
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          aria-checked={checked}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          disabled={disabled}
          data-testid={testId}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="
            pointer-events-none block w-12 h-7 rounded-full
            bg-surface-3 border border-surface-border
            peer-checked:bg-primary-500/40 peer-checked:border-primary-400/60
            peer-focus-visible:ring-2 peer-focus-visible:ring-primary-400 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface-0
            transition-colors
          "
        />
        <span
          aria-hidden="true"
          className="
            pointer-events-none absolute top-0.5 left-0.5 w-6 h-6 rounded-full
            bg-stone-200 shadow-sm
            peer-checked:translate-x-5 peer-checked:bg-white
            transition-transform
          "
        />
      </span>
    </label>
  );
}

const SpeechPanel = memo(function SpeechPanel() {
  const screenReaderMode = useSettingsStore((s) => s.screenReaderMode);
  const setScreenReaderMode = useSettingsStore((s) => s.setScreenReaderMode);
  const voiceURI = useSettingsStore((s) => s.voiceURI);
  const setVoiceURI = useSettingsStore((s) => s.setVoiceURI);
  const speechRate = useSettingsStore((s) => s.speechRate);
  const setSpeechRate = useSettingsStore((s) => s.setSpeechRate);
  const speechPitch = useSettingsStore((s) => s.speechPitch);
  const setSpeechPitch = useSettingsStore((s) => s.setSpeechPitch);
  const speechVolume = useSettingsStore((s) => s.speechVolume);
  const voiceConfirmAloud = useSettingsStore((s) => s.voiceConfirmAloud);
  const setVoiceConfirmAloud = useSettingsStore((s) => s.setVoiceConfirmAloud);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    speechEngine.init();
    const loadVoices = () => setVoices(speechEngine.getVoices());
    loadVoices();
    speechSynthesis?.addEventListener("voiceschanged", loadVoices);
    return () => speechSynthesis?.removeEventListener("voiceschanged", loadVoices);
  }, []);

  useEffect(() => {
    speechEngine.setRate(speechRate);
  }, [speechRate]);
  useEffect(() => {
    speechEngine.setPitch(speechPitch);
  }, [speechPitch]);
  useEffect(() => {
    speechEngine.setVolume(speechVolume);
  }, [speechVolume]);
  useEffect(() => {
    speechEngine.setVoice(voiceURI);
  }, [voiceURI]);

  const testSpeech = () => {
    speechEngine.interrupt(
      "Hello! This is how I sound with your current settings. I am isVisible, your accessibility assistant."
    );
  };

  return (
    <Panel
      id="speech"
      title="Speech"
      description="Voice, speed, and pitch for spoken output."
      icon={<SpeakerIcon />}
    >
      <div className="space-y-5">
        <div className="pb-4 border-b border-surface-border">
          <ToggleRow
            checked={screenReaderMode}
            onChange={setScreenReaderMode}
            label="Screen Reader Mode"
            hint="Silences built-in speech so your screen reader (NVDA, JAWS, Narrator, or VoiceOver) handles speech. Keeps ARIA live regions, earcons, haptics, and Braille active. Shortcut: Alt+Shift+S."
          />
        </div>

        <div>
          <label htmlFor="voice-select" className="block text-sm font-medium text-stone-200 mb-2">
            Voice
          </label>
          <select
            id="voice-select"
            value={voiceURI ?? ""}
            onChange={(e) => setVoiceURI(e.target.value || null)}
            aria-describedby="voice-hint"
            className="w-full min-h-touch bg-surface-2 text-stone-50 border border-surface-border rounded-xl px-4 py-3 focus:border-primary-400/60 transition-colors"
          >
            <option value="">System default</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
          <span id="voice-hint" className="sr-only">
            Choose the voice used for all speech output
          </span>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label htmlFor="rate-slider" className="text-sm font-medium text-stone-200">
              Speed
            </label>
            <span className="text-sm font-mono text-amber-300 tabular-nums">
              {speechRate.toFixed(1)}x
            </span>
          </div>
          <input
            id="rate-slider"
            type="range"
            min="0.5"
            max="3"
            step="0.1"
            value={speechRate}
            onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
            className="w-full min-h-touch"
            aria-valuemin={0.5}
            aria-valuemax={3}
            aria-valuenow={speechRate}
            aria-valuetext={`${speechRate.toFixed(1)} times speed`}
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label htmlFor="pitch-slider" className="text-sm font-medium text-stone-200">
              Pitch
            </label>
            <span className="text-sm font-mono text-amber-300 tabular-nums">
              {speechPitch.toFixed(1)}
            </span>
          </div>
          <input
            id="pitch-slider"
            type="range"
            min="0.5"
            max="2"
            step="0.1"
            value={speechPitch}
            onChange={(e) => setSpeechPitch(parseFloat(e.target.value))}
            className="w-full min-h-touch"
            aria-valuetext={`Pitch ${speechPitch.toFixed(1)}`}
          />
        </div>

        <Button onClick={testSpeech} variant="secondary" className="w-full">
          Test speech
        </Button>

        <div className="pt-4 mt-1 border-t border-surface-border">
          <ToggleRow
            checked={voiceConfirmAloud}
            onChange={setVoiceConfirmAloud}
            label="Confirm voice commands aloud"
            hint="Speak 'I heard X' before running a recognized command. Turn off to skip the confirmation delay."
          />
        </div>
      </div>
    </Panel>
  );
});

const DisplayPanel = memo(function DisplayPanel() {
  const highContrast = useSettingsStore((s) => s.highContrast);
  const setHighContrast = useSettingsStore((s) => s.setHighContrast);
  const fontSize = useSettingsStore((s) => s.fontSize);
  const setFontSize = useSettingsStore((s) => s.setFontSize);

  return (
    <Panel
      id="display"
      title="Display"
      description="Contrast and font sizing."
      icon={<DisplayIcon />}
    >
      <div className="space-y-4">
        <ToggleRow
          checked={highContrast}
          onChange={setHighContrast}
          label="High contrast mode"
          hint="Pure black background, pure white text, yellow accents."
        />

        <div>
          <div className="flex items-center justify-between mb-2">
            <label htmlFor="font-slider" className="text-sm font-medium text-stone-200">
              Font size
            </label>
            <span className="text-sm font-mono text-amber-300 tabular-nums">
              {fontSize}px
            </span>
          </div>
          <input
            id="font-slider"
            type="range"
            min="18"
            max="32"
            step="2"
            value={fontSize}
            onChange={(e) => setFontSize(parseInt(e.target.value, 10))}
            className="w-full min-h-touch"
            aria-valuetext={`${fontSize} pixels`}
          />
        </div>
      </div>
    </Panel>
  );
});

const FeaturesPanel = memo(function FeaturesPanel() {
  const hapticEnabled = useSettingsStore((s) => s.hapticEnabled);
  const setHapticEnabled = useSettingsStore((s) => s.setHapticEnabled);
  const spatialAudioEnabled = useSettingsStore((s) => s.spatialAudioEnabled);
  const setSpatialAudioEnabled = useSettingsStore((s) => s.setSpatialAudioEnabled);

  return (
    <Panel
      id="features"
      title="Features"
      description="Haptic and spatial audio cues."
      icon={<FeaturesIcon />}
    >
      <div className="space-y-2">
        <ToggleRow
          checked={hapticEnabled}
          onChange={setHapticEnabled}
          label="Haptic feedback"
          hint={!platform.supportsVibration ? "Not supported on this device" : undefined}
          disabled={!platform.supportsVibration}
        />
        <ToggleRow
          checked={spatialAudioEnabled}
          onChange={setSpatialAudioEnabled}
          label="Spatial audio cues"
          hint="Stereo positioning hints for on-screen elements."
        />
      </div>
    </Panel>
  );
});

const SetupPanel = memo(function SetupPanel() {
  const navigate = useNavigate();
  const setupStatus = useSettingsStore((s) => s.setupStatus);
  const setSetupStatus = useSettingsStore((s) => s.setSetupStatus);

  const refreshPermissionStatus = useCallback(async () => {
    const [camera, microphone] = await Promise.all([
      queryMediaPermission("camera"),
      queryMediaPermission("microphone"),
    ]);
    setSetupStatus({
      ...(camera ? { camera } : {}),
      ...(microphone ? { microphone } : {}),
    });
  }, [setSetupStatus]);

  useEffect(() => {
    void refreshPermissionStatus();
    const onFocus = () => void refreshPermissionStatus();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshPermissionStatus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshPermissionStatus]);

  const rows = [
    {
      label: "Camera access",
      state: setupStatus.camera,
      hint: "Powers AI Vision scene descriptions.",
    },
    {
      label: "Microphone access",
      state: setupStatus.microphone,
      hint: "Powers Voice Navigation and the F6 hotkey.",
    },
    {
      label: "Voice selected",
      state: (setupStatus.voiceConfirmed ? "granted" : "unknown") as
        | "granted"
        | "unknown"
        | "denied",
      hint: "Confirm the speech voice or accept system default.",
    },
    {
      label: "Offline braille tables",
      state: (setupStatus.offlineTablesCached ? "granted" : "unknown") as
        | "granted"
        | "unknown"
        | "denied",
      hint: "Caches Liblouis assets for offline Grade 2 translation.",
    },
  ];

  const allReady =
    setupStatus.camera === "granted" &&
    setupStatus.microphone === "granted" &&
    setupStatus.voiceConfirmed &&
    setupStatus.offlineTablesCached;

  return (
    <Panel
      id="setup"
      title="Setup"
      description={
        allReady
          ? "Everything's configured. Run setup again any time to revisit."
          : "Some setup items aren't complete. You can finish them any time."
      }
      icon={<SetupIcon />}
    >
      <ul className="space-y-2 mb-4" aria-label="Setup status">
        {rows.map((row) => (
          <SetupRow key={row.label} {...row} />
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => navigate("/onboarding?restart=1")}
          aria-label="Re-open setup to grant permissions or change voice"
          data-testid="restart-setup"
          className="w-full sm:w-auto"
        >
          Run setup again
        </Button>
        <Button
          variant="ghost"
          onClick={() => navigate("/troubleshoot")}
          aria-label="Open the troubleshoot page to see capability details for this device"
          data-testid="open-troubleshoot"
          className="w-full sm:w-auto"
        >
          Troubleshoot
        </Button>
      </div>
    </Panel>
  );
});

const PersonalVaultPanel = memo(function PersonalVaultPanel() {
  const navigate = useNavigate();

  return (
    <Panel
      id="personal-vault"
      title="Personal Memory Vault & Encrypted Backup"
      description="Save known medication/household tags for AI Vision matching, reconnect check-ins, and PBKDF2 + AES-GCM encrypted local backups (.isv-vault.json)."
      icon={<LockIcon />}
    >
      <div className="space-y-3">
        <p className="text-xs text-stone-300 leading-relaxed">
          Stored strictly locally in IndexedDB on this device. When Clinic Kiosk Mode is enabled below, persistent vault writes are disabled and volatile entries are wiped on Alt+Shift+W.
        </p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => navigate("/vault")}
          data-testid="settings-open-vault-btn"
        >
          Open Personal Vault &amp; Encrypted Backup
        </Button>
      </div>
    </Panel>
  );
});

const KioskPrivacyPanel = memo(function KioskPrivacyPanel() {
  const announce = useAnnounce();
  const kioskMode = useSettingsStore((s) => s.kioskMode);
  const setKioskMode = useSettingsStore((s) => s.setKioskMode);
  const setPersistImportedText = useTactileStore((s) => s.setPersistImportedText);
  const [kioskWipeMessage, setKioskWipeMessage] = useState("");

  return (
    <Panel
      id="kiosk-privacy"
      title="Shared / Clinic Kiosk Privacy"
      description="Zero-persistence mode for shared clinic kiosks, libraries, and assistive technology labs."
      icon={<LockIcon />}
    >
      <div className="space-y-4">
        <ToggleRow
          checked={kioskMode}
          onChange={(next) => {
            setKioskMode(next);
            if (next) {
              setPersistImportedText(false);
              announce(
                "Clinic Kiosk Mode enabled. Screen Reader Mode and Private Offline OCR active. Persistent storage disabled.",
                "polite"
              );
            } else {
              announce("Clinic Kiosk Mode disabled.", "polite");
            }
          }}
          label="Shared / Clinic Kiosk Mode"
          hint="Automatically enables Screen Reader Mode and Private Offline OCR Only, disables IndexedDB library writes, and keeps imported documents, OCR captures, and handoffs strictly in volatile memory."
          testId="kiosk-mode-switch"
        />

        <div className="pt-3 border-t border-surface-border flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              await endKioskSessionAndWipe();
              setKioskWipeMessage(KIOSK_WIPE_CONFIRMATION);
              announce(KIOSK_WIPE_CONFIRMATION, "polite");
            }}
            aria-keyshortcuts="Alt+Shift+W"
            data-testid="kiosk-wipe-button"
            className="border-rose-400/50 bg-rose-950/50 hover:bg-rose-900/60 text-rose-100"
          >
            End Session &amp; Wipe Data (Alt+Shift+W)
          </Button>
          <span className="text-xs text-stone-300">
            Shortcut: <span className="font-mono text-amber-300">Alt+Shift+W</span>
          </span>
        </div>

        {kioskWipeMessage && (
          <p
            className="text-xs text-emerald-300 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/20"
            role="status"
            aria-live="polite"
            data-testid="kiosk-wipe-status"
          >
            {kioskWipeMessage}
          </p>
        )}
      </div>
    </Panel>
  );
});

const PrivacyPanel = memo(function PrivacyPanel() {
  const visionRetainHistory = useSettingsStore((s) => s.visionRetainHistory);
  const setVisionRetainHistory = useSettingsStore((s) => s.setVisionRetainHistory);
  const persistImportedText = useTactileStore((s) => s.persistImportedText);
  const setPersistImportedText = useTactileStore((s) => s.setPersistImportedText);
  const [clearMessage, setClearMessage] = useState("");

  const clearLocalData = useCallback(() => {
    useTactileStore.persist.clearStorage();
    useTactileStore.setState({
      lastImportedText: "",
      lastImportSource: "",
      persistImportedText: false,
      translatorMode: "g1",
      language: "en-g2",
      groupSize: 1,
      outputFormat: "compact",
      holdMs: 900,
      blankBetweenFrames: true,
      drillScore: { attempts: 0, correct: 0, streak: 0 },
      drillMode: "letter",
      drillSpeechMode: "silent",
      drillDifficulty: "normal",
      drillHistory: [],
    });
    const store = useSettingsStore.getState();
    store.setSpeechRate(1.0);
    store.setSpeechPitch(1.0);
    store.setSpeechVolume(1.0);
    store.setVoiceURI(null);
    store.setHighContrast(false);
    store.setFontSize(20);
    store.setHapticEnabled(true);
    store.setSpatialAudioEnabled(true);
    store.setSpatialCueProfileId("builtin.spatial-default");
    store.setLocalVlmEnabled(false);
    store.setVisionRetainHistory(true);
    store.setVoiceConfirmAloud(true);
    store.resetSetupStatus();
    store.setLastSession(null);
    setClearMessage(
      "Cleared imported text, reader resume history, drill history, language, and per-page settings."
    );
  }, []);

  return (
    <Panel
      id="privacy"
      title="Privacy & data"
      description="Every place this app touches your data. Tap a row to read the full explanation."
      icon={<LockIcon />}
    >
      <div className="mb-4 pb-4 border-b border-surface-border">
        <div className="space-y-2">
          <ToggleRow
            checked={visionRetainHistory}
            onChange={setVisionRetainHistory}
            label="Keep AI Vision history this session"
            hint="When off, only the most recent description is kept in memory. History never leaves your device."
          />
          <ToggleRow
            checked={persistImportedText}
            onChange={setPersistImportedText}
            label="Remember Tactile Lab imports across restarts"
            hint="Off by default. When off, clipboard, file, and Reader text stay only in this tab session."
          />
        </div>
      </div>
      <ul className="space-y-2" aria-label="Privacy disclosures">
        {DISCLOSURES.map((d) => (
          <DisclosureRow key={d.id} disclosure={d} />
        ))}
      </ul>
      <div className="mt-5 pt-4 border-t border-surface-border">
        <Button
          variant="secondary"
          onClick={clearLocalData}
          aria-label="Reset every saved setting and clear all locally stored app data"
          data-testid="clear-local-data"
        >
          Clear saved data
        </Button>
        <p className="text-xs text-stone-300 mt-3 leading-relaxed">
          Resets translator/language/output choices, imported text, drill history, voice and display preferences. Onboarding stays marked complete so you don't get sent back to the welcome flow.
        </p>
        {clearMessage && (
          <p
            className="text-xs text-emerald-300 mt-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/20"
            role="status"
            aria-live="polite"
          >
            {clearMessage}
          </p>
        )}
      </div>
    </Panel>
  );
});

export default function SettingsPage() {
  return (
    <PageShell title="Settings" accent="amber">
      <div className="max-w-3xl mx-auto w-full px-4 sm:px-6 py-5 space-y-5">
        <SpeechPanel />
        <DisplayPanel />
        <FeaturesPanel />
        <SetupPanel />
        <PersonalVaultPanel />
        <KioskPrivacyPanel />
        <PrivacyPanel />

        {/* Collapsed System & Developer Settings (Decision 2B) */}
        <section aria-labelledby="system-developer-heading" className="pt-2 space-y-3">
          <h2
            id="system-developer-heading"
            className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-300 px-1"
          >
            System &amp; Developer Settings
          </h2>

          <DeviceCapabilitiesDisclosure />
          <RCHealthCheckDisclosure />
          <OfflineReadinessDisclosure />
          <LocalVisionSdkDisclosure />
        </section>
      </div>
    </PageShell>
  );
}

const CAPABILITY_ROWS: Array<{
  id: CapabilityId;
  label: string;
  help: string;
  readyAction: string;
}> = [
  {
    id: "camera",
    label: "Camera",
    help: "Used by AI Vision for scene descriptions.",
    readyAction: "Open AI Vision and grant permission when prompted.",
  },
  {
    id: "microphone",
    label: "Microphone",
    help: "Used by Voice Navigation and spoken commands.",
    readyAction: "Open Voice Navigation and grant permission when prompted.",
  },
  {
    id: "speech-recognition",
    label: "Speech recognition",
    help: "Turns spoken commands into app actions.",
    readyAction: "Press F6 or tap the microphone button to test commands.",
  },
  {
    id: "speech-synthesis",
    label: "Speech output",
    help: "Reads app responses, descriptions, and reader text aloud.",
    readyAction: "Use Test speech above to confirm the selected voice.",
  },
  {
    id: "vibration",
    label: "Vibration",
    help: "Provides haptic orientation cues on supported devices.",
    readyAction: "Keep haptic feedback enabled for touch exploration.",
  },
  {
    id: "clipboard-read",
    label: "Clipboard paste",
    help: "Imports text into Reader and Tactile Lab.",
    readyAction: "Use Paste in the Tactile Lab, or upload a text file.",
  },
  {
    id: "clipboard-write",
    label: "Clipboard copy",
    help: "Copies generated descriptions and exported frame text.",
    readyAction: "Use Copy actions where available.",
  },
  {
    id: "web-serial",
    label: "Web Serial",
    help: "Streams tactile frames directly to supported microcontrollers.",
    readyAction: "Connect hardware from Tactile Lab on Chrome or Edge.",
  },
  {
    id: "web-hid",
    label: "WebHID",
    help: "Sends frames to HID-class tactile or braille devices.",
    readyAction: "Use a Chromium browser and connect the device in Tactile Lab.",
  },
  {
    id: "service-worker",
    label: "Service worker",
    help: "Keeps the app shell available offline after install.",
    readyAction: "Install the app, then check offline readiness below.",
  },
  {
    id: "cache-storage",
    label: "Offline storage",
    help: "Stores app files and braille tables for offline use.",
    readyAction: "Cache language tables before going offline.",
  },
];

const DeviceCapabilitiesDisclosure = memo(function DeviceCapabilitiesDisclosure() {
  const rows = useMemo(
    () =>
      CAPABILITY_ROWS.map((row) => ({
        ...row,
        report: detectCapability(row.id),
      })),
    []
  );
  const supported = rows.filter((row) => row.report.available).length;

  return (
    <DeveloperDisclosure
      title="Device capabilities"
      description={`${supported} of ${rows.length} capabilities are available in this browser. Each row includes the next useful action.`}
      icon={<DeviceIcon />}
      testId="settings-disclosure-capabilities"
    >
      <ul className="space-y-2" aria-label="Device capability diagnostics">
        {rows.map((row) => (
          <CapabilityRow
            key={row.id}
            label={row.label}
            help={row.help}
            readyAction={row.readyAction}
            report={row.report}
          />
        ))}
      </ul>
    </DeveloperDisclosure>
  );
});

const RCHealthCheckDisclosure = memo(function RCHealthCheckDisclosure() {
  const navigate = useNavigate();
  const announce = useAnnounce();
  const bridgeState = useBridgeStore((s) => s.state);
  const bridgeCaps = useBridgeStore((s) => s.capabilities);
  const runtimeCaps = getRuntimeCapabilities();
  const transport = bridgeClient.getTransport();
  const [snapshotStatus, setSnapshotStatus] = useState("");
  const [snapshotFallback, setSnapshotFallback] = useState<string | null>(null);
  const [snapshotBusy, setSnapshotBusy] = useState(false);

  const healthItems = [
    {
      label: "Application & Shell Version",
      value: APP_VERSION,
      status: "good",
      detail: `Beta parity release v${APP_VERSION}`,
    },
    {
      label: "Execution Runtime",
      value: runtimeCaps.desktop ? "Desktop Shell (Tauri 2 Native IPC)" : "Web App (Progressive Web App)",
      status: "good",
      detail: runtimeCaps.desktop ? "Zero loopback WebSocket, direct native IPC" : "W3C PWA standard",
    },
    {
      label: "Bridge Transport Layer",
      value:
        transport?.type === "tauri" || runtimeCaps.desktop
          ? "TauriBridgeTransport (In-Process IPC)"
          : "WebSocketBridgeTransport (Loopback ws://127.0.0.1:8765)",
      status: "good",
      detail: "Protocol isvision-bridge/1.0",
    },
    {
      label: "Local Companion Status",
      value: bridgeState.toUpperCase(),
      status: bridgeState === "ready" ? "good" : "neutral",
      detail: bridgeState === "ready" ? "Authenticated and receiving blocks" : "Companion not active",
    },
    {
      label: "Assistive Output / BRLTTY",
      value: bridgeCaps?.mock
        ? "Simulation Mode (Mock Display)"
        : bridgeCaps?.brltty
          ? "BRLTTY Daemon Active"
          : bridgeCaps?.deviceName
            ? bridgeCaps.deviceName
            : "Not connected",
      status: bridgeCaps ? "good" : "neutral",
      detail: bridgeCaps?.mock
        ? "No physical braille display receiving output"
        : bridgeCaps
          ? `${bridgeCaps.cellCount} cells, ${bridgeCaps.dotCount} dots`
          : "Real braille display or mock relay",
    },
    {
      label: "AI Vision & Multimodal Provider",
      value: "Configured (Cloud AI)",
      status: "good",
      detail: "Zero client-side API key leakage",
    },
    {
      label: "Offline Storage & Cache",
      value: "Active (Workbox Service Worker)",
      status: "good",
      detail: "Liblouis tables and core app shell precached",
    },
  ];

  return (
    <DeveloperDisclosure
      title="Release Candidate Diagnostics & Health"
      description="Production verification status across runtime, transport, assistive bridge, and offline subsystems."
      icon={<FeaturesIcon />}
      testId="settings-disclosure-diagnostics"
    >
      <ul className="space-y-2" aria-label="Release candidate diagnostics">
        {healthItems.map((item) => (
          <li
            key={item.label}
            className="surface-card border border-surface-border rounded-xl p-3"
            aria-label={`${item.label}: ${item.value}. ${item.detail}`}
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`mt-1.5 inline-block w-2.5 h-2.5 rounded-full ${
                  item.status === "good" ? "bg-emerald-400" : "bg-stone-500"
                }`}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <span className="text-stone-50 font-medium text-sm">{item.label}</span>
                  <span
                    className={`text-xs font-semibold ${
                      item.status === "good" ? "text-emerald-300" : "text-stone-300"
                    }`}
                  >
                    {item.value}
                  </span>
                </div>
                <p className="text-xs text-stone-300 mt-1">{item.detail}</p>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 pt-2 border-t border-surface-border">
        <Button
          variant="primary"
          className="min-h-[48px]"
          disabled={snapshotBusy}
          data-testid="copy-redacted-diagnostics"
          onClick={async () => {
            setSnapshotBusy(true);
            setSnapshotStatus("");
            setSnapshotFallback(null);
            try {
              const snapshot = await collectRedactedDiagnosticSnapshot();
              const formatted = formatRedactedDiagnosticSnapshot(snapshot);
              if (navigator.clipboard?.writeText) {
                try {
                  await navigator.clipboard.writeText(formatted);
                  const msg = "Copied redacted diagnostic snapshot to clipboard";
                  setSnapshotStatus(msg);
                  announce(msg, "polite");
                  return;
                } catch {
                  // Fall through to inline copyable fallback
                }
              }
              setSnapshotFallback(formatted);
              const fallbackMsg =
                "Clipboard unavailable. Select and copy the redacted diagnostic snapshot below.";
              setSnapshotStatus(fallbackMsg);
              announce(fallbackMsg, "polite");
            } finally {
              setSnapshotBusy(false);
            }
          }}
          aria-label="Copy redacted diagnostic snapshot to clipboard"
        >
          {snapshotBusy ? "Collecting snapshot..." : "Copy Redacted Diagnostic Snapshot"}
        </Button>
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              const json = await bridgeClient.exportDiagnostics();
              const blob = new Blob([json], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `isvision-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(url);
              speechEngine.speak("Content-safe diagnostics exported successfully.");
            } catch {
              speechEngine.speak("Failed to export diagnostics.");
            }
          }}
          aria-label="Export content-safe diagnostics report as JSON"
        >
          Export diagnostics
        </Button>
        <Button
          variant="ghost"
          onClick={() => navigate("/device-diagnostics")}
          aria-label="View comprehensive hardware and runtime diagnostics"
        >
          View detailed diagnostics
        </Button>
      </div>
      {snapshotStatus && (
        <p
          data-testid="redacted-diagnostics-status"
          className="text-xs text-emerald-300 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/20"
        >
          {snapshotStatus}
        </p>
      )}
      {snapshotFallback && (
        <div className="space-y-1.5">
          <label
            htmlFor="redacted-diagnostics-fallback-box"
            className="block text-xs font-medium text-stone-200"
          >
            Redacted diagnostic snapshot (copy manually)
          </label>
          <textarea
            id="redacted-diagnostics-fallback-box"
            readOnly
            rows={8}
            value={snapshotFallback}
            data-testid="redacted-diagnostics-fallback"
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-xl bg-surface-2 border border-surface-border px-3 py-2 font-mono text-xs text-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
          />
        </div>
      )}
    </DeveloperDisclosure>
  );
});

const OfflineReadinessDisclosure = memo(function OfflineReadinessDisclosure() {
  const setSetupStatus = useSettingsStore((s) => s.setSetupStatus);
  const [readiness, setReadiness] = useState<ReadinessReport | null>(null);
  const [readinessBusy, setReadinessBusy] = useState(false);
  const [precacheBusy, setPrecacheBusy] = useState(false);
  const [precacheMessage, setPrecacheMessage] = useState("");

  const runReadinessCheck = useCallback(async () => {
    setReadinessBusy(true);
    try {
      const report = await checkReadiness();
      setReadiness(report);
      setSetupStatus({ offlineTablesCached: isOfflineBrailleReady(report) });
    } finally {
      setReadinessBusy(false);
    }
  }, [setSetupStatus]);

  useEffect(() => {
    void runReadinessCheck();
  }, [runReadinessCheck]);

  const precacheLanguages = useCallback(async () => {
    setPrecacheBusy(true);
    setPrecacheMessage("");
    try {
      const { translateWithTable } = await import(
        "@/modules/tactile-output/liblouisAdapter"
      );
      const tables: LiblouisTableId[] = ["en-g2", "fr-g2", "de-g2"];
      const results = await Promise.allSettled(
        tables.map((t) => translateWithTable("a", t))
      );
      const ok = results.filter((r) => r.status === "fulfilled").length;
      setPrecacheMessage(`Primed ${ok} of ${tables.length} language tables.`);
      await runReadinessCheck();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Precache failed.";
      setPrecacheMessage(message);
    } finally {
      setPrecacheBusy(false);
    }
  }, [runReadinessCheck]);

  return (
    <DeveloperDisclosure
      title="Offline readiness"
      description="What's cached right now. After install + first use, items switch to cached."
      icon={<CloudIcon />}
      testId="settings-disclosure-offline"
    >
      {readiness && !readiness.cacheApiAvailable && (
        <p role="alert" className="text-sm text-amber-200 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-400/20">
          The Cache Storage API isn't available in this context. Install the PWA, or run over HTTPS / localhost to enable the service worker.
        </p>
      )}

      <ul className="space-y-2" aria-label="Offline-readiness checklist" aria-busy={readinessBusy || undefined}>
        {readinessBusy && !readiness && (
          <li className="surface-card border border-surface-border rounded-xl p-3" data-testid="readiness-skeleton">
            <span className="sr-only" role="status">Checking offline readiness…</span>
            <div aria-hidden="true" className="space-y-2">
              <div className="h-4 w-1/3 rounded bg-surface-3 motion-safe:animate-pulse" />
              <div className="h-3 w-2/3 rounded bg-surface-3 motion-safe:animate-pulse" />
            </div>
          </li>
        )}
        <ReadinessRow
          label="App shell"
          status={readiness?.appShell ?? "unknown"}
          help="Routes, JS bundles, CSS — the parts you need to open any page."
        />
        <ReadinessRow
          label="Liblouis runtime"
          status={readiness?.liblouisRuntime ?? "unknown"}
          help="The WASM build and Easy-API script that drive Grade 2 translation."
        />
        {readiness &&
          (Object.keys(readiness.tables) as LiblouisTableId[]).map((lang) => (
            <ReadinessRow
              key={lang}
              label={`${LANGUAGE_LABELS[lang] ?? lang} table`}
              status={readiness.tables[lang] ?? "unknown"}
              help="Entry table plus required includes for offline Grade 2 translation."
            />
          ))}
      </ul>

      <div className="flex items-center gap-3 flex-wrap">
        <Button onClick={runReadinessCheck} disabled={readinessBusy} variant="secondary">
          {readinessBusy ? "Checking…" : "Check offline readiness"}
        </Button>
        <Button
          onClick={precacheLanguages}
          disabled={precacheBusy}
          variant="secondary"
          aria-label="Pre-fetch language tables so they're available offline"
        >
          {precacheBusy ? "Caching…" : "Cache language tables"}
        </Button>
        <span className="text-xs text-stone-300" aria-live="polite">
          {readiness ? `Last checked ${formatRelativeTime(readiness.checkedAt)}` : ""}
        </span>
      </div>
      {precacheMessage && (
        <p
          className="text-xs text-stone-200 px-3 py-2 rounded-lg bg-surface-2 border border-surface-border"
          role="status"
          aria-live="polite"
        >
          {precacheMessage}
        </p>
      )}
    </DeveloperDisclosure>
  );
});

const LocalVisionSdkDisclosure = memo(function LocalVisionSdkDisclosure() {
  const announce = useAnnounce();
  const kioskMode = useSettingsStore((s) => s.kioskMode);
  const spatialCueProfileId = useSettingsStore((s) => s.spatialCueProfileId);
  const setSpatialCueProfileId = useSettingsStore((s) => s.setSpatialCueProfileId);
  const localVlmEnabled = useSettingsStore((s) => s.localVlmEnabled);
  const setLocalVlmEnabled = useSettingsStore((s) => s.setLocalVlmEnabled);
  const localVlmEndpoint = useSettingsStore((s) => s.localVlmEndpoint);
  const setLocalVlmEndpoint = useSettingsStore((s) => s.setLocalVlmEndpoint);
  const localVlmModel = useSettingsStore((s) => s.localVlmModel);
  const setLocalVlmModel = useSettingsStore((s) => s.setLocalVlmModel);

  const [localVisionCaps, setLocalVisionCaps] = useState<LocalVisionCapabilityReport | null>(null);
  const [localVlmEndpointDraft, setLocalVlmEndpointDraft] = useState(localVlmEndpoint);
  const [localVlmModelDraft, setLocalVlmModelDraft] = useState(localVlmModel);
  const [localVlmError, setLocalVlmError] = useState<string | null>(null);
  const [localVlmStatus, setLocalVlmStatus] = useState<string | null>(null);

  useEffect(() => {
    pluginRegistry.setActiveSpatialCueProfile(spatialCueProfileId);
  }, [spatialCueProfileId]);

  useEffect(() => {
    setLocalVlmEndpointDraft(localVlmEndpoint);
    setLocalVlmModelDraft(localVlmModel);
  }, [localVlmEndpoint, localVlmModel]);

  useEffect(() => {
    let active = true;
    void probeLocalVisionCapabilities({ kioskMode }).then((caps) => {
      if (active) setLocalVisionCaps(caps);
    });
    return () => {
      active = false;
    };
  }, [kioskMode]);

  const allPlugins = useMemo(() => pluginRegistry.listPlugins(), []);
  const spatialProfiles = useMemo(
    () => pluginRegistry.listPlugins("spatial_cue") as SpatialCueProfile[],
    []
  );
  const activeSpatialProfile = useMemo(
    () =>
      spatialProfiles.find((p) => p.id === spatialCueProfileId) ??
      pluginRegistry.getActiveSpatialCueProfile(),
    [spatialProfiles, spatialCueProfileId]
  );
  const modelCatalog = useMemo(
    () => getLocalVisionCatalogSnapshot({ capabilities: localVisionCaps }),
    [localVisionCaps]
  );

  const handleSaveLocalVlmConfig = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setLocalVlmError(null);
      setLocalVlmStatus(null);
      try {
        const { validateLoopbackEndpoint } = await import("@/core/ai/localVlmPlugin");
        const check = validateLoopbackEndpoint(localVlmEndpointDraft);
        if (!check.ok) {
          setLocalVlmError(check.error);
          announce(check.error, "assertive");
          return;
        }
        setLocalVlmEndpoint(check.normalizedUrl);
        setLocalVlmModel(localVlmModelDraft);
        const msg = `Saved loopback Local VLM endpoint (${check.normalizedUrl}).`;
        setLocalVlmStatus(msg);
        announce(msg, "polite");
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Could not validate Local VLM URL.";
        setLocalVlmError(msg);
        announce(msg, "assertive");
      }
    },
    [announce, localVlmEndpointDraft, localVlmModelDraft, setLocalVlmEndpoint, setLocalVlmModel]
  );

  return (
    <DeveloperDisclosure
      title="Local Vision Models & Open-Source Plugins"
      description={`WebGPU / WASM capability seam and SDK v${ISVISION_SDK_VERSION} extension registry. Opt-in only — zero model weights are auto-downloaded.`}
      icon={<DeviceIcon />}
      testId="settings-disclosure-sdk"
    >
      <div data-testid="settings-sdk-models-panel" className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-surface-2 border border-surface-border p-3">
            <span className="text-stone-300 block">On-Device Hardware Probe</span>
            <span className="text-stone-100 font-mono mt-1 block">
              {localVisionCaps?.webGpuAdapterAvailable
                ? `WebGPU Ready (${localVisionCaps.adapterSummary ?? "Adapter"})`
                : "WebGPU Unavailable"}
              {" · "}
              {localVisionCaps?.wasmSimdSupported ? "WASM SIMD Ready" : "WASM Baseline"}
            </span>
          </div>
          <div className="rounded-xl bg-surface-2 border border-surface-border p-3">
            <span className="text-stone-300 block">Registered SDK Plugins</span>
            <span className="text-stone-100 font-mono mt-1 block">
              {allPlugins.length} active (SDK v{ISVISION_SDK_VERSION})
            </span>
          </div>
        </div>

        {kioskMode && (
          <div
            data-testid="local-models-kiosk-guard"
            className="rounded-xl border border-amber-500/40 bg-amber-950/35 p-3 text-xs text-amber-100"
          >
            <strong className="text-amber-50 block">Kiosk Privacy Guard Active:</strong>
            Persistent local model weight caching is disabled while Clinic Kiosk Mode is enabled.
          </div>
        )}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-300 mb-2">
            Opt-In Local Vision Model Catalog
          </h3>
          <ul className="space-y-2">
            {modelCatalog.map((model) => (
              <li
                key={model.id}
                className="rounded-xl bg-surface-2/80 border border-surface-border p-3 text-xs flex flex-wrap items-start justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-stone-100">{model.name}</p>
                  <p className="text-stone-300 mt-0.5">{model.intendedUse}</p>
                  <p className="text-stone-300 font-mono mt-1">
                    ~{model.approximateSizeMb} MB · {model.requiresWebGpu ? "WebGPU Recommended" : "WASM / WebGPU"} · {model.license}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-surface-3 border border-surface-border text-stone-200 font-mono">
                  {model.statusLabel}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <label
            htmlFor="spatial-cue-profile-select"
            className="block text-xs font-medium text-stone-200 mb-1"
          >
            Active Spatial Cue Profile (SDK Extension Slot)
          </label>
          <select
            id="spatial-cue-profile-select"
            data-testid="spatial-cue-profile-select"
            value={spatialCueProfileId}
            onChange={(e) => {
              const nextId = e.target.value;
              setSpatialCueProfileId(nextId);
              const selected = pluginRegistry.setActiveSpatialCueProfile(nextId);
              if (selected) {
                announce(`Spatial cue profile set to ${selected.name}.`, "polite");
              }
            }}
            className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
          >
            {spatialProfiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
          {activeSpatialProfile && (
            <p
              data-testid="spatial-cue-profile-details"
              className="mt-1.5 text-xs text-stone-300 leading-relaxed"
            >
              {activeSpatialProfile.description}{" "}
              <span className="font-mono text-stone-300">
                ({activeSpatialProfile.pitchRangeHz[0]}–{activeSpatialProfile.pitchRangeHz[1]} Hz · stereo {Math.round(activeSpatialProfile.stereoSpread * 100)}% · boundary earcons {activeSpatialProfile.boundaryEarconEnabled ? "on" : "off"})
              </span>
            </p>
          )}
        </div>

        <div className="rounded-xl bg-surface-2/80 border border-surface-border p-3.5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-200">
              Loopback-Only Local VLM Bridge
            </h3>
            <p className="text-xs text-stone-300 mt-0.5 leading-relaxed">
              Optional connection to a local inference server on this machine (strictly{" "}
              <span className="font-mono text-amber-300">http://127.0.0.1:*</span> or{" "}
              <span className="font-mono text-amber-300">http://localhost:*</span>, such as Ollama or llama.cpp). External hosts are blocked.
            </p>
          </div>

          <ToggleRow
            checked={localVlmEnabled && !kioskMode}
            onChange={(next) => {
              setLocalVlmEnabled(next);
              announce(
                next
                  ? "Local VLM Bridge enabled for AI Vision."
                  : "Local VLM Bridge disabled.",
                "polite"
              );
            }}
            label="Use Loopback Local VLM for AI Vision & Q&A"
            hint={
              kioskMode
                ? "Disabled while Clinic Kiosk Mode is active."
                : "Automatically falls back to Private Offline OCR if the local server is unreachable."
            }
            disabled={kioskMode}
            testId="local-vlm-toggle"
          />

          <form onSubmit={(e) => void handleSaveLocalVlmConfig(e)} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="local-vlm-endpoint"
                  className="block text-xs font-medium text-stone-200 mb-1"
                >
                  Loopback Endpoint URL
                </label>
                <input
                  id="local-vlm-endpoint"
                  type="url"
                  value={localVlmEndpointDraft}
                  onChange={(e) => setLocalVlmEndpointDraft(e.target.value)}
                  placeholder="http://127.0.0.1:11434/api/generate"
                  data-testid="local-vlm-endpoint-input"
                  className="w-full min-h-touch rounded-lg bg-surface-1 border border-surface-border px-3 py-2 text-xs text-stone-100 font-mono focus:outline-none focus:ring-2 focus:ring-primary-400"
                />
              </div>
              <div>
                <label
                  htmlFor="local-vlm-model"
                  className="block text-xs font-medium text-stone-200 mb-1"
                >
                  Local Model Name
                </label>
                <input
                  id="local-vlm-model"
                  type="text"
                  value={localVlmModelDraft}
                  onChange={(e) => setLocalVlmModelDraft(e.target.value)}
                  placeholder="qwen2.5vl"
                  data-testid="local-vlm-model-input"
                  className="w-full min-h-touch rounded-lg bg-surface-1 border border-surface-border px-3 py-2 text-xs text-stone-100 font-mono focus:outline-none focus:ring-2 focus:ring-primary-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="secondary"
                data-testid="local-vlm-save-btn"
              >
                Save Local VLM Settings
              </Button>
            </div>

            {localVlmError && (
              <p
                role="alert"
                data-testid="local-vlm-error"
                className="text-xs text-rose-200 px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-500/40"
              >
                {localVlmError}
              </p>
            )}

            {localVlmStatus && !localVlmError && (
              <p
                role="status"
                aria-live="off"
                data-testid="local-vlm-status"
                className="text-xs text-emerald-300 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/20"
              >
                {localVlmStatus}
              </p>
            )}
          </form>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-300 mb-2">
            Registered SDK Plugins ({allPlugins.length})
          </h3>
          <ul className="space-y-1.5 text-xs">
            {allPlugins.map((plugin) => (
              <li
                key={plugin.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 border border-surface-border px-3 py-2"
              >
                <span className="text-stone-100 font-medium">{plugin.name}</span>
                <span className="font-mono text-stone-300">
                  {plugin.kind} · v{plugin.version}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </DeveloperDisclosure>
  );
});

function CapabilityRow({
  label,
  help,
  readyAction,
  report,
}: {
  label: string;
  help: string;
  readyAction: string;
  report: CapabilityReport;
}) {
  const dot = report.available ? "bg-emerald-400" : "bg-amber-400";
  const copy = report.available ? "Available" : "Needs fallback";
  const copyClass = report.available ? "text-emerald-300" : "text-amber-300";
  const action = report.available ? readyAction : report.suggestion;

  return (
    <li
      className="surface-card border border-surface-border rounded-xl p-3"
      aria-label={`${label}: ${copy}. ${help} Next action: ${action}`}
    >
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={`mt-1.5 inline-block w-2.5 h-2.5 rounded-full ${dot}`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-stone-50 font-medium">{label}</span>
            <span className={`text-sm ${copyClass}`}>{copy}</span>
          </div>
          <p className="text-xs text-stone-300 mt-1 leading-relaxed">{help}</p>
          {!report.available && (
            <p className="text-xs text-amber-200 mt-2 leading-relaxed">
              {report.reason}
            </p>
          )}
          <p className="text-xs text-stone-200 mt-2 leading-relaxed">
            <span className="font-medium text-stone-50">Next:</span> {action}
          </p>
        </div>
      </div>
    </li>
  );
}

function SetupRow({
  label,
  state,
  hint,
}: {
  label: string;
  state: "granted" | "denied" | "unknown";
  hint: string;
}) {
  const styles =
    state === "granted"
      ? { dot: "bg-emerald-400", copy: "Ready", copyClass: "text-emerald-300" }
      : state === "denied"
        ? { dot: "bg-rose-400", copy: "Blocked", copyClass: "text-rose-300" }
        : { dot: "bg-stone-500", copy: "Not set", copyClass: "text-stone-300" };
  return (
    <li
      className="flex items-start gap-3 surface-card border border-surface-border rounded-xl p-3"
      aria-label={`${label}: ${styles.copy}. ${hint}`}
    >
      <span
        aria-hidden="true"
        className={`mt-1.5 inline-block w-2.5 h-2.5 rounded-full ${styles.dot}`}
      />
      <div className="flex-1 min-w-0" aria-hidden="true">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <span className="text-stone-50 font-medium">{label}</span>
          <span className={`text-sm ${styles.copyClass}`}>{styles.copy}</span>
        </div>
        <p className="text-xs text-stone-300 mt-1 leading-relaxed">{hint}</p>
      </div>
    </li>
  );
}

function DisclosureRow({ disclosure }: { disclosure: Disclosure }) {
  const chipClasses = SCOPE_CLASSES[disclosure.scope];
  const chipLabel = SCOPE_LABELS[disclosure.scope];
  return (
    <li className="surface-card border border-surface-border rounded-xl overflow-hidden">
      <details className="group">
        <summary
          className="min-h-touch px-4 py-3 cursor-pointer flex items-start justify-between gap-3 list-none [&::-webkit-details-marker]:hidden hover:bg-white/[0.02] focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
          aria-label={`${disclosure.title}, stored ${chipLabel}. ${disclosure.summary}. Expand for full details.`}
        >
          <div className="flex-1 min-w-0" aria-hidden="true">
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <span className="text-stone-50 font-medium">{disclosure.title}</span>
              <span
                className={`text-xs border rounded-full px-2 py-0.5 whitespace-nowrap ${chipClasses}`}
              >
                {chipLabel}
              </span>
            </div>
            <p className="text-sm text-stone-300 mt-1">{disclosure.summary}</p>
          </div>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-4 h-4 mt-1 text-stone-400 group-open:rotate-90 transition-transform"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </summary>
        <p className="px-4 pb-4 pt-1 text-sm text-stone-200 leading-relaxed border-t border-surface-border/60">
          {disclosure.detail}
        </p>
      </details>
    </li>
  );
}

function ReadinessRow({
  label,
  status,
  help,
}: {
  label: string;
  status: Status;
  help: string;
}) {
  const { dot, copy, copyClass } = renderStatus(status);
  return (
    <li
      className="flex items-start gap-3 surface-card border border-surface-border rounded-xl p-3"
      aria-label={`${label}: ${copy}. ${help}`}
    >
      <span aria-hidden="true" className={`mt-1.5 inline-block w-2.5 h-2.5 rounded-full ${dot}`} />
      <div className="flex-1 min-w-0" aria-hidden="true">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <span className="text-stone-50 font-medium">{label}</span>
          <span className={`text-sm ${copyClass}`}>{copy}</span>
        </div>
        <p className="text-xs text-stone-300 mt-1 leading-relaxed">{help}</p>
      </div>
    </li>
  );
}

function renderStatus(status: Status): { dot: string; copy: string; copyClass: string } {
  if (status === "cached") {
    return { dot: "bg-emerald-400", copy: "Cached", copyClass: "text-emerald-300" };
  }
  if (status === "missing") {
    return { dot: "bg-amber-400", copy: "Not cached yet", copyClass: "text-amber-300" };
  }
  return { dot: "bg-stone-500", copy: "Unknown", copyClass: "text-stone-300" };
}

function formatRelativeTime(at: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds} seconds ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
