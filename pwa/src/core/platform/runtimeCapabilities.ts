/**
 * Runtime Capabilities & Platform Detection.
 *
 * Complies with Phase 8 Master Instructions (Articles 37 & 38):
 * - Explicit capability-based detection instead of ad-hoc window.__TAURI__ checks.
 * - Keeps web PWA clean and free of desktop-only conditional clutter.
 * - Distinguishes Web (PWA) vs Desktop (Tauri Shell).
 */

export interface RuntimeCapabilities {
  /** The current execution environment. */
  runtime: "web" | "desktop";
  /** True when running inside a native desktop shell (Tauri/Electron). */
  desktop: boolean;
  /** True when native IPC bridge is directly accessible without WebSocket loopback. */
  nativeBridge: boolean;
  /** True when the application relies on loopback WebSocket for companion relay. */
  browserLoopback: boolean;
  /** True if browser WebHID API is available. */
  webHid: boolean;
  /** True if browser Web Serial API is available. */
  webSerial: boolean;
}

/**
 * Detects current runtime capabilities in a single source of truth.
 */
export function detectRuntimeCapabilities(): RuntimeCapabilities {
  const isDesktop =
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);

  const hasWebHid =
    typeof navigator !== "undefined" &&
    "hid" in navigator &&
    typeof (navigator as unknown as { hid?: unknown }).hid === "object";

  const hasWebSerial =
    typeof navigator !== "undefined" &&
    "serial" in navigator &&
    typeof (navigator as unknown as { serial?: unknown }).serial === "object";

  return {
    runtime: isDesktop ? "desktop" : "web",
    desktop: isDesktop,
    nativeBridge: isDesktop,
    browserLoopback: !isDesktop,
    webHid: Boolean(hasWebHid),
    webSerial: Boolean(hasWebSerial),
  };
}

let cachedCapabilities: RuntimeCapabilities | null = null;

export function getRuntimeCapabilities(): RuntimeCapabilities {
  if (!cachedCapabilities) {
    cachedCapabilities = detectRuntimeCapabilities();
  }
  return cachedCapabilities;
}

/** Allows overriding capabilities during testing. */
export function setMockRuntimeCapabilities(caps: RuntimeCapabilities | null): void {
  cachedCapabilities = caps;
}
