import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  applySpatialCueProfileById,
  applySpatialCueRuntimeProfile,
  DEFAULT_SPATIAL_CUE_PROFILE_ID,
  setSpatialRuntimePreferences,
} from "../audio/spatialCueRuntime";
import { speechEngine } from "../audio/SpeechEngine";

speechEngine.setExplicitSpeechOnly(true);

export type PermissionState = "unknown" | "granted" | "denied";

export const DEFAULT_LOCAL_VLM_ENDPOINT = "http://127.0.0.1:11434/api/generate";
export const DEFAULT_LOCAL_VLM_MODEL = "qwen2.5vl";

export interface SetupStatus {
  camera: PermissionState;
  microphone: PermissionState;
  voiceConfirmed: boolean;
  offlineTablesCached: boolean;
}

const DEFAULT_SETUP_STATUS: SetupStatus = {
  camera: "unknown",
  microphone: "unknown",
  voiceConfirmed: false,
  offlineTablesCached: false,
};

// LastSession is the resume-on-launch breadcrumb. It is intentionally
// opaque — only the writing module knows the payload shape — so other
// modules can opt in over time without store churn.
export interface LastSession {
  route: string;
  // Free-form per-module payload (Reader: { url, title, chunkIndex, total })
  payload: Record<string, unknown>;
  updatedAt: number;
}

interface SettingsState {
  // Speech
  speechRate: number;
  speechPitch: number;
  speechVolume: number;
  voiceURI: string | null;
  screenReaderMode: boolean;

  // Display
  highContrast: boolean;
  fontSize: number; // 18-32px

  // Features
  hapticEnabled: boolean;
  spatialAudioEnabled: boolean;
  // Vibration duration multiplier: 0.5 gentle / 1.0 standard / 1.5 strong
  hapticIntensity: number;
  // Active SDK SpatialCueProfile ID
  spatialCueProfileId: string;

  // Privacy & Local VLM Bridge
  // When false, AI Vision keeps only the most recent description in memory.
  // When true (default), the last 10 descriptions are retained within the
  // current page session — never persisted to disk regardless of this flag.
  visionRetainHistory: boolean;
  offlineOcrOnly: boolean;
  // Shared / Clinic Kiosk Mode: enforces Screen Reader Mode, Offline OCR Only,
  // and volatile-only in-memory storage (zero IndexedDB / session persistence).
  kioskMode: boolean;
  // Opt-in loopback-only Local VLM bridge (e.g., Ollama / OpenAI-compatible on 127.0.0.1 / localhost)
  localVlmEnabled: boolean;
  localVlmEndpoint: string;
  localVlmModel: string;

  // Voice navigation
  // When true (default), recognized commands are echoed back ("I heard X")
  // before execution — builds trust on misfires. Power users can turn this
  // off to skip the ~1.4s confirmation delay.
  voiceConfirmAloud: boolean;

  // App state
  onboardingComplete: boolean;
  setupStatus: SetupStatus;
  lastSession: LastSession | null;

  // Distribution / migration tracking (Phase 7)
  appVersion: string;
  lastMigratedAt: number;

  // Actions
  setSpeechRate: (rate: number) => void;
  setSpeechPitch: (pitch: number) => void;
  setSpeechVolume: (volume: number) => void;
  setVoiceURI: (uri: string | null) => void;
  setScreenReaderMode: (enabled: boolean) => void;
  toggleScreenReaderMode: () => void;
  setHighContrast: (enabled: boolean) => void;
  setFontSize: (size: number) => void;
  setHapticEnabled: (enabled: boolean) => void;
  setSpatialAudioEnabled: (enabled: boolean) => void;
  setHapticIntensity: (intensity: number) => void;
  setSpatialCueProfileId: (profileId: string) => void;
  setVisionRetainHistory: (enabled: boolean) => void;
  setOfflineOcrOnly: (enabled: boolean) => void;
  setKioskMode: (enabled: boolean) => void;
  setLocalVlmEnabled: (enabled: boolean) => void;
  setLocalVlmEndpoint: (endpoint: string) => void;
  setLocalVlmModel: (model: string) => void;
  setVoiceConfirmAloud: (enabled: boolean) => void;
  completeOnboarding: () => void;
  setSetupStatus: (patch: Partial<SetupStatus>) => void;
  resetSetupStatus: () => void;
  setLastSession: (session: LastSession | null) => void;
}

export function migrateSettingsState(
  persisted: unknown,
  version: number
): SettingsState {
  const base = (persisted ?? {}) as Partial<SettingsState>;
  const next: Partial<SettingsState> = { ...base };
  if (version < 1 || !next.setupStatus) {
    next.setupStatus = { ...DEFAULT_SETUP_STATUS };
  } else {
    next.setupStatus = { ...DEFAULT_SETUP_STATUS, ...next.setupStatus };
  }
  if (version < 2 || typeof next.visionRetainHistory !== "boolean") {
    next.visionRetainHistory = true;
  }
  if (version < 3 || next.lastSession === undefined) {
    next.lastSession = null;
  }
  if (version < 4 || typeof next.voiceConfirmAloud !== "boolean") {
    next.voiceConfirmAloud = true;
  }
  if (
    version < 5 ||
    typeof next.setupStatus?.offlineTablesCached !== "boolean"
  ) {
    next.setupStatus = {
      ...DEFAULT_SETUP_STATUS,
      ...next.setupStatus,
      offlineTablesCached: false,
    };
  }
  if (version < 6 || typeof next.hapticIntensity !== "number") {
    next.hapticIntensity = 1.0;
  }
  if (version < 7 || typeof next.appVersion !== "string") {
    next.appVersion = "0.1.0";
    next.lastMigratedAt = Date.now();
  }
  if (version < 8 || typeof next.screenReaderMode !== "boolean") {
    next.screenReaderMode = false;
  }
  if (version < 9 || typeof next.offlineOcrOnly !== "boolean") {
    next.offlineOcrOnly = false;
  }
  if (version < 10 || typeof next.kioskMode !== "boolean") {
    next.kioskMode = false;
  }
  if (
    version < 11 ||
    typeof next.spatialCueProfileId !== "string" ||
    !next.spatialCueProfileId.trim()
  ) {
    next.spatialCueProfileId = DEFAULT_SPATIAL_CUE_PROFILE_ID;
  }
  if (version < 11 || typeof next.localVlmEnabled !== "boolean") {
    next.localVlmEnabled = false;
  }
  if (
    version < 11 ||
    typeof next.localVlmEndpoint !== "string" ||
    !next.localVlmEndpoint.trim()
  ) {
    next.localVlmEndpoint = DEFAULT_LOCAL_VLM_ENDPOINT;
  }
  if (
    version < 11 ||
    typeof next.localVlmModel !== "string" ||
    !next.localVlmModel.trim()
  ) {
    next.localVlmModel = DEFAULT_LOCAL_VLM_MODEL;
  }
  return next as SettingsState;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      speechRate: 1.0,
      speechPitch: 1.0,
      speechVolume: 1.0,
      voiceURI: null,
      screenReaderMode: false,

      highContrast: false,
      fontSize: 20,

      hapticEnabled: true,
      spatialAudioEnabled: true,
      hapticIntensity: 1.0,
      spatialCueProfileId: DEFAULT_SPATIAL_CUE_PROFILE_ID,

      visionRetainHistory: true,
      offlineOcrOnly: false,
      kioskMode: false,
      localVlmEnabled: false,
      localVlmEndpoint: DEFAULT_LOCAL_VLM_ENDPOINT,
      localVlmModel: DEFAULT_LOCAL_VLM_MODEL,

      voiceConfirmAloud: true,

      onboardingComplete: false,
      setupStatus: { ...DEFAULT_SETUP_STATUS },
      lastSession: null,

      appVersion: "0.1.0",
      lastMigratedAt: 0,

      setSpeechRate: (rate) => set({ speechRate: rate }),
      setSpeechPitch: (pitch) => set({ speechPitch: pitch }),
      setSpeechVolume: (volume) => {
        setSpatialRuntimePreferences({ earconsEnabled: volume > 0 });
        set({ speechVolume: volume });
      },
      setVoiceURI: (uri) => set({ voiceURI: uri }),
      setScreenReaderMode: (enabled) => {
        speechEngine.setScreenReaderMode(enabled);
        set({ screenReaderMode: enabled });
      },
      toggleScreenReaderMode: () =>
        set((state) => {
          const next = !state.screenReaderMode;
          speechEngine.setScreenReaderMode(next);
          return { screenReaderMode: next };
        }),
      setHighContrast: (enabled) => set({ highContrast: enabled }),
      setFontSize: (size) => set({ fontSize: Math.max(18, Math.min(32, size)) }),
      setHapticEnabled: (enabled) => {
        setSpatialRuntimePreferences({ hapticEnabled: enabled });
        set({ hapticEnabled: enabled });
      },
      setSpatialAudioEnabled: (enabled) => {
        setSpatialRuntimePreferences({ spatialAudioEnabled: enabled });
        set({ spatialAudioEnabled: enabled });
      },
      setHapticIntensity: (intensity) => {
        const clamped = Math.max(0.5, Math.min(1.5, intensity));
        setSpatialRuntimePreferences({ hapticIntensity: clamped });
        set({ hapticIntensity: clamped });
      },
      setSpatialCueProfileId: (profileId) => {
        const cleanId = profileId.trim() || DEFAULT_SPATIAL_CUE_PROFILE_ID;
        applySpatialCueProfileById(cleanId);
        void import("../../sdk/pluginRegistry")
          .then(({ pluginRegistry }) => {
            const selected = pluginRegistry.setActiveSpatialCueProfile(cleanId);
            if (selected) {
              applySpatialCueRuntimeProfile(selected);
            }
          })
          .catch(() => {
            // Ignore in isolated environments
          });
        set({ spatialCueProfileId: cleanId });
      },
      setVisionRetainHistory: (enabled) => set({ visionRetainHistory: enabled }),
      setOfflineOcrOnly: (enabled) => set({ offlineOcrOnly: enabled }),
      setKioskMode: (enabled) => {
        if (enabled) {
          speechEngine.setScreenReaderMode(true);
          set({
            kioskMode: true,
            screenReaderMode: true,
            offlineOcrOnly: true,
            localVlmEnabled: false,
            visionRetainHistory: false,
            lastSession: null,
          });
        } else {
          set({ kioskMode: false });
        }
      },
      setLocalVlmEnabled: (enabled) =>
        set((state) => ({
          localVlmEnabled: state.kioskMode ? false : Boolean(enabled),
        })),
      setLocalVlmEndpoint: (endpoint) =>
        set({ localVlmEndpoint: endpoint.trim() || DEFAULT_LOCAL_VLM_ENDPOINT }),
      setLocalVlmModel: (model) =>
        set({ localVlmModel: model.trim() || DEFAULT_LOCAL_VLM_MODEL }),
      setVoiceConfirmAloud: (enabled) => set({ voiceConfirmAloud: enabled }),
      completeOnboarding: () => set({ onboardingComplete: true }),
      setSetupStatus: (patch) =>
        set((state) => ({ setupStatus: { ...state.setupStatus, ...patch } })),
      resetSetupStatus: () => set({ setupStatus: { ...DEFAULT_SETUP_STATUS } }),
      setLastSession: (session) => set({ lastSession: session }),
    }),
    {
      name: "isvisible-settings",
      version: 11,
      // v0 → v1: add setupStatus default.
      // v1 → v2: add visionRetainHistory default.
      // v2 → v3: add lastSession default (null).
      // v3 → v4: add voiceConfirmAloud default (true).
      // v4 → v5: add setupStatus.offlineTablesCached default.
      // v5 → v6: add hapticIntensity default (1.0).
      // v6 → v7: add appVersion and lastMigratedAt (Phase 7).
      // v7 → v8: add screenReaderMode default (false).
      // v8 → v9: add offlineOcrOnly default (false).
      // v9 → v10: add kioskMode default (false).
      // v10 → v11: add spatialCueProfileId + localVlm bridge defaults (Phase D.4b).
      onRehydrateStorage: () => (state) => {
        speechEngine.setExplicitSpeechOnly(true);
        if (state) {
          speechEngine.setScreenReaderMode(Boolean(state.screenReaderMode || state.kioskMode));
          setSpatialRuntimePreferences({
            hapticEnabled: Boolean(state.hapticEnabled),
            hapticIntensity:
              typeof state.hapticIntensity === "number" ? state.hapticIntensity : 1.0,
            spatialAudioEnabled: Boolean(state.spatialAudioEnabled),
            earconsEnabled:
              typeof state.speechVolume === "number" ? state.speechVolume > 0 : true,
          });
          applySpatialCueProfileById(
            state.spatialCueProfileId || DEFAULT_SPATIAL_CUE_PROFILE_ID
          );
        }
      },
      // Keep each step tolerant — any missing field just gets the default appended.
      migrate: (persisted, version) => migrateSettingsState(persisted, version),
    }
  )
);
