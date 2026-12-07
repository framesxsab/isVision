/**
 * Bridge Protocol — Message builders and serialization helpers.
 *
 * Implements Phase 6 Sections 5 & 6 of isVision Production Engineering.
 */

import type {
  BridgeEnvelope,
  BridgeBrailleFrame,
  BridgeDocumentBlock,
  SendBlockMessage,
  SendFrameMessage,
  SendTextMessage,
  ClearDisplayMessage,
} from "./bridgeTypes";

export const PROTOCOL_NAME = "isvision-bridge" as const;
export const PROTOCOL_VERSION = "1.0" as const;

let msgCounter = 0;
function nextId(prefix = "req"): string {
  msgCounter += 1;
  return `${prefix}-${Date.now()}-${msgCounter}`;
}

export function buildHello(client = "isvision-pwa"): BridgeEnvelope {
  return {
    protocol: PROTOCOL_NAME,
    version: PROTOCOL_VERSION,
    type: "hello",
    client,
    id: nextId("hello"),
  };
}

export function buildAuthenticate(sessionId: string, token: string): BridgeEnvelope {
  return {
    protocol: PROTOCOL_NAME,
    version: PROTOCOL_VERSION,
    type: "authenticate",
    sessionId,
    token: token.trim(),
    id: nextId("auth"),
  };
}

export function buildSendFrame(frame: BridgeBrailleFrame, sequence: number): SendFrameMessage {
  return {
    protocol: PROTOCOL_NAME,
    version: PROTOCOL_VERSION,
    type: "send_braille_frame",
    sequence,
    frame: {
      index: frame.index,
      cellStart: frame.cellStart,
      masks: frame.masks,
    },
    id: nextId("frame"),
  };
}

export function buildSendBlock(block: BridgeDocumentBlock): SendBlockMessage {
  return {
    protocol: PROTOCOL_NAME,
    version: PROTOCOL_VERSION,
    type: "send_document_block",
    block: {
      id: block.id,
      type: block.type,
      text: block.text,
      sourceType: block.sourceType ?? "reader",
      recommendedBrailleMode: block.recommendedBrailleMode ?? "g1",
      tactileText: block.tactileText ?? block.text,
    },
    id: nextId("block"),
  };
}

export function buildSendText(text: string): SendTextMessage {
  return {
    protocol: PROTOCOL_NAME,
    version: PROTOCOL_VERSION,
    type: "send_text",
    text,
    id: nextId("text"),
  };
}

export function buildClearDisplay(): ClearDisplayMessage {
  return {
    protocol: PROTOCOL_NAME,
    version: PROTOCOL_VERSION,
    type: "clear_display",
    id: nextId("clear"),
  };
}

export function buildPing(): BridgeEnvelope {
  return {
    protocol: PROTOCOL_NAME,
    version: PROTOCOL_VERSION,
    type: "ping",
    id: nextId("ping"),
  };
}
