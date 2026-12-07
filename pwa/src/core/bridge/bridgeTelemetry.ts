/**
 * Bridge Telemetry — Privacy-safe metrics for the local companion bridge.
 *
 * Implements Phase 6 Section 43:
 * Strict privacy minimization: zero logging of document text, braille cells,
 * code, math, user text, or pairing tokens.
 */

import type { BridgeState, BridgeErrorCode } from "./bridgeTypes";

export interface BridgeTelemetryEvent {
  state: BridgeState;
  adapterType?: string;
  connectDurationMs?: number;
  sendDurationMs?: number;
  errorClass?: BridgeErrorCode | string;
  reconnectCount?: number;
  cellCount?: number;
  timestamp: number;
}

const telemetryEvents: BridgeTelemetryEvent[] = [];

export function recordBridgeTelemetry(event: Omit<BridgeTelemetryEvent, "timestamp">): void {
  telemetryEvents.push({
    ...event,
    timestamp: Date.now(),
  });
  if (telemetryEvents.length > 100) {
    telemetryEvents.shift();
  }
}

export function getBridgeTelemetrySnapshot(): readonly BridgeTelemetryEvent[] {
  return telemetryEvents;
}

export function clearBridgeTelemetry(): void {
  telemetryEvents.length = 0;
}
