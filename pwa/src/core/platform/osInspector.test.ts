import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  buildBrowserOsInspectorFallbackStatus,
  clearOsInspectorTrail,
  detectOsBoundaryTransition,
  formatOsElementAnnouncement,
  getOsInspectorStatus,
  OS_TRAIL_MAX_ITEMS,
  REDACTED_PASSWORD_LABEL,
  sanitizeOsElement,
  speakOsElementIfAllowed,
  startOsInspector,
  stopOsInspector,
  useOsInspectorStore,
} from "./osInspector";
import { setMockRuntimeCapabilities } from "./runtimeCapabilities";
import { endKioskSessionAndWipe } from "../privacy/kioskSession";

describe("osInspector platform wrapper & privacy guards", () => {
  beforeEach(() => {
    setMockRuntimeCapabilities(null);
    clearOsInspectorTrail();
  });

  it("returns honest unsupported browser/PWA fallback without throwing", async () => {
    const status = await getOsInspectorStatus();
    expect(status).toEqual(buildBrowserOsInspectorFallbackStatus());
    expect(status.supported).toBe(false);
    expect(status.active).toBe(false);

    const startRes = await startOsInspector();
    expect(startRes.supported).toBe(false);
    expect(startRes.active).toBe(false);

    const stopRes = await stopOsInspector();
    expect(stopRes.supported).toBe(false);
    expect(stopRes.active).toBe(false);
  });

  it("redacts native and heuristic password inputs while preserving non-password buttons", () => {
    const nativePw = sanitizeOsElement({
      name: "secret-token-99",
      controlType: "Edit",
      windowTitle: "Sign In",
      processName: "auth.exe",
      isEnabled: true,
      isPassword: true,
      boundingRect: { x: 10, y: 20, width: 200, height: 32 },
      normX: 1.4,
      normY: -0.2,
    });
    expect(nativePw.isPassword).toBe(true);
    expect(nativePw.name).toBe(REDACTED_PASSWORD_LABEL);
    expect(nativePw.normX).toBe(1);
    expect(nativePw.normY).toBe(0);

    const heuristicPw = sanitizeOsElement({
      name: "Enter master password",
      controlType: "Edit",
      windowTitle: "Vault",
      isPassword: false,
      normX: 0.5,
      normY: 0.5,
    });
    expect(heuristicPw.isPassword).toBe(true);
    expect(heuristicPw.name).toBe(REDACTED_PASSWORD_LABEL);

    const safeButton = sanitizeOsElement({
      name: "Show password",
      controlType: "Button",
      windowTitle: "Sign In",
      isPassword: false,
      normX: 0.25,
      normY: 0.75,
    });
    expect(safeButton.isPassword).toBe(false);
    expect(safeButton.name).toBe("Show password");
  });

  it("detects boundary transitions across windows and control types", () => {
    const btnA = sanitizeOsElement({
      name: "Play",
      controlType: "Button",
      windowTitle: "Media Player",
    });
    const btnB = sanitizeOsElement({
      name: "Pause",
      controlType: "Button",
      windowTitle: "Media Player",
    });
    const slider = sanitizeOsElement({
      name: "Volume",
      controlType: "Slider",
      windowTitle: "Media Player",
    });
    const otherWindow = sanitizeOsElement({
      name: "Volume",
      controlType: "Slider",
      windowTitle: "Settings",
    });

    expect(detectOsBoundaryTransition(null, btnA)).toBe(true);
    expect(detectOsBoundaryTransition(btnA, btnB)).toBe(false);
    expect(detectOsBoundaryTransition(btnB, slider)).toBe(true);
    expect(detectOsBoundaryTransition(slider, otherWindow)).toBe(true);
  });

  it("suppresses TTS speech when screenReaderMode is enabled", () => {
    const speakFn = vi.fn();
    const el = sanitizeOsElement({
      name: "Save",
      controlType: "Button",
      windowTitle: "Notepad",
      isEnabled: true,
    });
    const announcement = formatOsElementAnnouncement(el);
    expect(announcement).toContain("Button: Save");

    const spokenInSr = speakOsElementIfAllowed(announcement, {
      screenReaderMode: true,
      speakFn,
    });
    expect(spokenInSr).toBe(false);
    expect(speakFn).not.toHaveBeenCalled();

    const spokenNormal = speakOsElementIfAllowed(announcement, {
      screenReaderMode: false,
      speakFn,
    });
    expect(spokenNormal).toBe(true);
    expect(speakFn).toHaveBeenCalledWith(announcement);
  });

  it("caps volatile in-memory trail at 5 items and wipes cleanly on Kiosk Reset", async () => {
    const store = useOsInspectorStore.getState();
    for (let i = 1; i <= 7; i++) {
      store.recordElement(
        sanitizeOsElement({
          name: `Control ${i}`,
          controlType: "Button",
          windowTitle: "Explorer",
        }),
        1000 + i
      );
    }

    const trail = useOsInspectorStore.getState().trail;
    expect(trail).toHaveLength(OS_TRAIL_MAX_ITEMS);
    expect(trail[0]?.element.name).toBe("Control 7");
    expect(trail[4]?.element.name).toBe("Control 3");

    await endKioskSessionAndWipe();
    expect(useOsInspectorStore.getState().trail).toHaveLength(0);
    expect(useOsInspectorStore.getState().currentElement).toBeNull();
  });
});
