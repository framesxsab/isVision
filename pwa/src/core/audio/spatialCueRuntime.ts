/**
 * Lightweight runtime bridge for SpatialCueProfile parameters and audio/haptic
 * preference flags. Uses a zero-dependency pub/sub registry so `settingsStore`
 * never pulls `Earcons`, `HapticEngine`, `SpatialAudio`, or `platform` into the
 * main entry bundle.
 */

export interface SpatialCueRuntimeConfig {
  readonly id: string;
  readonly name: string;
  readonly pitchRangeHz: readonly [number, number];
  readonly stereoSpread: number;
  readonly boundaryEarconEnabled: boolean;
  readonly hapticBoundaryPattern: readonly number[];
  readonly hapticMovePattern: readonly number[];
  readonly maxAnnouncementRateMs: number;
  readonly earconGainScale?: number;
  readonly earconPitchScale?: number;
  readonly hapticDurationScale?: number;
}

export interface SpatialCueRuntimeSnapshot {
  profile: SpatialCueRuntimeConfig;
  earconsEnabled: boolean;
  hapticEnabled: boolean;
  hapticIntensity: number;
  spatialAudioEnabled: boolean;
}

export const DEFAULT_SPATIAL_CUE_PROFILE_ID = "builtin.spatial-default";

export const BUILTIN_SPATIAL_RUNTIME_CONFIGS: Record<string, SpatialCueRuntimeConfig> = {
  "builtin.spatial-default": {
    id: "builtin.spatial-default",
    name: "Balanced Standard",
    pitchRangeHz: [200, 800],
    stereoSpread: 1.0,
    boundaryEarconEnabled: true,
    hapticBoundaryPattern: [12, 18, 12],
    hapticMovePattern: [8],
    maxAnnouncementRateMs: 180,
    earconGainScale: 1.0,
    earconPitchScale: 1.0,
    hapticDurationScale: 1.0,
  },
  "builtin.spatial-clinical-calm": {
    id: "builtin.spatial-clinical-calm",
    name: "Clinical Calm (Low-Sensory)",
    pitchRangeHz: [220, 520],
    stereoSpread: 0.65,
    boundaryEarconEnabled: true,
    hapticBoundaryPattern: [8],
    hapticMovePattern: [],
    maxAnnouncementRateMs: 320,
    earconGainScale: 0.55,
    earconPitchScale: 0.85,
    hapticDurationScale: 0.75,
  },
  "builtin.spatial-quiet-haptic": {
    id: "builtin.spatial-quiet-haptic",
    name: "Quiet Clinic (Haptic-First)",
    pitchRangeHz: [220, 480],
    stereoSpread: 0.5,
    boundaryEarconEnabled: false,
    hapticBoundaryPattern: [24, 30, 24],
    hapticMovePattern: [16],
    maxAnnouncementRateMs: 260,
    earconGainScale: 0.35,
    earconPitchScale: 0.85,
    hapticDurationScale: 1.35,
  },
  "builtin.spatial-high-definition": {
    id: "builtin.spatial-high-definition",
    name: "High-Definition Dense Layout",
    pitchRangeHz: [180, 960],
    stereoSpread: 1.0,
    boundaryEarconEnabled: true,
    hapticBoundaryPattern: [15, 20, 15],
    hapticMovePattern: [10],
    maxAnnouncementRateMs: 120,
    earconGainScale: 1.25,
    earconPitchScale: 1.15,
    hapticDurationScale: 1.15,
  },
};

const snapshot: SpatialCueRuntimeSnapshot = {
  profile: BUILTIN_SPATIAL_RUNTIME_CONFIGS[DEFAULT_SPATIAL_CUE_PROFILE_ID]!,
  earconsEnabled: true,
  hapticEnabled: true,
  hapticIntensity: 1.0,
  spatialAudioEnabled: true,
};

type RuntimeListener = (state: SpatialCueRuntimeSnapshot) => void;
const listeners = new Set<RuntimeListener>();

function notifyAll(): void {
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore isolated consumer errors
    }
  }
}

export function subscribeSpatialCueRuntime(listener: RuntimeListener): () => void {
  listeners.add(listener);
  listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
}

export function setSpatialRuntimePreferences(patch: {
  earconsEnabled?: boolean;
  hapticEnabled?: boolean;
  hapticIntensity?: number;
  spatialAudioEnabled?: boolean;
}): void {
  if (typeof patch.earconsEnabled === "boolean") {
    snapshot.earconsEnabled = patch.earconsEnabled;
  }
  if (typeof patch.hapticEnabled === "boolean") {
    snapshot.hapticEnabled = patch.hapticEnabled;
  }
  if (typeof patch.hapticIntensity === "number") {
    snapshot.hapticIntensity = Math.max(0.5, Math.min(1.5, patch.hapticIntensity));
  }
  if (typeof patch.spatialAudioEnabled === "boolean") {
    snapshot.spatialAudioEnabled = patch.spatialAudioEnabled;
  }
  notifyAll();
}

export function applySpatialCueRuntimeProfile(
  config: SpatialCueRuntimeConfig
): SpatialCueRuntimeConfig {
  snapshot.profile = config;
  notifyAll();
  return config;
}

export function applySpatialCueProfileById(id: string): SpatialCueRuntimeConfig {
  const found =
    BUILTIN_SPATIAL_RUNTIME_CONFIGS[id] ??
    BUILTIN_SPATIAL_RUNTIME_CONFIGS[DEFAULT_SPATIAL_CUE_PROFILE_ID]!;
  return applySpatialCueRuntimeProfile(found);
}

export function getActiveSpatialCueRuntimeProfile(): SpatialCueRuntimeConfig {
  return snapshot.profile;
}
