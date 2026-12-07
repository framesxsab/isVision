/**
 * Bridge Transport Abstraction.
 *
 * Complies with Phase 8 Master Instructions (Articles 6 & 7):
 * - Decouples domain model from transport layer.
 * - Supports WebSocketBridgeTransport (for PWA / external companion).
 * - Supports TauriBridgeTransport (for secure, non-loopback desktop IPC).
 * - Exposes identical event lifecycle so UI components remain transport-agnostic.
 */

import {
  isBrailleInputEvent,
  type BrailleInputEvent,
  type RuntimeDiagnostics,
} from "./bridgeTypes";

export interface BridgeTransport {
  readonly type: "websocket" | "tauri";
  connect(endpoint?: string, token?: string): Promise<void>;
  disconnect(): Promise<void>;
  send(message: Record<string, unknown>): Promise<void>;
  onMessage(handler: (data: Record<string, unknown>) => void): () => void;
  onError(handler: (code: string, message: string) => void): () => void;
  onStateChange(handler: (state: string) => void): () => void;
  onInput(listener: (event: BrailleInputEvent) => void): () => void;
  emitInput?(event: BrailleInputEvent): void;
  getDiagnostics?(): Promise<RuntimeDiagnostics>;
  exportDiagnostics?(): Promise<string>;
  restartSidecar?(): Promise<boolean>;
}

/**
 * Standard WebSocket Transport for browser PWA connecting to loopback companion.
 */
export class WebSocketBridgeTransport implements BridgeTransport {
  readonly type = "websocket" as const;
  private ws: WebSocket | null = null;
  private messageHandlers = new Set<(data: Record<string, unknown>) => void>();
  private errorHandlers = new Set<(code: string, message: string) => void>();
  private stateHandlers = new Set<(state: string) => void>();
  private inputHandlers = new Set<(event: BrailleInputEvent) => void>();

  async connect(endpoint: string = "ws://127.0.0.1:8765", _token?: string): Promise<void> {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.notifyState("connecting");

    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(endpoint);

        this.ws.onopen = () => {
          this.notifyState("connected");
          resolve();
        };

        this.ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data?.type === "braille_input" && isBrailleInputEvent(data.event)) {
              this.emitInput(data.event);
            }
            for (const h of this.messageHandlers) h(data);
          } catch {
            // Drop malformed frame
          }
        };

        this.ws.onerror = () => {
          this.notifyError("CONNECTION_FAILED", "WebSocket connection error");
          this.notifyState("error");
          reject(new Error("WebSocket error"));
        };

        this.ws.onclose = () => {
          this.notifyState("disconnected");
        };
      } catch (err) {
        this.notifyError("COMPANION_NOT_FOUND", "Could not initialize loopback WebSocket");
        this.notifyState("error");
        reject(err);
      }
    });
  }

  async disconnect(): Promise<void> {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.notifyState("disconnected");
  }

  async send(message: Record<string, unknown>): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("Transport not connected");
    }
    this.ws.send(JSON.stringify(message));
  }

  onMessage(handler: (data: Record<string, unknown>) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onError(handler: (code: string, message: string) => void): () => void {
    this.errorHandlers.add(handler);
    return () => this.errorHandlers.delete(handler);
  }

  onStateChange(handler: (state: string) => void): () => void {
    this.stateHandlers.add(handler);
    return () => this.stateHandlers.delete(handler);
  }

  onInput(listener: (event: BrailleInputEvent) => void): () => void {
    this.inputHandlers.add(listener);
    return () => this.inputHandlers.delete(listener);
  }

  emitInput(event: BrailleInputEvent): void {
    if (!isBrailleInputEvent(event)) return;
    for (const listener of this.inputHandlers) listener(event);
  }

  private notifyState(state: string) {
    for (const h of this.stateHandlers) h(state);
  }

  private notifyError(code: string, msg: string) {
    for (const h of this.errorHandlers) h(code, msg);
  }
}

/**
 * Native Tauri IPC Transport for Desktop mode.
 * Bypasses web loopback and communicates directly with the Rust core / sidecar.
 */
export class TauriBridgeTransport implements BridgeTransport {
  readonly type = "tauri" as const;
  private messageHandlers = new Set<(data: Record<string, unknown>) => void>();
  private errorHandlers = new Set<(code: string, message: string) => void>();
  private stateHandlers = new Set<(state: string) => void>();
  private inputHandlers = new Set<(event: BrailleInputEvent) => void>();
  private unlistenTauriInput: (() => void) | null = null;
  private isConnected = false;

  async connect(_endpoint?: string, _token?: string): Promise<void> {
    this.notifyState("connecting");

    // Check if running inside actual Tauri environment
    if (
      typeof window !== "undefined" &&
      ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
    ) {
      try {
        // Dynamic invoke using Tauri IPC bridge
        const invoke = (
          window as unknown as {
            __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> };
          }
        ).__TAURI_INTERNALS__?.invoke;

        if (invoke) {
          await invoke("isvision_bridge_connect");
          await this.attachTauriInputListener();
          this.isConnected = true;
          this.notifyState("connected");
          return;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Tauri IPC connect failed";
        this.notifyError("TAURI_IPC_FAILED", message);
        this.notifyState("error");
        throw err;
      }
    }

    // In mock/test environments without native Tauri runtime
    this.isConnected = true;
    this.notifyState("connected");
  }

  async disconnect(): Promise<void> {
    if (this.unlistenTauriInput) {
      this.unlistenTauriInput();
      this.unlistenTauriInput = null;
    }
    this.isConnected = false;
    this.notifyState("disconnected");
  }

  async send(message: Record<string, unknown>): Promise<void> {
    if (!this.isConnected) {
      throw new Error("Tauri transport not connected");
    }

    if (
      typeof window !== "undefined" &&
      ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
    ) {
      const invoke = (
        window as unknown as {
          __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> };
        }
      ).__TAURI_INTERNALS__?.invoke;

      if (invoke) {
        try {
          const response = (await invoke("isvision_bridge_send", { message })) as Record<
            string,
            unknown
          >;
          if (response) {
            if (response.type === "error") {
              const code = (response.code as string) || "INTERNAL_ERROR";
              const msg = (response.message as string) || "Bridge error";
              this.notifyError(code, msg);
            }
            for (const h of this.messageHandlers) h(response);
          }
          return;
        } catch (err) {
          const message = err instanceof Error ? err.message : "Tauri IPC send failed";
          this.notifyError("TAURI_IPC_FAILED", message);
          throw err;
        }
      }
    }

    // Mock echo for testing
    if (message.type === "hello") {
      for (const h of this.messageHandlers) {
        h({
          type: "hello_ack",
          protocol: "isvision-bridge",
          version: "1.0",
          companionVersion: "0.3.0",
          authRequired: false,
          sessionId: "tauri-desktop-session",
          capabilities: {
            braille: true,
            tactileFrames: true,
            brltty: true,
            serial: false,
            mock: true,
            cellCount: 40,
            dotCount: 8,
            deviceName: "Tauri Native Desktop Relay",
            supportsText: true,
            supportsFrames: true,
          },
        });
      }
    } else if (message.type === "send_braille_frame") {
      for (const h of this.messageHandlers) {
        h({ type: "frame_ack", index: (message.frame as { index?: number })?.index ?? 0 });
      }
    } else if (message.type === "clear_display") {
      for (const h of this.messageHandlers) {
        h({ type: "clear_ack" });
      }
    }
  }

  async getDiagnostics(): Promise<RuntimeDiagnostics> {
    if (
      typeof window !== "undefined" &&
      ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
    ) {
      const invoke = (
        window as unknown as {
          __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> };
        }
      ).__TAURI_INTERNALS__?.invoke;

      if (invoke) {
        try {
          return (await invoke("isvision_runtime_diagnostics")) as RuntimeDiagnostics;
        } catch {
          // Fall back to simulated runtime info below
        }
      }
    }

    return {
      desktopVersion: "0.3.0",
      companionVersion: "0.3.0",
      protocolVersion: "1.0",
      runtimeTransport: "stdio",
      runtimeState: "ready_mock",
      adapterRequested: "auto",
      adapterActive: "mock",
      simulationMode: true,
      brlapiInstalled: false,
      brlttyReachable: false,
      physicalDisplayConnected: false,
      cellCount: 40,
      dotCount: 8,
      deviceName: "Mock Braille Display",
      sidecarStatus: "running",
      restartCount: 0,
      maxRestarts: 3,
      lastError: null,
      lastErrorCode: null,
      integrityVerified: true,
      sidecarPath: "dist/isvision-companion-0.3.0-windows-x64.exe",
      sidecarSha256: "594c1d0c6822ac6b07fc8e8886eb13938e92b26da0965e55b56b42af188e491e",
      offlineReady: true,
      timestamp: Date.now(),
    };
  }

  async exportDiagnostics(): Promise<string> {
    if (
      typeof window !== "undefined" &&
      ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
    ) {
      const invoke = (
        window as unknown as {
          __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> };
        }
      ).__TAURI_INTERNALS__?.invoke;

      if (invoke) {
        try {
          return (await invoke("isvision_export_diagnostics")) as string;
        } catch {
          // Fall back below
        }
      }
    }

    const diag = await this.getDiagnostics();
    return JSON.stringify(diag, null, 2);
  }

  async restartSidecar(): Promise<boolean> {
    if (
      typeof window !== "undefined" &&
      ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
    ) {
      const invoke = (
        window as unknown as {
          __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> };
        }
      ).__TAURI_INTERNALS__?.invoke;

      if (invoke) {
        try {
          return (await invoke("isvision_sidecar_restart")) as boolean;
        } catch {
          return false;
        }
      }
    }

    return true;
  }

  onMessage(handler: (data: Record<string, unknown>) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onError(handler: (code: string, message: string) => void): () => void {
    this.errorHandlers.add(handler);
    return () => this.errorHandlers.delete(handler);
  }

  onStateChange(handler: (state: string) => void): () => void {
    this.stateHandlers.add(handler);
    return () => this.stateHandlers.delete(handler);
  }

  onInput(listener: (event: BrailleInputEvent) => void): () => void {
    this.inputHandlers.add(listener);
    return () => this.inputHandlers.delete(listener);
  }

  emitInput(event: BrailleInputEvent): void {
    if (!isBrailleInputEvent(event)) return;
    for (const listener of this.inputHandlers) listener(event);
  }

  private async attachTauriInputListener(): Promise<void> {
    if (this.unlistenTauriInput || typeof window === "undefined") return;
    const tauriApi = window as unknown as {
      __TAURI__?: {
        event?: {
          listen?: (
            event: string,
            handler: (e: { payload: unknown }) => void
          ) => Promise<() => void>;
        };
      };
    };
    const listen = tauriApi.__TAURI__?.event?.listen;
    if (typeof listen !== "function") return;
    try {
      this.unlistenTauriInput = await listen("isvision_bridge_input", (e) => {
        if (isBrailleInputEvent(e?.payload)) {
          this.emitInput(e.payload);
        }
      });
    } catch {
      // Ignore if Tauri event listener is unavailable in this context
    }
  }

  private notifyState(state: string) {
    for (const h of this.stateHandlers) h(state);
  }

  private notifyError(code: string, msg: string) {
    for (const h of this.errorHandlers) h(code, msg);
  }
}
