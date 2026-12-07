// Build-time constants injected via Vite `define` in vite.config.ts.
// Each constant is replaced at build time with a JSON literal; at runtime
// they are plain strings. During tests (Vitest) the globals may not be
// defined, so we fall back to safe defaults.

declare const __BUILD_VERSION__: string;
declare const __BUILD_TIMESTAMP__: string;
declare const __BUILD_COMMIT__: string;

export interface BuildInfo {
  version: string;
  timestamp: string;
  commit: string;
}

export function getBuildInfo(): BuildInfo {
  return {
    version: typeof __BUILD_VERSION__ !== "undefined" ? __BUILD_VERSION__ : "0.0.0-dev",
    timestamp: typeof __BUILD_TIMESTAMP__ !== "undefined" ? __BUILD_TIMESTAMP__ : "",
    commit: typeof __BUILD_COMMIT__ !== "undefined" ? __BUILD_COMMIT__ : "",
  };
}
