/**
 * HapticEngine — Provides distinct vibration patterns for different
 * UI element types. Each role has a unique tactile signature so
 * blind users can feel the difference between buttons, links, headings, etc.
 *
 * Only works on Android (navigator.vibrate). iOS has no web vibration support.
 * Gracefully degrades to no-op on unsupported platforms.
 */

import { platform } from "../utils/platform";
import { subscribeSpatialCueRuntime } from "../audio/spatialCueRuntime";

// Vibration patterns in milliseconds [vibrate, pause, vibrate, ...]
const HAPTIC_PATTERNS: Record<string, number[]> = {
  button: [50],                    // Short firm tap
  link: [25, 40, 25],             // Double light tap
  heading: [80],                   // Long firm tap
  image: [15, 30, 15, 30, 15],   // Triple gentle pulse
  textbox: [40, 20, 40],          // Two medium taps
  searchbox: [40, 20, 40],
  checkbox: [30, 50, 60],         // Short then long
  radio: [30, 50, 60],
  slider: [20, 15, 20, 15, 20],  // Rapid vibration
  combobox: [40, 20, 40],
  list: [15, 30, 15],
  listitem: [15],                  // Very light tap
  navigation: [60, 30, 30],       // Landmark pattern
  main: [60, 30, 30],
  form: [60, 30, 30],
  text: [10],                     // Barely perceptible
  dialog: [80, 40, 80],           // Alert pattern
};

const DEFAULT_PATTERN = [20];

export interface HapticSpatialCueInput {
  id: string;
  hapticBoundaryPattern: readonly number[];
  hapticMovePattern: readonly number[];
  hapticDurationScale?: number;
}

class HapticEngineImpl {
  private enabled = true;
  private intensity = 1.0;
  private profileScale = 1.0;
  private boundaryPattern: number[] = [12, 18, 12];
  private movePattern: number[] = [8];
  private activeProfileId = "builtin.spatial-default";

  get isSupported(): boolean {
    return platform.supportsVibration;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  /** Scale all pattern durations (vibrations and pauses) by this multiplier. */
  setIntensity(intensity: number) {
    this.intensity = Math.max(0.5, Math.min(1.5, intensity));
  }

  applySpatialCueProfile(profile: HapticSpatialCueInput) {
    this.activeProfileId = profile.id;
    const rawScale = profile.hapticDurationScale ?? 1.0;
    this.profileScale = Math.max(
      0.25,
      Math.min(2.0, Number.isFinite(rawScale) ? rawScale : 1.0)
    );
    this.boundaryPattern = [...profile.hapticBoundaryPattern];
    this.movePattern = [...profile.hapticMovePattern];
  }

  getActiveProfileSettings() {
    return {
      profileId: this.activeProfileId,
      profileScale: this.profileScale,
      boundaryPattern: [...this.boundaryPattern],
      movePattern: [...this.movePattern],
    };
  }

  /** Vibrate with the pattern associated with the given ARIA role. */
  vibrateForRole(role: string) {
    if (!this.enabled || !this.isSupported) return;
    const pattern = HAPTIC_PATTERNS[role] ?? DEFAULT_PATTERN;
    navigator.vibrate(this.scalePattern(pattern));
  }

  /** Play the active SpatialCueProfile boundary pulse if enabled and non-empty. */
  vibrateBoundary() {
    if (!this.enabled || !this.isSupported || this.boundaryPattern.length === 0) return;
    navigator.vibrate(this.scalePattern(this.boundaryPattern));
  }

  /** Play the active SpatialCueProfile move pulse if enabled and non-empty. */
  vibrateMove() {
    if (!this.enabled || !this.isSupported || this.movePattern.length === 0) return;
    navigator.vibrate(this.scalePattern(this.movePattern));
  }

  /** Play a custom vibration pattern. */
  vibrate(pattern: number[]) {
    if (!this.enabled || !this.isSupported || pattern.length === 0) return;
    navigator.vibrate(this.scalePattern(pattern));
  }

  private scalePattern(pattern: number[]): number[] {
    const combinedScale = this.intensity * this.profileScale;
    if (combinedScale === 1.0) return pattern;
    return pattern.map((ms) => Math.max(1, Math.round(ms * combinedScale)));
  }

  /** Stop any ongoing vibration. */
  stop() {
    if (!this.isSupported) return;
    navigator.vibrate(0);
  }
}

export const hapticEngine = new HapticEngineImpl();

subscribeSpatialCueRuntime((state) => {
  hapticEngine.setEnabled(state.hapticEnabled);
  hapticEngine.setIntensity(state.hapticIntensity);
  hapticEngine.applySpatialCueProfile(state.profile);
});
