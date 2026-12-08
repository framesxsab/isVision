/**
 * Desktop Global Shortcut Listeners, Safe Clipboard Reader, and Routing Helpers.
 *
 * - In Tauri Desktop mode, subscribes to typed backend events:
 *   `isvision_global_clipboard_reader` (`CommandOrControl+Alt+R`)
 *   `isvision_global_clipboard_braille` (`CommandOrControl+Alt+B`)
 * - In Web/PWA mode, cleanly falls back to safe no-ops without crashing or
 *   leaking Tauri runtime assumptions into browser sessions.
 * - Announces status via `aria-live` (`AriaLive`) without bypassing `SpeechEngine`
 *   Screen Reader Mode gating.
 */

import type { AccessibleDocument } from "../document/AccessibleDocument";
import { detectRuntimeCapabilities } from "./runtimeCapabilities";

export const DESKTOP_GLOBAL_SHORTCUTS = [
  {
    id: "clipboard_to_reader",
    accelerator: "CommandOrControl+Alt+R",
    displayKey: "Ctrl+Alt+R / Cmd+Option+R",
    description: "Desktop global: Read clipboard text in Structured Reader",
  },
  {
    id: "clipboard_to_braille",
    accelerator: "CommandOrControl+Alt+B",
    displayKey: "Ctrl+Alt+B / Cmd+Option+B",
    description: "Desktop global: Send clipboard text to Braille / Tactile Output",
  },
  {
    id: "os_inspector_toggle",
    accelerator: "CommandOrControl+Alt+I",
    displayKey: "Ctrl+Alt+I / Cmd+Option+I",
    description: "Desktop global: Toggle OS-Wide Cursor & Touch Explorer",
  },
] as const;

export const DESKTOP_SHORTCUT_EVENTS = {
  clipboardToReader: "isvision_global_clipboard_reader",
  clipboardToBraille: "isvision_global_clipboard_braille",
} as const;

export interface ShortcutEntryStatus {
  id: string;
  accelerator: string;
  description: string;
  registered: boolean;
  conflictReason?: string | null;
}

export interface GlobalShortcutStatusReport {
  supported: boolean;
  shortcuts: ShortcutEntryStatus[];
}

export interface ClipboardShortcutPayload {
  text?: string;
  error?: string | null;
  accelerator?: string;
}

export interface ClipboardReadResult {
  ok: boolean;
  text: string;
  error?: string;
}

export interface ClipboardRouteResult {
  ok: boolean;
  reason?: "empty" | "error";
  characterCount?: number;
}

export interface ClipboardRouteDeps {
  navigate: (to: string, options?: { state?: unknown }) => void;
  announce: (text: string, priority?: "polite" | "assertive") => void;
  sendToConnectedBraille?: (doc: AccessibleDocument) => void | Promise<void>;
}

interface TauriInternalsLike {
  invoke?: (cmd: string, args?: unknown) => Promise<unknown>;
  transformCallback?: (
    callback: (event: { payload: unknown }) => void,
    once?: boolean
  ) => number;
}

interface TauriGlobalLike {
  __TAURI_INTERNALS__?: TauriInternalsLike;
  __TAURI__?: {
    event?: {
      listen?: (
        event: string,
        handler: (event: { payload: unknown }) => void
      ) => Promise<() => void>;
    };
  };
}

function getTauriInternals(): TauriInternalsLike | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as TauriGlobalLike).__TAURI_INTERNALS__ ?? null;
}

export function buildBrowserShortcutFallbackStatus(): GlobalShortcutStatusReport {
  return {
    supported: false,
    shortcuts: DESKTOP_GLOBAL_SHORTCUTS.map((s) => ({
      id: s.id,
      accelerator: s.accelerator,
      description: s.description,
      registered: false,
      conflictReason: "Unavailable in Web/PWA mode (requires Tauri Desktop shell)",
    })),
  };
}

export async function readDesktopClipboardText(): Promise<ClipboardReadResult> {
  const caps = detectRuntimeCapabilities();
  const invoke = getTauriInternals()?.invoke;
  if (!caps.desktop || typeof invoke !== "function") {
    return {
      ok: false,
      text: "",
      error: "Desktop clipboard IPC is unavailable in browser mode.",
    };
  }

  try {
    const raw = await invoke("read_clipboard_text");
    const text = typeof raw === "string" ? raw : "";
    return { ok: true, text };
  } catch (err) {
    return {
      ok: false,
      text: "",
      error: err instanceof Error ? err.message : "Could not read desktop clipboard.",
    };
  }
}

export async function getDesktopShortcutStatus(): Promise<GlobalShortcutStatusReport> {
  const caps = detectRuntimeCapabilities();
  const invoke = getTauriInternals()?.invoke;
  if (!caps.desktop || typeof invoke !== "function") {
    return buildBrowserShortcutFallbackStatus();
  }

  try {
    const res = (await invoke("get_shortcut_status")) as GlobalShortcutStatusReport;
    if (res && Array.isArray(res.shortcuts)) {
      return res;
    }
    return buildBrowserShortcutFallbackStatus();
  } catch {
    return buildBrowserShortcutFallbackStatus();
  }
}

export function normalizeClipboardPayload(payload: unknown): {
  text: string;
  error: string | null;
} {
  if (!payload || typeof payload !== "object") {
    return { text: "", error: null };
  }
  const p = payload as ClipboardShortcutPayload;
  return {
    text: typeof p.text === "string" ? p.text.trim() : "",
    error: typeof p.error === "string" && p.error.trim() ? p.error.trim() : null,
  };
}

export async function routeClipboardToReader(
  payload: unknown,
  deps: ClipboardRouteDeps
): Promise<ClipboardRouteResult> {
  const { text, error } = normalizeClipboardPayload(payload);
  if (error) {
    deps.announce(`Could not read clipboard: ${error}`, "assertive");
    return { ok: false, reason: "error" };
  }
  if (!text) {
    deps.announce("Clipboard is empty or does not contain plain text.", "polite");
    return { ok: false, reason: "empty" };
  }

  try {
    const { createDocumentFromText } = await import("../document/AccessibleDocument");
    const document = createDocumentFromText(text, {
      title: "Clipboard Capture",
      sourceType: "clipboard",
    });

    deps.navigate("/reader", {
      state: {
        preload: {
          title: "Clipboard Capture",
          text,
          source: "Desktop Clipboard",
          document,
        },
      },
    });

    deps.announce(`Loaded clipboard text into Reader (${text.length} characters).`, "polite");
    return { ok: true, characterCount: text.length };
  } catch {
    deps.announce("Could not load Reader module for clipboard text.", "assertive");
    return { ok: false, reason: "error" };
  }
}

export async function routeClipboardToBraille(
  payload: unknown,
  deps: ClipboardRouteDeps
): Promise<ClipboardRouteResult> {
  const { text, error } = normalizeClipboardPayload(payload);
  if (error) {
    deps.announce(`Could not read clipboard for Braille output: ${error}`, "assertive");
    return { ok: false, reason: "error" };
  }
  if (!text) {
    deps.announce("Clipboard is empty or does not contain plain text.", "polite");
    return { ok: false, reason: "empty" };
  }

  try {
    const [
      { createDocumentFromText, documentToTactileText },
      { detectCodeOrMath, pushTactileHandoff },
    ] = await Promise.all([
      import("../document/AccessibleDocument"),
      import("../../modules/tactile-output/inputAdapters"),
    ]);

    const document = createDocumentFromText(text, {
      title: "Clipboard Capture",
      sourceType: "clipboard",
    });
    const tactile = documentToTactileText(document);
    const recommendedMode =
      tactile.hasCodeOrMath || detectCodeOrMath(text) ? "g1" : tactile.recommendedMode;

    pushTactileHandoff(document, "Desktop Clipboard", {
      recommendedMode,
    });

    if (deps.sendToConnectedBraille) {
      await deps.sendToConnectedBraille(document);
    }

    deps.navigate("/tactile-output");
    deps.announce(`Sent clipboard text to Tactile Output (${text.length} characters).`, "polite");
    return { ok: true, characterCount: text.length };
  } catch {
    deps.announce("Could not load Tactile Output module for clipboard text.", "assertive");
    return { ok: false, reason: "error" };
  }
}

async function listenTauriEvent(
  eventName: string,
  handler: (payload: unknown) => void
): Promise<() => void> {
  if (typeof window === "undefined") return () => {};
  const win = window as unknown as TauriGlobalLike;

  const highLevelListen = win.__TAURI__?.event?.listen;
  if (typeof highLevelListen === "function") {
    try {
      return await highLevelListen(eventName, (event) => handler(event?.payload));
    } catch {
      // Fall through to low-level IPC listener
    }
  }

  const internals = win.__TAURI_INTERNALS__;
  if (
    internals &&
    typeof internals.invoke === "function" &&
    typeof internals.transformCallback === "function"
  ) {
    try {
      const callbackId = internals.transformCallback((event) => handler(event?.payload));
      const eventId = await internals.invoke("plugin:event|listen", {
        event: eventName,
        target: { kind: "Any" },
        handler: callbackId,
      });
      return () => {
        void internals.invoke?.("plugin:event|unlisten", {
          event: eventName,
          eventId,
        });
      };
    } catch {
      return () => {};
    }
  }

  return () => {};
}

export interface DesktopShortcutHandlers {
  onClipboardToReader: (payload: unknown) => void;
  onClipboardToBraille: (payload: unknown) => void;
}

/**
 * Attaches listeners for Tauri global shortcut events.
 * Safe no-op in browser / PWA sessions.
 */
export function subscribeDesktopShortcuts(handlers: DesktopShortcutHandlers): () => void {
  if (!detectRuntimeCapabilities().desktop) {
    return () => {};
  }

  let disposed = false;
  const unlisteners: Array<() => void> = [];

  void (async () => {
    const unReader = await listenTauriEvent(
      DESKTOP_SHORTCUT_EVENTS.clipboardToReader,
      handlers.onClipboardToReader
    );
    if (disposed) {
      unReader();
      return;
    }
    unlisteners.push(unReader);

    const unBraille = await listenTauriEvent(
      DESKTOP_SHORTCUT_EVENTS.clipboardToBraille,
      handlers.onClipboardToBraille
    );
    if (disposed) {
      unBraille();
      return;
    }
    unlisteners.push(unBraille);
  })();

  return () => {
    disposed = true;
    while (unlisteners.length > 0) {
      const fn = unlisteners.pop();
      fn?.();
    }
  };
}
