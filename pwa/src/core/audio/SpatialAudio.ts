/**
 * SpatialAudio — Maps screen positions to 3D audio space.
 *
 * Uses the Web Audio API with HRTF panning so blind users can
 * perceive WHERE on screen an element is located:
 * - Left elements sound left, right elements sound right (stereo pan)
 * - Top elements have higher pitch, bottom elements lower pitch
 *
 * This gives spatial awareness of screen layout through headphones.
 */

import { subscribeSpatialCueRuntime } from "./spatialCueRuntime";

export interface SpatialAudioCueInput {
  id: string;
  pitchRangeHz: readonly [number, number];
  stereoSpread: number;
  earconGainScale?: number;
}

class SpatialAudioImpl {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private pitchRangeHz: [number, number] = [200, 800];
  private stereoSpread = 1.0;
  private gainScale = 1.0;
  private activeProfileId = "builtin.spatial-default";

  // Pan/pitch glide between successive cues (Phase 3). Audio-only feedback:
  // prefers-reduced-motion governs visual motion and is intentionally not
  // consulted here.
  private smoothingEnabled = true;
  private static TRANSITION_S = 0.09;
  private lastPan: number | null = null;
  private lastFreq: number | null = null;

  /** Toggle pan/pitch transition smoothing (default: on). */
  setSmoothingEnabled(enabled: boolean) {
    this.smoothingEnabled = enabled;
    if (!enabled) {
      this.lastPan = null;
      this.lastFreq = null;
    }
  }

  init() {
    if (this.ctx) return;
    if (typeof window !== "undefined" && "AudioContext" in window) {
      this.ctx = new AudioContext();
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  applySpatialCueProfile(profile: SpatialAudioCueInput) {
    this.activeProfileId = profile.id;
    const minHz = Math.max(80, Math.min(2000, profile.pitchRangeHz[0]));
    const maxHz = Math.max(minHz + 20, Math.min(4000, profile.pitchRangeHz[1]));
    this.pitchRangeHz = [minHz, maxHz];
    this.stereoSpread = Math.max(
      0,
      Math.min(1, Number.isFinite(profile.stereoSpread) ? profile.stereoSpread : 1.0)
    );
    const rawGain = profile.earconGainScale ?? 1.0;
    this.gainScale = Math.max(0, Math.min(2, Number.isFinite(rawGain) ? rawGain : 1.0));
  }

  getActiveProfileSettings() {
    return {
      profileId: this.activeProfileId,
      pitchRangeHz: [...this.pitchRangeHz] as [number, number],
      stereoSpread: this.stereoSpread,
      gainScale: this.gainScale,
    };
  }

  computeSpatialParameters(
    x: number,
    y: number,
    screenWidth: number,
    screenHeight: number
  ): { pan: number; baseFreq: number; gainPeak: number } {
    const safeW = Math.max(1, screenWidth);
    const safeH = Math.max(1, screenHeight);
    const rawPan = Math.max(-1, Math.min(1, (x / safeW) * 2 - 1));
    const pan = rawPan * this.stereoSpread;
    const normalizedY = Math.max(0, Math.min(1, 1 - y / safeH));
    const [minHz, maxHz] = this.pitchRangeHz;
    const baseFreq = minHz + normalizedY * (maxHz - minHz);
    const gainPeak =
      this.gainScale <= 0 ? 0 : Math.max(0.002, Math.min(0.4, 0.15 * this.gainScale));
    return { pan, baseFreq, gainPeak };
  }

  /**
   * Play a spatial audio cue at the position of an element.
   * @param x - Element center X on screen
   * @param y - Element center Y on screen
   * @param screenWidth - Viewport width
   * @param screenHeight - Viewport height
   * @param role - Element role (affects the tone character)
   */
  playAtPosition(
    x: number,
    y: number,
    screenWidth: number,
    screenHeight: number,
    role: string
  ) {
    if (!this.enabled) return;
    if (!this.ctx) {
      this.init();
      if (!this.ctx) return;
    }

    // Resume context if suspended (required after user gesture)
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const { pan, baseFreq, gainPeak } = this.computeSpatialParameters(
      x,
      y,
      screenWidth,
      screenHeight
    );
    if (gainPeak <= 0) return;

    // Role affects the oscillator type (different timbres)
    const oscType = getRoleOscillatorType(role);
    const duration = getRoleDuration(role);

    // Create oscillator
    const osc = this.ctx.createOscillator();
    osc.type = oscType;
    if (this.smoothingEnabled && this.lastFreq !== null) {
      osc.frequency.setValueAtTime(this.lastFreq, now);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(baseFreq, 1),
        now + SpatialAudioImpl.TRANSITION_S
      );
    } else {
      osc.frequency.setValueAtTime(baseFreq, now);
    }

    // Create stereo panner
    const panner = this.ctx.createStereoPanner();
    if (this.smoothingEnabled && this.lastPan !== null) {
      panner.pan.setValueAtTime(this.lastPan, now);
      panner.pan.linearRampToValueAtTime(
        pan,
        now + SpatialAudioImpl.TRANSITION_S
      );
    } else {
      panner.pan.setValueAtTime(pan, now);
    }
    this.lastPan = pan;
    this.lastFreq = baseFreq;

    // Create gain node for envelope (avoid clicks)
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01); // Quick attack
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration); // Decay

    // Connect: oscillator -> panner -> gain -> output
    osc.connect(panner);
    panner.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + duration);
  }

  dispose() {
    this.ctx?.close();
    this.ctx = null;
    this.lastPan = null;
    this.lastFreq = null;
  }
}

function getRoleOscillatorType(role: string): OscillatorType {
  switch (role) {
    case "button":
      return "square";   // Sharp, decisive
    case "link":
      return "triangle"; // Soft, inviting
    case "heading":
      return "sawtooth"; // Rich, prominent
    case "image":
      return "sine";     // Smooth, pure
    default:
      return "sine";
  }
}

function getRoleDuration(role: string): number {
  switch (role) {
    case "heading":
      return 0.15;  // Longer for landmarks
    case "button":
      return 0.08;
    case "link":
      return 0.1;
    case "text":
      return 0.05;  // Very short for plain text
    default:
      return 0.08;
  }
}

export const spatialAudio = new SpatialAudioImpl();

subscribeSpatialCueRuntime((state) => {
  spatialAudio.setEnabled(state.spatialAudioEnabled);
  spatialAudio.applySpatialCueProfile(state.profile);
});
