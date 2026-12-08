import { create } from "zustand";
import { detectRuntimeCapabilities } from "./runtimeCapabilities";

export const OS_ELEMENT_HOVERED_EVENT = "isvision_os_element_hovered";
export const OS_INSPECTOR_STATE_EVENT = "isvision_os_inspector_state";
export const REDACTED_PASSWORD_LABEL = "Password field (content hidden)";
export const OS_TRAIL_MAX_ITEMS = 5;

export interface OsBoundingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OsInspectedElement {
  name: string;
  controlType: string;
  windowTitle: string;
  processName: string;
  isEnabled: boolean;
  isPassword: boolean;
  boundingRect: OsBoundingRect;
  normX: number;
  normY: number;
}

export interface OsInspectorStatus {
  supported: boolean;
  active: boolean;
  pollIntervalMs: number;
  threadRunning: boolean;
  lastError: string | null;
}

export interface OsTrailItem {
  id: string;
  timestamp: number;
  element: OsInspectedElement;
  boundaryChanged: boolean;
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

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(1, Math.max(0, value));
}

function isPasswordLikeElement(
  isPassword: boolean,
  controlType: string,
  name: string
): boolean {
  if (isPassword) return true;
  if (controlType !== "Edit" && controlType !== "Document" && controlType !== "Custom") {
    return false;
  }
  const lower = name.toLowerCase();
  return (
    lower.includes("password") ||
    lower.includes("passcode") ||
    lower.includes("pin code")
  );
}

export function buildBrowserOsInspectorFallbackStatus(): OsInspectorStatus {
  return {
    supported: false,
    active: false,
    pollIntervalMs: 130,
    threadRunning: false,
    lastError: "OS-wide UI Automation requires the Tauri Windows desktop shell.",
  };
}

export function sanitizeOsElement(raw: unknown): OsInspectedElement {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rectRaw =
    input.boundingRect && typeof input.boundingRect === "object"
      ? (input.boundingRect as Record<string, unknown>)
      : {};

  const controlType =
    typeof input.controlType === "string" && input.controlType.trim()
      ? input.controlType.trim()
      : "Control";
  const rawName = typeof input.name === "string" ? input.name.trim() : "";
  const rawIsPassword = Boolean(input.isPassword);
  const password = isPasswordLikeElement(rawIsPassword, controlType, rawName);

  const safeName = password ? REDACTED_PASSWORD_LABEL : rawName;
  const windowTitle =
    typeof input.windowTitle === "string" ? input.windowTitle.trim() : "";
  const processName =
    typeof input.processName === "string" ? input.processName.trim() : "";

  return {
    name: safeName,
    controlType,
    windowTitle,
    processName,
    isEnabled: input.isEnabled === undefined ? true : Boolean(input.isEnabled),
    isPassword: password,
    boundingRect: {
      x: typeof rectRaw.x === "number" && Number.isFinite(rectRaw.x) ? rectRaw.x : 0,
      y: typeof rectRaw.y === "number" && Number.isFinite(rectRaw.y) ? rectRaw.y : 0,
      width:
        typeof rectRaw.width === "number" && Number.isFinite(rectRaw.width)
          ? Math.max(0, rectRaw.width)
          : 0,
      height:
        typeof rectRaw.height === "number" && Number.isFinite(rectRaw.height)
          ? Math.max(0, rectRaw.height)
          : 0,
    },
    normX: clamp01(typeof input.normX === "number" ? input.normX : 0.5),
    normY: clamp01(typeof input.normY === "number" ? input.normY : 0.5),
  };
}

export function detectOsBoundaryTransition(
  prev: OsInspectedElement | null,
  next: OsInspectedElement
): boolean {
  if (!prev) return true;
  if (prev.windowTitle !== next.windowTitle) return true;
  if (prev.controlType !== next.controlType) return true;
  return false;
}

export function formatOsElementAnnouncement(el: OsInspectedElement): string {
  const label = el.isPassword
    ? REDACTED_PASSWORD_LABEL
    : el.name || "Unlabeled";
  const parts = [`${el.controlType}: ${label}`];
  if (el.windowTitle) {
    parts.push(`in ${el.windowTitle}`);
  }
  if (!el.isEnabled) {
    parts.push("(disabled)");
  }
  return parts.join(" ");
}

export function speakOsElementIfAllowed(
  text: string,
  options: {
    screenReaderMode: boolean;
    ttsEnabled?: boolean;
    speakFn?: (value: string) => void;
  }
): boolean {
  if (options.screenReaderMode) {
    return false;
  }
  if (options.ttsEnabled === false) {
    return false;
  }
  if (!text.trim() || typeof options.speakFn !== "function") {
    return false;
  }
  options.speakFn(text);
  return true;
}

function normalizeStatusPayload(raw: unknown): OsInspectorStatus {
  if (!raw || typeof raw !== "object") {
    return buildBrowserOsInspectorFallbackStatus();
  }
  const obj = raw as Record<string, unknown>;
  return {
    supported: Boolean(obj.supported),
    active: Boolean(obj.active),
    pollIntervalMs:
      typeof obj.pollIntervalMs === "number" && Number.isFinite(obj.pollIntervalMs)
        ? obj.pollIntervalMs
        : 130,
    threadRunning: Boolean(obj.threadRunning),
    lastError: typeof obj.lastError === "string" ? obj.lastError : null,
  };
}

export async function getOsInspectorStatus(): Promise<OsInspectorStatus> {
  const caps = detectRuntimeCapabilities();
  const invoke = getTauriInternals()?.invoke;
  if (!caps.desktop || typeof invoke !== "function") {
    const fallback = buildBrowserOsInspectorFallbackStatus();
    useOsInspectorStore.getState().setStatus(fallback);
    return fallback;
  }

  try {
    const raw = await invoke("get_os_inspector_status");
    const status = normalizeStatusPayload(raw);
    useOsInspectorStore.getState().setStatus(status);
    return status;
  } catch (err) {
    const fallback: OsInspectorStatus = {
      supported: false,
      active: false,
      pollIntervalMs: 130,
      threadRunning: false,
      lastError:
        err instanceof Error
          ? err.message
          : "Could not query OS inspector status.",
    };
    useOsInspectorStore.getState().setStatus(fallback);
    return fallback;
  }
}

export async function startOsInspector(): Promise<OsInspectorStatus> {
  const caps = detectRuntimeCapabilities();
  const invoke = getTauriInternals()?.invoke;
  if (!caps.desktop || typeof invoke !== "function") {
    const fallback = buildBrowserOsInspectorFallbackStatus();
    useOsInspectorStore.getState().setStatus(fallback);
    return fallback;
  }

  try {
    const raw = await invoke("start_os_inspector");
    const status = normalizeStatusPayload(raw);
    useOsInspectorStore.getState().setStatus(status);
    return status;
  } catch (err) {
    const errored: OsInspectorStatus = {
      supported: true,
      active: false,
      pollIntervalMs: 130,
      threadRunning: false,
      lastError:
        err instanceof Error ? err.message : "Failed to start OS inspector.",
    };
    useOsInspectorStore.getState().setStatus(errored);
    return errored;
  }
}

export async function stopOsInspector(): Promise<OsInspectorStatus> {
  const caps = detectRuntimeCapabilities();
  const invoke = getTauriInternals()?.invoke;
  if (!caps.desktop || typeof invoke !== "function") {
    const fallback = buildBrowserOsInspectorFallbackStatus();
    useOsInspectorStore.getState().setStatus(fallback);
    return fallback;
  }

  try {
    const raw = await invoke("stop_os_inspector");
    const status = normalizeStatusPayload(raw);
    useOsInspectorStore.getState().setStatus(status);
    return status;
  } catch (err) {
    const errored: OsInspectorStatus = {
      supported: true,
      active: false,
      pollIntervalMs: 130,
      threadRunning: false,
      lastError:
        err instanceof Error ? err.message : "Failed to stop OS inspector.",
    };
    useOsInspectorStore.getState().setStatus(errored);
    return errored;
  }
}

async function listenOsInspectorEvent(
  eventName: string,
  handler: (payload: unknown) => void
): Promise<() => void> {
  if (typeof window === "undefined") return () => {};
  const win = window as unknown as TauriGlobalLike;

  if (win.__TAURI__?.event?.listen) {
    return win.__TAURI__.event.listen(eventName, (event) => {
      handler(event.payload);
    });
  }

  const internals = getTauriInternals();
  if (internals?.invoke && internals.transformCallback) {
    const callbackId = internals.transformCallback((event) => {
      handler(event.payload);
    });
    const eventId = await internals.invoke("plugin:event|listen", {
      event: eventName,
      target: { kind: "Any" },
      handler: callbackId,
    });
    return () => {
      if (typeof eventId === "number") {
        void internals.invoke?.("plugin:event|unlisten", {
          event: eventName,
          eventId,
        });
      }
    };
  }

  return () => {};
}

export async function subscribeOsInspectorEvents(handlers: {
  onElement?: (element: OsInspectedElement, boundaryChanged: boolean) => void;
  onStatus?: (status: OsInspectorStatus) => void;
}): Promise<() => void> {
  const caps = detectRuntimeCapabilities();
  if (!caps.desktop) {
    return () => {};
  }

  const unlistenElement = await listenOsInspectorEvent(
    OS_ELEMENT_HOVERED_EVENT,
    (payload) => {
      const sanitized = sanitizeOsElement(payload);
      const { boundaryChanged } = useOsInspectorStore
        .getState()
        .recordElement(sanitized);
      handlers.onElement?.(sanitized, boundaryChanged);
    }
  );

  const unlistenStatus = await listenOsInspectorEvent(
    OS_INSPECTOR_STATE_EVENT,
    (payload) => {
      const status = normalizeStatusPayload(payload);
      useOsInspectorStore.getState().setStatus(status);
      handlers.onStatus?.(status);
    }
  );

  return () => {
    unlistenElement();
    unlistenStatus();
  };
}

interface OsInspectorStoreState {
  status: OsInspectorStatus;
  currentElement: OsInspectedElement | null;
  trail: OsTrailItem[];
  setStatus: (status: OsInspectorStatus) => void;
  recordElement: (
    element: OsInspectedElement,
    timestamp?: number
  ) => { element: OsInspectedElement; boundaryChanged: boolean };
  clearTrail: () => void;
}

let trailCounter = 0;

export const useOsInspectorStore = create<OsInspectorStoreState>((set, get) => ({
  status: buildBrowserOsInspectorFallbackStatus(),
  currentElement: null,
  trail: [],
  setStatus: (status) => set({ status }),
  recordElement: (rawElement, timestamp = Date.now()) => {
    const element = sanitizeOsElement(rawElement);
    const prev = get().currentElement;
    const boundaryChanged = detectOsBoundaryTransition(prev, element);
    trailCounter += 1;
    const item: OsTrailItem = {
      id: `os-${timestamp}-${trailCounter}`,
      timestamp,
      element,
      boundaryChanged,
    };
    set((state) => ({
      currentElement: element,
      trail: [item, ...state.trail].slice(0, OS_TRAIL_MAX_ITEMS),
    }));
    return { element, boundaryChanged };
  },
  clearTrail: () => set({ currentElement: null, trail: [] }),
}));

export function clearOsInspectorTrail(): void {
  useOsInspectorStore.getState().clearTrail();
}

export async function stopOsInspectorAndWipe(): Promise<void> {
  clearOsInspectorTrail();
  await stopOsInspector();
  clearOsInspectorTrail();
}
