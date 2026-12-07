import { describe, expect, it, vi } from "vitest";
import { createAccessibleDocument } from "../../core/document/AccessibleDocument";
import {
  TauriBridgeTransport,
  WebSocketBridgeTransport,
} from "../../core/bridge/transport";
import { bridgeClient } from "../../core/bridge/bridgeClient";
import { applyBrailleInputEvent } from "./brailleInputController";

const SAMPLE_DOC = createAccessibleDocument(
  { title: "Braille Input Test", sourceType: "reader" },
  [
    {
      id: "b1",
      type: "paragraph",
      text: "0123456789012345678901234567890123456789ABCDEFGHIJ", // 50 chars
    },
    {
      id: "b2",
      type: "paragraph",
      text: "Second block content here.",
    },
  ]
);

describe("brailleInputController", () => {
  it("pans right and left across 40-cell windows and rolls over between blocks", () => {
    const start = {
      blockIndex: 0,
      windowOffset: 0,
      cellWidth: 40,
      cursorOffset: 0,
    };

    // Pan right within block 0 (0 -> 40)
    const r1 = applyBrailleInputEvent({
      event: { type: "pan_right" },
      blocks: SAMPLE_DOC.blocks,
      state: start,
    });
    expect(r1.blockChanged).toBe(false);
    expect(r1.nextState.blockIndex).toBe(0);
    expect(r1.nextState.windowOffset).toBe(40);
    expect(r1.activeTextWindow).toBe("ABCDEFGHIJ");

    // Pan right past end of block 0 -> rolls over to block 1
    const r2 = applyBrailleInputEvent({
      event: { type: "pan_right" },
      blocks: SAMPLE_DOC.blocks,
      state: r1.nextState,
    });
    expect(r2.blockChanged).toBe(true);
    expect(r2.nextState.blockIndex).toBe(1);
    expect(r2.nextState.windowOffset).toBe(0);
    expect(r2.activeTextWindow).toBe("Second block content here.");

    // Pan left from start of block 1 -> rolls back to last window of block 0 (offset 40)
    const l1 = applyBrailleInputEvent({
      event: { type: "pan_left" },
      blocks: SAMPLE_DOC.blocks,
      state: r2.nextState,
    });
    expect(l1.blockChanged).toBe(true);
    expect(l1.nextState.blockIndex).toBe(0);
    expect(l1.nextState.windowOffset).toBe(40);
    expect(l1.activeTextWindow).toBe("ABCDEFGHIJ");
  });

  it("handles next_block, prev_block, and route_cursor accurately", () => {
    const start = {
      blockIndex: 0,
      windowOffset: 40,
      cellWidth: 40,
      cursorOffset: 40,
    };

    const routed = applyBrailleInputEvent({
      event: { type: "route_cursor", cellIndex: 5 },
      blocks: SAMPLE_DOC.blocks,
      state: start,
    });
    expect(routed.nextState.cursorOffset).toBe(45);

    const next = applyBrailleInputEvent({
      event: { type: "next_block" },
      blocks: SAMPLE_DOC.blocks,
      state: routed.nextState,
    });
    expect(next.blockChanged).toBe(true);
    expect(next.nextState.blockIndex).toBe(1);
    expect(next.nextState.windowOffset).toBe(0);

    const prev = applyBrailleInputEvent({
      event: { type: "prev_block" },
      blocks: SAMPLE_DOC.blocks,
      state: next.nextState,
    });
    expect(prev.blockChanged).toBe(true);
    expect(prev.nextState.blockIndex).toBe(0);
    expect(prev.nextState.windowOffset).toBe(0);
  });
});

describe("BridgeTransport & BridgeClient onInput dispatch", () => {
  it("dispatches simulated and transport BrailleInputEvents through WebSocketBridgeTransport and TauriBridgeTransport", () => {
    const wsTransport = new WebSocketBridgeTransport();
    const wsHandler = vi.fn();
    const unsubWs = wsTransport.onInput(wsHandler);

    wsTransport.emitInput({ type: "pan_right" });
    wsTransport.emitInput({ type: "route_cursor", cellIndex: 7 });
    expect(wsHandler).toHaveBeenCalledTimes(2);
    expect(wsHandler).toHaveBeenNthCalledWith(1, { type: "pan_right" });
    expect(wsHandler).toHaveBeenNthCalledWith(2, { type: "route_cursor", cellIndex: 7 });
    unsubWs();

    const tauriTransport = new TauriBridgeTransport();
    bridgeClient.setTransport(tauriTransport);
    const clientHandler = vi.fn();
    const unsubClient = bridgeClient.onInput(clientHandler);

    bridgeClient.emitSimulatedInput({ type: "next_block" });
    expect(clientHandler).toHaveBeenCalledWith({ type: "next_block" });

    unsubClient();
    bridgeClient.setTransport(null);
  });
});
