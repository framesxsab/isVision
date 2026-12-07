// Runtime environment validation for isVision.
//
// Runs at app startup (or on the Troubleshoot page) to check whether the
// browser / hosting context supports the minimum requirements for core
// functionality. Each check produces a structured result the UI can render
// as a triage row.

export interface EnvCheck {
  id: string;
  label: string;
  passed: boolean;
  /** Human-readable explanation when the check fails. Empty when passed. */
  reason: string;
  /** Actionable suggestion for the user. */
  suggestion: string;
}

export interface EnvironmentReport {
  checks: EnvCheck[];
  allPassed: boolean;
  checkedAt: number;
}

function checkSecureContext(): EnvCheck {
  const isSecure =
    typeof window !== "undefined"
      ? (window as Window & { isSecureContext?: boolean }).isSecureContext ?? false
      : false;

  return {
    id: "secure-context",
    label: "Secure context (HTTPS)",
    passed: isSecure,
    reason: isSecure ? "" : "The page is not served over HTTPS or localhost.",
    suggestion: isSecure
      ? ""
      : "Deploy over HTTPS or open via localhost. Camera, microphone, service workers, and clipboard APIs require a secure context.",
  };
}

function checkServiceWorkerApi(): EnvCheck {
  const has =
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    Boolean((navigator as Navigator & { serviceWorker?: unknown }).serviceWorker);

  return {
    id: "service-worker-api",
    label: "Service Worker API",
    passed: has,
    reason: has ? "" : "Service Worker API is not available.",
    suggestion: has
      ? ""
      : "Use a modern browser over HTTPS. Private browsing modes may disable service workers.",
  };
}

function checkCacheStorageApi(): EnvCheck {
  const has =
    typeof globalThis !== "undefined" &&
    Boolean((globalThis as typeof globalThis & { caches?: unknown }).caches);

  return {
    id: "cache-storage-api",
    label: "Cache Storage API",
    passed: has,
    reason: has ? "" : "Cache Storage API is not available.",
    suggestion: has
      ? ""
      : "Avoid private/incognito browsing modes. Cache Storage is needed for offline braille tables and app shell caching.",
  };
}

function checkStorageApi(): EnvCheck {
  let has = false;
  try {
    if (typeof localStorage !== "undefined") {
      const key = "__isv_probe__";
      localStorage.setItem(key, "1");
      localStorage.removeItem(key);
      has = true;
    }
  } catch {
    // Quota exceeded or blocked by policy
  }

  return {
    id: "local-storage",
    label: "Local Storage",
    passed: has,
    reason: has ? "" : "Local Storage is blocked or at quota.",
    suggestion: has
      ? ""
      : "Settings and preferences are stored in Local Storage. Clear site data or exit private browsing mode.",
  };
}

function checkSpeechSynthesisApi(): EnvCheck {
  const has =
    typeof window !== "undefined" &&
    Boolean((window as Window & { speechSynthesis?: unknown }).speechSynthesis);

  return {
    id: "speech-synthesis",
    label: "Speech Synthesis",
    passed: has,
    reason: has ? "" : "Speech synthesis is not available.",
    suggestion: has
      ? ""
      : "Install a system TTS engine. All accessibility announcements depend on speech synthesis.",
  };
}

/**
 * Run all environment checks and return a structured report.
 */
export function validateEnvironment(): EnvironmentReport {
  const checks = [
    checkSecureContext(),
    checkServiceWorkerApi(),
    checkCacheStorageApi(),
    checkStorageApi(),
    checkSpeechSynthesisApi(),
  ];

  return {
    checks,
    allPassed: checks.every((c) => c.passed),
    checkedAt: Date.now(),
  };
}
