import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockRuntimeCapabilities } from "./runtimeCapabilities";
import {
  buildBrowserShortcutFallbackStatus,
  DESKTOP_SHORTCUT_EVENTS,
  getDesktopShortcutStatus,
  normalizeClipboardPayload,
  readDesktopClipboardText,
  routeClipboardToBraille,
  routeClipboardToReader,
  subscribeDesktopShortcuts,
} from "./desktopShortcuts";
import { takeTactileHandoff } from "../../modules/tactile-output/inputAdapters";

describe("desktopShortcuts", () => {
  beforeEach(() => {
    if (typeof (globalThis as Record<string, unknown>).sessionStorage === "undefined") {
      const store = new Map<string, string>();
      Object.defineProperty(globalThis, "sessionStorage", {
        value: {
          get length() {
            return store.size;
          },
          clear: () => store.clear(),
          getItem: (k: string) => store.get(k) ?? null,
          key: (i: number) => Array.from(store.keys())[i] ?? null,
          removeItem: (k: string) => {
            store.delete(k);
          },
          setItem: (k: string, v: string) => {
            store.set(k, String(v));
          },
        } satisfies Storage,
        configurable: true,
      });
    }
    sessionStorage.clear();
  });

  afterEach(() => {
    setMockRuntimeCapabilities(null);
    if (typeof window !== "undefined") {
      const win = window as unknown as Record<string, unknown>;
      delete win.__TAURI__;
      delete win.__TAURI_INTERNALS__;
    }
    vi.restoreAllMocks();
  });

  it("safe no-op in pure browser/PWA mode without throwing", async () => {
    setMockRuntimeCapabilities({
      runtime: "web",
      desktop: false,
      nativeBridge: false,
      browserLoopback: true,
      webHid: false,
      webSerial: false,
    });

    const unsub = subscribeDesktopShortcuts({
      onClipboardToReader: vi.fn(),
      onClipboardToBraille: vi.fn(),
    });
    expect(typeof unsub).toBe("function");
    expect(() => unsub()).not.toThrow();

    const clip = await readDesktopClipboardText();
    expect(clip.ok).toBe(false);
    expect(clip.text).toBe("");

    const status = await getDesktopShortcutStatus();
    expect(status).toEqual(buildBrowserShortcutFallbackStatus());
    expect(status.supported).toBe(false);
    expect(status.shortcuts).toHaveLength(2);
    expect(status.shortcuts.every((s) => s.registered === false)).toBe(true);
  });

  it("routes clipboard text into AccessibleDocument and Reader preload with polite announcement", async () => {
    const navigate = vi.fn();
    const announce = vi.fn();

    const res = await routeClipboardToReader(
      { text: "# Heading\n\nBody paragraph from OS clipboard." },
      { navigate, announce }
    );

    expect(res).toEqual({ ok: true, characterCount: 44 });
    expect(navigate).toHaveBeenCalledTimes(1);
    const [route, opts] = navigate.mock.calls[0]!;
    expect(route).toBe("/reader");
    const preload = (opts as { state: { preload: { source: string; document: { blocks: Array<{ type: string; text: string }> } } } }).state.preload;
    expect(preload.source).toBe("Desktop Clipboard");
    expect(preload.document.blocks[0]?.text).toContain("Heading");
    expect(announce).toHaveBeenCalledWith(
      "Loaded clipboard text into Reader (44 characters).",
      "polite"
    );
  });

  it("handles empty or non-text clipboard cleanly via polite announcement without navigating", async () => {
    const navigate = vi.fn();
    const announce = vi.fn();

    const emptyRes = await routeClipboardToReader({ text: "   \n  " }, { navigate, announce });
    expect(emptyRes).toEqual({ ok: false, reason: "empty" });
    expect(navigate).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith(
      "Clipboard is empty or does not contain plain text.",
      "polite"
    );

    const errRes = await routeClipboardToBraille(
      { text: "", error: "Clipboard busy" },
      { navigate, announce }
    );
    expect(errRes).toEqual({ ok: false, reason: "error" });
    expect(announce).toHaveBeenCalledWith(
      "Could not read clipboard for Braille output: Clipboard busy",
      "assertive"
    );
  });

  it("routes clipboard code into Tactile Lab with g1 mode recommendation and handoff payload", async () => {
    const navigate = vi.fn();
    const announce = vi.fn();
    const sendToConnectedBraille = vi.fn();

    const res = await routeClipboardToBraille(
      { text: "const value = [1, 2, 3];" },
      { navigate, announce, sendToConnectedBraille }
    );

    expect(res).toEqual({ ok: true, characterCount: 24 });
    expect(navigate).toHaveBeenCalledWith("/tactile-output");
    expect(sendToConnectedBraille).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(
      "Sent clipboard text to Tactile Output (24 characters).",
      "polite"
    );

    const handoff = takeTactileHandoff();
    expect(handoff).not.toBeNull();
    expect(handoff?.source).toBe("Desktop Clipboard");
    expect(handoff?.recommendedMode).toBe("g1");
  });

  it("subscribes to Tauri global shortcut events in desktop mode and cleans up listeners", async () => {
    const listeners = new Map<string, (e: { payload: unknown }) => void>();
    const unlistenMocks: Array<ReturnType<typeof vi.fn>> = [];

    if (typeof window === "undefined") {
      Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    }
    const win = window as unknown as Record<string, unknown>;
    win.__TAURI__ = {
      event: {
        listen: vi.fn(async (name: string, cb: (e: { payload: unknown }) => void) => {
          listeners.set(name, cb);
          const un = vi.fn(() => {
            listeners.delete(name);
          });
          unlistenMocks.push(un);
          return un;
        }),
      },
    };
    win.__TAURI_INTERNALS__ = {
      invoke: vi.fn(async (cmd: string) => {
        if (cmd === "read_clipboard_text") return "hello tauri clipboard";
        return {
          supported: true,
          shortcuts: [],
        };
      }),
    };

    setMockRuntimeCapabilities({
      runtime: "desktop",
      desktop: true,
      nativeBridge: true,
      browserLoopback: false,
      webHid: false,
      webSerial: false,
    });

    const clip = await readDesktopClipboardText();
    expect(clip).toEqual({ ok: true, text: "hello tauri clipboard" });

    const onClipboardToReader = vi.fn();
    const onClipboardToBraille = vi.fn();
    const unsubscribe = subscribeDesktopShortcuts({
      onClipboardToReader,
      onClipboardToBraille,
    });

    await vi.waitFor(() => {
      expect(listeners.has(DESKTOP_SHORTCUT_EVENTS.clipboardToReader)).toBe(true);
      expect(listeners.has(DESKTOP_SHORTCUT_EVENTS.clipboardToBraille)).toBe(true);
    });

    listeners.get(DESKTOP_SHORTCUT_EVENTS.clipboardToReader)?.({
      payload: { text: "Reader clip" },
    });
    listeners.get(DESKTOP_SHORTCUT_EVENTS.clipboardToBraille)?.({
      payload: { text: "Braille clip" },
    });

    expect(onClipboardToReader).toHaveBeenCalledWith({ text: "Reader clip" });
    expect(onClipboardToBraille).toHaveBeenCalledWith({ text: "Braille clip" });

    unsubscribe();
    expect(unlistenMocks.every((fn) => fn.mock.calls.length === 1)).toBe(true);
  });

  it("normalizes arbitrary malformed payloads safely", () => {
    expect(normalizeClipboardPayload(null)).toEqual({ text: "", error: null });
    expect(normalizeClipboardPayload("not-an-object")).toEqual({ text: "", error: null });
    expect(normalizeClipboardPayload({ text: 123, error: "" })).toEqual({ text: "", error: null });
  });
});
