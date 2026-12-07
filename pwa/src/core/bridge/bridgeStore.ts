/**
 * Bridge Store — Global reactive state management for the local OS companion bridge.
 *
 * Implements Phase 6 Section 10:
 * Single canonical state model for bridge connection and hardware status.
 */

import { create } from "zustand";
import type { BridgeState, BridgeCapabilities, BridgeErrorCode } from "./bridgeTypes";

interface BridgeStoreState {
  state: BridgeState;
  capabilities: BridgeCapabilities | null;
  sessionId: string | null;
  pairingToken: string;
  errorMessage: string | null;
  errorCode: BridgeErrorCode | null;
  reconnectAttempts: number;
  lastSentBlockId: string | null;

  setState: (state: BridgeState) => void;
  setCapabilities: (caps: BridgeCapabilities | null) => void;
  setSessionId: (id: string | null) => void;
  setPairingToken: (token: string) => void;
  setError: (code: BridgeErrorCode | null, message: string | null) => void;
  setReconnectAttempts: (attempts: number) => void;
  setLastSentBlockId: (id: string | null) => void;
  reset: () => void;
}

export const useBridgeStore = create<BridgeStoreState>((set) => ({
  state: "disabled",
  capabilities: null,
  sessionId: null,
  pairingToken: "",
  errorMessage: null,
  errorCode: null,
  reconnectAttempts: 0,
  lastSentBlockId: null,

  setState: (state) => set({ state }),
  setCapabilities: (capabilities) => set({ capabilities }),
  setSessionId: (sessionId) => set({ sessionId }),
  setPairingToken: (pairingToken) => set({ pairingToken }),
  setError: (errorCode, errorMessage) => set({ errorCode, errorMessage }),
  setReconnectAttempts: (reconnectAttempts) => set({ reconnectAttempts }),
  setLastSentBlockId: (lastSentBlockId) => set({ lastSentBlockId }),
  reset: () =>
    set({
      state: "disabled",
      capabilities: null,
      sessionId: null,
      pairingToken: "",
      errorMessage: null,
      errorCode: null,
      reconnectAttempts: 0,
      lastSentBlockId: null,
    }),
}));
