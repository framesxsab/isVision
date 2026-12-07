/**
 * Bridge Types — TypeScript definitions for the isVision Local Companion Bridge.
 *
 * Implements Phase 6 of isVision Production Engineering Master Instructions:
 * - Deterministic bridge state machine (Section 10).
 * - Normalized capabilities schema (Section 9).
 * - Standardized error codes (Section 25).
 */

export type BridgeState =
  | "disabled"
  | "connecting"
  | "pairing"
  | "ready"
  | "reconnecting"
  | "error"
  | "disconnected";

export interface BridgeCapabilities {
  braille: boolean;
  tactileFrames: boolean;
  brltty: boolean;
  serial: boolean;
  mock: boolean;
  cellCount: number;
  dotCount: number;
  deviceName: string;
  supportsText: boolean;
  supportsFrames: boolean;
}

export type BridgeErrorCode =
  | "COMPANION_NOT_FOUND"
  | "PAIRING_REQUIRED"
  | "AUTH_FAILED"
  | "PROTOCOL_MISMATCH"
  | "BRLTTY_UNAVAILABLE"
  | "DEVICE_DISCONNECTED"
  | "UNSUPPORTED_MESSAGE"
  | "INVALID_FRAME"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "INTERNAL_ERROR"
  | "SIDECAR_NOT_FOUND"
  | "SIDECAR_INTEGRITY_FAILED"
  | "SIDECAR_START_FAILED"
  | "SIDECAR_CRASHED"
  | "SIDECAR_VERSION_MISMATCH"
  | "PROTOCOL_VERSION_MISMATCH"
  | "HANDSHAKE_TIMEOUT"
  | "BRLAPI_MISSING"
  | "BRLTTY_DAEMON_UNAVAILABLE"
  | "DISPLAY_NOT_CONNECTED"
  | "DISPLAY_WRITE_FAILED"
  | "DEVICE_WRITE_FAILED"
  | "RUNTIME_CHANNEL_BROKEN"
  | "IPC_PERMISSION_DENIED"
  | "TAURI_IPC_FAILED";

export type RuntimeState =
  | "starting"
  | "companion_starting"
  | "negotiating"
  | "ready_mock"
  | "ready_brltty"
  | "device_unavailable"
  | "recovering"
  | "error"
  | "stopped";

export interface RuntimeDiagnostics {
  desktopVersion: string;
  companionVersion: string;
  protocolVersion: string;
  runtimeTransport: string;
  runtimeState: RuntimeState;
  adapterRequested: string;
  adapterActive: string;
  simulationMode: boolean;
  brlapiInstalled: boolean;
  brlttyReachable: boolean;
  physicalDisplayConnected: boolean;
  cellCount: number;
  dotCount: number;
  deviceName: string;
  sidecarStatus: string;
  restartCount: number;
  maxRestarts: number;
  lastError: string | null;
  lastErrorCode: string | null;
  integrityVerified: boolean;
  sidecarPath: string;
  sidecarSha256: string;
  offlineReady: boolean;
  timestamp: number;
}

export interface BridgeEnvelope {
  protocol: "isvision-bridge";
  version: "1.0";
  type: string;
  id?: string;
  [key: string]: unknown;
}

export interface HelloAckMessage extends BridgeEnvelope {
  type: "hello_ack";
  sessionId: string;
  authRequired: boolean;
  capabilities: BridgeCapabilities;
}

export interface AuthAckMessage extends BridgeEnvelope {
  type: "auth_ack";
  status: "authenticated";
  capabilities: BridgeCapabilities;
}

export interface ErrorMessage extends BridgeEnvelope {
  type: "error";
  code: BridgeErrorCode;
  message: string;
}

export interface BridgeBrailleFrame {
  index: number;
  cellStart: number;
  masks: number[];
}

export interface BridgeDocumentBlock {
  id: string;
  type: string;
  text: string;
  sourceType?: string;
  recommendedBrailleMode?: string;
  tactileText?: string;
}

export interface SendBlockMessage extends BridgeEnvelope {
  type: "send_document_block";
  block: BridgeDocumentBlock;
}

export interface SendFrameMessage extends BridgeEnvelope {
  type: "send_braille_frame";
  sequence: number;
  frame: BridgeBrailleFrame;
}

export interface SendTextMessage extends BridgeEnvelope {
  type: "send_text";
  text: string;
}

export interface ClearDisplayMessage extends BridgeEnvelope {
  type: "clear_display";
}

export type BrailleInputEvent =
  | { type: "pan_left" | "pan_right" | "prev_block" | "next_block" }
  | { type: "route_cursor"; cellIndex: number };

export interface BrailleInputEnvelope extends BridgeEnvelope {
  type: "braille_input";
  event: BrailleInputEvent;
}

export function isBrailleInputEvent(value: unknown): value is BrailleInputEvent {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  switch (candidate.type) {
    case "pan_left":
    case "pan_right":
    case "prev_block":
    case "next_block":
      return true;
    case "route_cursor":
      return (
        typeof candidate.cellIndex === "number" &&
        Number.isInteger(candidate.cellIndex) &&
        candidate.cellIndex >= 0
      );
    default:
      return false;
  }
}
