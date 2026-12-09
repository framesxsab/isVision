/**
 * Zero-Telemetry Redacted Diagnostic Snapshot Helper (`v1.1.2`).
 *
 * Strictly constructs an allowlisted runtime/device diagnostic payload for
 * beta testers to copy locally. Zero network calls, zero telemetry, and zero
 * document contents, filenames, URLs, personal vault items, notes, or paths.
 */

import { speechEngine } from "../audio/SpeechEngine";
import { resolvePublicAssetUrl } from "../platform/assetUrl";
import { getRuntimeCapabilities } from "../platform/runtimeCapabilities";
import { useSettingsStore } from "../store/settingsStore";
import {
  detectCamera,
  detectSpeechSynthesis,
  detectWebHid,
  detectWebSerial,
} from "../utils/capabilities";
import { checkReadiness, isOfflineBrailleReady } from "../utils/offlineReadiness";

export const APP_VERSION = "1.1.2" as const;

export interface RedactedDiagnosticSnapshot {
  schemaVersion: 1;
  generatedAt: string;
  appVersion: string;
  platformRuntime: "web-pwa" | "tauri-desktop";
  userAgent: string;
  viewport: {
    width: number;
    height: number;
    devicePixelRatio: number;
  };
  mediaPreferences: {
    prefersReducedMotion: boolean;
    prefersContrastMore: boolean;
  };
  accessibilitySettings: {
    screenReaderMode: boolean;
    highContrast: boolean;
    fontSize: number;
    speechRate: number;
    kioskMode: boolean;
  };
  speechSynthesis: {
    supported: boolean;
    voiceCount: number;
  };
  offlineReadiness: {
    serviceWorkerReady: boolean;
    cacheStorageReady: boolean;
    tablesReady: boolean;
    ocrReady: boolean;
    pdfReady: boolean;
  };
  hardwareCapabilities: {
    cameraSupported: boolean;
    webGpuSupported: boolean;
    webHidSupported: boolean;
    webSerialSupported: boolean;
  };
  redactionNotice: string;
}

export interface RedactedSnapshotInput {
  generatedAt?: string;
  appVersion?: string;
  platformRuntime: "web-pwa" | "tauri-desktop";
  userAgent: string;
  viewport: {
    width: number;
    height: number;
    devicePixelRatio: number;
  };
  mediaPreferences: {
    prefersReducedMotion: boolean;
    prefersContrastMore: boolean;
  };
  accessibilitySettings: {
    screenReaderMode: boolean;
    highContrast: boolean;
    fontSize: number;
    speechRate: number;
    kioskMode: boolean;
  };
  speechSynthesis: {
    supported: boolean;
    voiceCount: number;
  };
  offlineReadiness: {
    serviceWorkerReady: boolean;
    cacheStorageReady: boolean;
    tablesReady: boolean;
    ocrReady: boolean;
    pdfReady: boolean;
  };
  hardwareCapabilities: {
    cameraSupported: boolean;
    webGpuSupported: boolean;
    webHidSupported: boolean;
    webSerialSupported: boolean;
  };
}

const REDACTION_NOTICE =
  "Zero-telemetry local snapshot. Excludes document text, filenames, URLs, personal vault items, notes, and file paths.";

function sanitizeNumber(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

/**
 * Pure allowlist builder: explicitly copies only safe scalar/boolean/numeric
 * runtime and accessibility fields so caller extras can never leak.
 */
export function buildRedactedDiagnosticSnapshot(
  input: RedactedSnapshotInput
): RedactedDiagnosticSnapshot {
  return {
    schemaVersion: 1,
    generatedAt:
      typeof input.generatedAt === "string" && input.generatedAt.trim()
        ? input.generatedAt
        : new Date().toISOString(),
    appVersion:
      typeof input.appVersion === "string" && input.appVersion.trim()
        ? input.appVersion
        : APP_VERSION,
    platformRuntime:
      input.platformRuntime === "tauri-desktop" ? "tauri-desktop" : "web-pwa",
    userAgent: typeof input.userAgent === "string" ? input.userAgent : "unknown",
    viewport: {
      width: sanitizeNumber(input.viewport?.width, 0),
      height: sanitizeNumber(input.viewport?.height, 0),
      devicePixelRatio: sanitizeNumber(input.viewport?.devicePixelRatio, 1),
    },
    mediaPreferences: {
      prefersReducedMotion: Boolean(input.mediaPreferences?.prefersReducedMotion),
      prefersContrastMore: Boolean(input.mediaPreferences?.prefersContrastMore),
    },
    accessibilitySettings: {
      screenReaderMode: Boolean(input.accessibilitySettings?.screenReaderMode),
      highContrast: Boolean(input.accessibilitySettings?.highContrast),
      fontSize: sanitizeNumber(input.accessibilitySettings?.fontSize, 20),
      speechRate: sanitizeNumber(input.accessibilitySettings?.speechRate, 1),
      kioskMode: Boolean(input.accessibilitySettings?.kioskMode),
    },
    speechSynthesis: {
      supported: Boolean(input.speechSynthesis?.supported),
      voiceCount: Math.max(0, Math.round(sanitizeNumber(input.speechSynthesis?.voiceCount, 0))),
    },
    offlineReadiness: {
      serviceWorkerReady: Boolean(input.offlineReadiness?.serviceWorkerReady),
      cacheStorageReady: Boolean(input.offlineReadiness?.cacheStorageReady),
      tablesReady: Boolean(input.offlineReadiness?.tablesReady),
      ocrReady: Boolean(input.offlineReadiness?.ocrReady),
      pdfReady: Boolean(input.offlineReadiness?.pdfReady),
    },
    hardwareCapabilities: {
      cameraSupported: Boolean(input.hardwareCapabilities?.cameraSupported),
      webGpuSupported: Boolean(input.hardwareCapabilities?.webGpuSupported),
      webHidSupported: Boolean(input.hardwareCapabilities?.webHidSupported),
      webSerialSupported: Boolean(input.hardwareCapabilities?.webSerialSupported),
    },
    redactionNotice: REDACTION_NOTICE,
  };
}

export function formatRedactedDiagnosticSnapshot(
  snapshot: RedactedDiagnosticSnapshot
): string {
  return JSON.stringify(snapshot, null, 2);
}

async function probeCachedAsset(relativePath: string): Promise<boolean> {
  const cachesApi = (globalThis as { caches?: CacheStorage }).caches;
  if (!cachesApi) return false;
  try {
    const url = resolvePublicAssetUrl(relativePath);
    const hit = await cachesApi.match(url, { ignoreSearch: true });
    return Boolean(hit);
  } catch {
    return false;
  }
}

function queryMediaMatch(query: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return Boolean(window.matchMedia(query).matches);
  } catch {
    return false;
  }
}

/**
 * Collects live redacted diagnostics locally with zero network calls.
 */
export async function collectRedactedDiagnosticSnapshot(): Promise<RedactedDiagnosticSnapshot> {
  const runtimeCaps = getRuntimeCapabilities();
  const settings = useSettingsStore.getState();

  speechEngine.init();
  const speechSupport = detectSpeechSynthesis();
  const voiceCount = speechSupport.available ? speechEngine.getVoices().length : 0;

  const [readiness, ocrCached, pdfCached] = await Promise.all([
    checkReadiness().catch(() => null),
    probeCachedAsset("ocr/worker.min.js"),
    probeCachedAsset("pdf/pdf.worker.min.mjs"),
  ]);

  const tablesReady = readiness
    ? isOfflineBrailleReady(readiness) || readiness.appShell === "cached"
    : false;
  const ocrReady = ocrCached || readiness?.appShell === "cached";
  const pdfReady = pdfCached || readiness?.appShell === "cached";

  const hasWebGpu =
    typeof navigator !== "undefined" &&
    Boolean((navigator as Navigator & { gpu?: unknown }).gpu);

  return buildRedactedDiagnosticSnapshot({
    appVersion: APP_VERSION,
    platformRuntime: runtimeCaps.desktop ? "tauri-desktop" : "web-pwa",
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
    viewport: {
      width: typeof window !== "undefined" ? window.innerWidth : 0,
      height: typeof window !== "undefined" ? window.innerHeight : 0,
      devicePixelRatio:
        typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    },
    mediaPreferences: {
      prefersReducedMotion: queryMediaMatch("(prefers-reduced-motion: reduce)"),
      prefersContrastMore: queryMediaMatch("(prefers-contrast: more)"),
    },
    accessibilitySettings: {
      screenReaderMode: settings.screenReaderMode,
      highContrast: settings.highContrast,
      fontSize: settings.fontSize,
      speechRate: settings.speechRate,
      kioskMode: settings.kioskMode,
    },
    speechSynthesis: {
      supported: speechSupport.available,
      voiceCount,
    },
    offlineReadiness: {
      serviceWorkerReady: readiness?.serviceWorkerState === "active",
      cacheStorageReady: Boolean(readiness?.cacheApiAvailable),
      tablesReady,
      ocrReady,
      pdfReady,
    },
    hardwareCapabilities: {
      cameraSupported: detectCamera().available,
      webGpuSupported: hasWebGpu,
      webHidSupported: detectWebHid().available,
      webSerialSupported: detectWebSerial().available,
    },
  });
}
