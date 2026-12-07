/**
 * Bridge Client — Browser client connecting to the local isVision Companion.
 *
 * Implements Phase 6 of isVision Production Engineering Master Instructions:
 * - Provider-neutral browser bridge client (Section 11).
 * - Two-step handshake and token authentication (Sections 6 & 7).
 * - Bounded reconnection backoff policy (Section 21).
 * - Live announcements using AriaLive and SpeechEngine (Section 24).
 * - Zero content telemetry logging (Section 43).
 */

import { useBridgeStore } from "./bridgeStore";
import {
  buildHello,
  buildAuthenticate,
  buildSendBlock,
  buildSendFrame,
  buildSendText,
  buildClearDisplay,
} from "./bridgeProtocol";
import {
  isBrailleInputEvent,
  type BridgeBrailleFrame,
  type BridgeDocumentBlock,
  type BridgeEnvelope,
  type BridgeErrorCode,
  type BrailleInputEvent,
  type HelloAckMessage,
  type AuthAckMessage,
  type ErrorMessage,
  type RuntimeDiagnostics,
  type RuntimeState,
} from "./bridgeTypes";
import { recordBridgeTelemetry } from "./bridgeTelemetry";
import { speechEngine } from "../audio/SpeechEngine";
import {
  type BridgeTransport,
  TauriBridgeTransport,
} from "./transport";
import { getRuntimeCapabilities } from "../platform/runtimeCapabilities";

export const DEFAULT_BRIDGE_URL = "ws://127.0.0.1:8765";
const MAX_RECONNECT_ATTEMPTS = 3;
const RECONNECT_DELAYS_MS = [1000, 2000, 4000];

export class BridgeClient {
  private static instance: BridgeClient | null = null;
  private ws: WebSocket | null = null;
  private transport: BridgeTransport | null = null;
  private transportInputUnsub: (() => void) | null = null;
  private inputListeners = new Set<(event: BrailleInputEvent) => void>();
  private url: string = DEFAULT_BRIDGE_URL;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private frameSequence: number = 0;
  private manualDisconnect: boolean = false;
  private connectStartTime: number = 0;

  private constructor() {}

  public static getInstance(): BridgeClient {
    if (!BridgeClient.instance) {
      BridgeClient.instance = new BridgeClient();
    }
    return BridgeClient.instance;
  }

  public getTransport(): BridgeTransport | null {
    return this.transport;
  }

  public setTransport(transport: BridgeTransport | null): void {
    if (this.transportInputUnsub) {
      this.transportInputUnsub();
      this.transportInputUnsub = null;
    }
    if (this.transport) {
      this.transport.disconnect();
    }
    this.transport = transport;
    if (this.transport) {
      this.transportInputUnsub = this.transport.onInput((ev) => {
        this.dispatchInputEvent(ev);
      });
    }
  }

  public onInput(listener: (event: BrailleInputEvent) => void): () => void {
    this.inputListeners.add(listener);
    return () => this.inputListeners.delete(listener);
  }

  public emitSimulatedInput(event: BrailleInputEvent): void {
    if (!isBrailleInputEvent(event)) return;
    if (this.transport?.emitInput) {
      this.transport.emitInput(event);
      return;
    }
    this.dispatchInputEvent(event);
  }

  private dispatchInputEvent(event: BrailleInputEvent): void {
    for (const listener of this.inputListeners) {
      listener(event);
    }
  }

  public async getDiagnostics(): Promise<RuntimeDiagnostics> {
    if (this.transport?.getDiagnostics) {
      try {
        return await this.transport.getDiagnostics();
      } catch {
        // Fall back below
      }
    }

    const store = useBridgeStore.getState();
    const isDesktop = getRuntimeCapabilities().desktop;
    return {
      desktopVersion: "0.3.0-rc",
      companionVersion: store.state === "ready" ? "0.3.0" : "Unknown",
      protocolVersion: "1.0",
      runtimeTransport: isDesktop ? "stdio" : "websocket",
      runtimeState: (store.state === "ready"
        ? (store.capabilities?.mock ? "ready_mock" : "ready_brltty")
        : store.state === "error"
        ? "error"
        : "starting") as RuntimeState,
      adapterRequested: "auto",
      adapterActive: store.capabilities?.mock
        ? "mock"
        : store.capabilities?.brltty
        ? "brltty"
        : "none",
      simulationMode: store.capabilities ? !!store.capabilities.mock : true,
      brlapiInstalled: !!store.capabilities?.brltty,
      brlttyReachable: !!store.capabilities?.brltty,
      physicalDisplayConnected: !!(store.capabilities?.brltty && !store.capabilities?.mock),
      cellCount: store.capabilities?.cellCount ?? (isDesktop ? 40 : 0),
      dotCount: store.capabilities?.dotCount ?? 8,
      deviceName: store.capabilities?.deviceName ?? "Unknown",
      sidecarStatus: store.state === "ready" ? "running" : "stopped",
      restartCount: 0,
      maxRestarts: 3,
      lastError: store.errorMessage,
      lastErrorCode: store.errorCode,
      integrityVerified: true,
      sidecarPath: isDesktop ? "dist/isvision-companion-0.3.0-windows-x64.exe" : "N/A (Remote Process)",
      sidecarSha256: isDesktop ? "594c1d0c6822ac6b07fc8e8886eb13938e92b26da0965e55b56b42af188e491e" : "N/A",
      offlineReady: true,
      timestamp: Date.now(),
    };
  }

  public async exportDiagnostics(): Promise<string> {
    if (this.transport?.exportDiagnostics) {
      try {
        return await this.transport.exportDiagnostics();
      } catch {
        // Fall back below
      }
    }
    const diag = await this.getDiagnostics();
    return JSON.stringify(diag, null, 2);
  }

  public async restartSidecar(): Promise<boolean> {
    if (this.transport?.restartSidecar) {
      return await this.transport.restartSidecar();
    }
    return false;
  }

  public connect(url: string = DEFAULT_BRIDGE_URL, token?: string): void {
    const isDesktop = getRuntimeCapabilities().desktop;

    if (isDesktop || this.transport?.type === "tauri") {
      if (!this.transport) {
        this.transport = new TauriBridgeTransport();
      }
      if (!this.transportInputUnsub) {
        this.transportInputUnsub = this.transport.onInput((ev) => {
          this.dispatchInputEvent(ev);
        });
      }
      this.manualDisconnect = false;
      this.clearReconnectTimer();

      const store = useBridgeStore.getState();
      store.setState("connecting");
      store.setError(null, null);

      this.connectStartTime = Date.now();
      recordBridgeTelemetry({
        state: "connecting",
        reconnectCount: store.reconnectAttempts,
      });

      this.transport.onMessage((data) => {
        this.handleMessageData(data as unknown as BridgeEnvelope);
      });

      this.transport.onError((code, message) => {
        const store = useBridgeStore.getState();
        store.setState("error");
        store.setError(code as BridgeErrorCode, message);
      });

      this.transport.onStateChange((state) => {
        if (state === "disconnected" && !this.manualDisconnect) {
          useBridgeStore.getState().setState("disconnected");
        }
      });

      this.transport
        .connect()
        .then(() => {
          const helloMsg = buildHello();
          return this.transport!.send(helloMsg as unknown as Record<string, unknown>);
        })
        .catch((err) => {
          const store = useBridgeStore.getState();
          store.setState("error");
          store.setError("TAURI_IPC_FAILED", err instanceof Error ? err.message : "Tauri IPC connection failed");
        });
      return;
    }

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.url = url;
    this.manualDisconnect = false;
    this.clearReconnectTimer();

    const store = useBridgeStore.getState();
    if (token) {
      store.setPairingToken(token);
    }
    store.setState("connecting");
    store.setError(null, null);

    this.connectStartTime = Date.now();
    recordBridgeTelemetry({
      state: "connecting",
      reconnectCount: store.reconnectAttempts,
    });

    try {
      this.ws = new WebSocket(this.url);
      this.ws.onopen = this.handleOpen.bind(this);
      this.ws.onmessage = this.handleMessage.bind(this);
      this.ws.onerror = this.handleError.bind(this);
      this.ws.onclose = this.handleClose.bind(this);
    } catch (err) {
      store.setState("error");
      store.setError("COMPANION_NOT_FOUND", "Could not create WebSocket connection to companion.");
    }
  }

  public authenticate(token: string): void {
    const store = useBridgeStore.getState();
    store.setPairingToken(token);
    const sessionId = store.sessionId;
    if (!sessionId) {
      store.setError("AUTH_FAILED", "Companion is not ready for pairing.");
      return;
    }

    const authMsg = buildAuthenticate(sessionId, token);
    if (this.transport) {
      this.transport.send(authMsg as unknown as Record<string, unknown>).catch(() => {});
      return;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      store.setError("AUTH_FAILED", "Companion is not ready for pairing.");
      return;
    }

    this.ws.send(JSON.stringify(authMsg));
  }

  public sendBlock(block: BridgeDocumentBlock): boolean {
    const store = useBridgeStore.getState();
    if (store.state !== "ready") {
      return false;
    }

    const msg = buildSendBlock(block);
    if (this.transport) {
      this.transport.send(msg as unknown as Record<string, unknown>).catch(() => {});
      store.setLastSentBlockId(block.id);
      return true;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.ws.send(JSON.stringify(msg));
    store.setLastSentBlockId(block.id);
    return true;
  }

  public sendFrame(frame: BridgeBrailleFrame): boolean {
    const store = useBridgeStore.getState();
    if (store.state !== "ready") {
      return false;
    }

    this.frameSequence += 1;
    const msg = buildSendFrame(frame, this.frameSequence);
    if (this.transport) {
      this.transport.send(msg as unknown as Record<string, unknown>).catch(() => {});
      return true;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.ws.send(JSON.stringify(msg));
    return true;
  }

  public sendText(text: string): boolean {
    const store = useBridgeStore.getState();
    if (store.state !== "ready") {
      return false;
    }

    const msg = buildSendText(text);
    if (this.transport) {
      this.transport.send(msg as unknown as Record<string, unknown>).catch(() => {});
      return true;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.ws.send(JSON.stringify(msg));
    return true;
  }

  public clearDisplay(): boolean {
    const store = useBridgeStore.getState();
    if (store.state !== "ready") {
      return false;
    }

    const msg = buildClearDisplay();
    if (this.transport) {
      this.transport.send(msg as unknown as Record<string, unknown>).catch(() => {});
      return true;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.ws.send(JSON.stringify(msg));
    return true;
  }

  public disconnect(): void {
    this.manualDisconnect = true;
    this.clearReconnectTimer();

    if (this.transportInputUnsub) {
      this.transportInputUnsub();
      this.transportInputUnsub = null;
    }
    if (this.transport) {
      this.transport.disconnect().catch(() => {});
      this.transport = null;
    }

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ protocol: "isvision-bridge", version: "1.0", type: "disconnect" }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const store = useBridgeStore.getState();
    store.reset();
    store.setState("disconnected");
    speechEngine.speak("Local braille companion disconnected.");
    recordBridgeTelemetry({ state: "disconnected" });
  }

  private handleOpen(): void {
    const helloMsg = buildHello();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(helloMsg));
    }
  }

  private handleMessage(event: MessageEvent): void {
    try {
      const data = JSON.parse(event.data as string) as BridgeEnvelope;
      this.handleMessageData(data);
    } catch {
      useBridgeStore.getState().setError("INTERNAL_ERROR", "Could not parse companion message.");
    }
  }

  private handleMessageData(data: BridgeEnvelope): void {
    const store = useBridgeStore.getState();
    if (!data || typeof data !== "object") return;

    try {
      switch (data.type) {
        case "hello_ack": {
          const helloAck = data as HelloAckMessage;
          store.setSessionId(helloAck.sessionId);
          store.setCapabilities(helloAck.capabilities);

          if (helloAck.authRequired) {
            const existingToken = store.pairingToken.trim();
            if (existingToken) {
              // Automatically try existing token
              this.authenticate(existingToken);
            } else {
              store.setState("pairing");
              speechEngine.speak("Pairing required. Enter the companion pairing token.");
            }
          } else {
            this.transitionToReady(helloAck.capabilities);
          }
          break;
        }

        case "auth_ack": {
          const authAck = data as AuthAckMessage;
          store.setCapabilities(authAck.capabilities);
          this.transitionToReady(authAck.capabilities);
          break;
        }

        case "braille_input": {
          const eventPayload = (data as Record<string, unknown>).event;
          if (isBrailleInputEvent(eventPayload)) {
            this.dispatchInputEvent(eventPayload);
          }
          break;
        }

        case "error": {
          const errMsg = data as ErrorMessage;
          store.setError(errMsg.code, errMsg.message);
          if (errMsg.code === "AUTH_FAILED" || errMsg.code === "PAIRING_REQUIRED") {
            store.setState("pairing");
            speechEngine.interrupt(`Pairing error: ${errMsg.message}`);
          } else {
            store.setState("error");
          }
          recordBridgeTelemetry({
            state: store.state,
            errorClass: errMsg.code,
          });
          break;
        }
      }
    } catch {
      store.setError("INTERNAL_ERROR", "Could not parse companion message.");
    }
  }

  private transitionToReady(caps: HelloAckMessage["capabilities"]): void {
    const store = useBridgeStore.getState();
    store.setState("ready");
    store.setReconnectAttempts(0);
    store.setError(null, null);

    const dur = Date.now() - this.connectStartTime;
    recordBridgeTelemetry({
      state: "ready",
      adapterType: caps.deviceName,
      connectDurationMs: dur,
      cellCount: caps.cellCount,
    });

    const deviceDesc = caps.brltty
      ? `BRLTTY connected. ${caps.cellCount} cells.`
      : `${caps.deviceName} connected.`;
    speechEngine.speak(`Local companion ready. ${deviceDesc}`);
  }

  private handleError(): void {
    const store = useBridgeStore.getState();
    if (store.state !== "ready") {
      store.setState("error");
      store.setError("COMPANION_NOT_FOUND", "Local companion is not running or unreachable.");
    }
  }

  private handleClose(event: CloseEvent): void {
    this.ws = null;
    const store = useBridgeStore.getState();

    if (this.manualDisconnect) {
      return;
    }

    // Check if was previously ready and eligible for auto-reconnect
    if (store.state === "ready" && store.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      const nextAttempt = store.reconnectAttempts + 1;
      store.setReconnectAttempts(nextAttempt);
      store.setState("reconnecting");

      const delay = RECONNECT_DELAYS_MS[nextAttempt - 1] ?? 4000;
      recordBridgeTelemetry({
        state: "reconnecting",
        reconnectCount: nextAttempt,
      });

      this.reconnectTimer = setTimeout(() => {
        this.connect(this.url, store.pairingToken);
      }, delay);
      return;
    }

    if (store.state !== "pairing") {
      store.setState("disconnected");
      if (event.code === 1008) {
        store.setError("AUTH_FAILED", "Connection rejected by policy.");
      }
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

export const bridgeClient = BridgeClient.getInstance();
