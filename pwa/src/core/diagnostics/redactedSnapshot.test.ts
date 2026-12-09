import { describe, expect, it } from "vitest";
import {
  APP_VERSION,
  buildRedactedDiagnosticSnapshot,
  formatRedactedDiagnosticSnapshot,
  type RedactedSnapshotInput,
} from "./redactedSnapshot";

describe("redactedSnapshot — Zero-Telemetry Beta Diagnostics", () => {
  it("builds a complete redacted diagnostic snapshot for web-pwa and tauri-desktop", () => {
    const webSnap = buildRedactedDiagnosticSnapshot({
      generatedAt: "2026-12-09T12:00:00.000Z",
      platformRuntime: "web-pwa",
      userAgent: "Mozilla/5.0 TestBrowser",
      viewport: { width: 1280, height: 800, devicePixelRatio: 1 },
      mediaPreferences: { prefersReducedMotion: true, prefersContrastMore: false },
      accessibilitySettings: {
        screenReaderMode: true,
        highContrast: false,
        fontSize: 22,
        speechRate: 1.2,
        kioskMode: false,
      },
      speechSynthesis: { supported: true, voiceCount: 4 },
      offlineReadiness: {
        serviceWorkerReady: true,
        cacheStorageReady: true,
        tablesReady: true,
        ocrReady: true,
        pdfReady: true,
      },
      hardwareCapabilities: {
        cameraSupported: true,
        webGpuSupported: false,
        webHidSupported: true,
        webSerialSupported: true,
      },
    });

    expect(webSnap.appVersion).toBe(APP_VERSION);
    expect(webSnap.appVersion).toBe("1.1.2");
    expect(webSnap.platformRuntime).toBe("web-pwa");
    expect(webSnap.accessibilitySettings.screenReaderMode).toBe(true);
    expect(webSnap.speechSynthesis).toEqual({ supported: true, voiceCount: 4 });
    expect(webSnap.offlineReadiness).toEqual({
      serviceWorkerReady: true,
      cacheStorageReady: true,
      tablesReady: true,
      ocrReady: true,
      pdfReady: true,
    });
    expect(webSnap.hardwareCapabilities.webHidSupported).toBe(true);

    const desktopSnap = buildRedactedDiagnosticSnapshot({
      ...webSnap,
      platformRuntime: "tauri-desktop",
    });
    expect(desktopSnap.platformRuntime).toBe("tauri-desktop");
  });

  it("strictly excludes document contents, filenames, URLs, personal vault items, notes, and paths", () => {
    const pollutedInput = {
      generatedAt: "2026-12-09T12:00:00.000Z",
      platformRuntime: "web-pwa" as const,
      userAgent: "TestAgent/1.0",
      viewport: { width: 640, height: 480, devicePixelRatio: 2 },
      mediaPreferences: { prefersReducedMotion: false, prefersContrastMore: true },
      accessibilitySettings: {
        screenReaderMode: false,
        highContrast: true,
        fontSize: 24,
        speechRate: 1.0,
        kioskMode: true,
      },
      speechSynthesis: { supported: true, voiceCount: 2 },
      offlineReadiness: {
        serviceWorkerReady: false,
        cacheStorageReady: true,
        tablesReady: false,
        ocrReady: false,
        pdfReady: false,
      },
      hardwareCapabilities: {
        cameraSupported: false,
        webGpuSupported: false,
        webHidSupported: false,
        webSerialSupported: false,
      },
      // Sensitive extra fields that must NEVER pass through
      documentText: "SECRET_MEDICATION_RX_TEXT",
      fileName: "my-private-prescription.md",
      url: "https://private.example.org/records",
      vaultItems: [{ label: "SECRET_VAULT_ITEM", spokenNote: "SECRET_NOTE" }],
      notes: "SECRET_USER_NOTE",
      localPath: "C:\\Users\\alice\\Documents\\secret.pdf",
      lastSession: { payload: { title: "SECRET_TITLE" } },
    } as RedactedSnapshotInput & Record<string, unknown>;

    const snap = buildRedactedDiagnosticSnapshot(pollutedInput);
    const serialized = formatRedactedDiagnosticSnapshot(snap);

    for (const secret of [
      "SECRET_MEDICATION_RX_TEXT",
      "my-private-prescription.md",
      "https://private.example.org/records",
      "SECRET_VAULT_ITEM",
      "SECRET_NOTE",
      "SECRET_USER_NOTE",
      "C:\\Users\\alice",
      "SECRET_TITLE",
      "vaultItems",
      "documentText",
      "fileName",
      "localPath",
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });
});
