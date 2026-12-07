/**
 * Pure controller mapping incoming physical/simulated `BrailleInputEvent`s
 * onto `AccessibleDocument` blocks and a sliding 40/80-cell braille window.
 */

import type { BrailleInputEvent } from "@/core/bridge/bridgeTypes";
import type { AccessibleBlock } from "@/core/document/AccessibleDocument";

export interface BrailleWindowState {
  blockIndex: number;
  windowOffset: number;
  cellWidth: number;
  cursorOffset: number;
}

export interface BrailleInputTransition {
  nextState: BrailleWindowState;
  activeTextWindow: string;
  blockChanged: boolean;
}

function getBlockDisplayText(block: AccessibleBlock | undefined): string {
  return block?.text ?? "";
}

export function applyBrailleInputEvent({
  event,
  blocks,
  state,
}: {
  event: BrailleInputEvent;
  blocks: readonly AccessibleBlock[];
  state: BrailleWindowState;
}): BrailleInputTransition {
  const cellWidth = state.cellWidth > 0 ? state.cellWidth : 40;
  if (blocks.length === 0) {
    return {
      nextState: { blockIndex: 0, windowOffset: 0, cellWidth, cursorOffset: 0 },
      activeTextWindow: "",
      blockChanged: false,
    };
  }

  let blockIndex = Math.max(0, Math.min(blocks.length - 1, state.blockIndex));
  let windowOffset = Math.max(0, state.windowOffset);
  let cursorOffset = Math.max(0, state.cursorOffset);
  let blockChanged = false;

  if (event.type === "next_block") {
    if (blockIndex < blocks.length - 1) {
      blockIndex += 1;
      blockChanged = true;
    }
    windowOffset = 0;
    cursorOffset = 0;
  } else if (event.type === "prev_block") {
    if (blockIndex > 0) {
      blockIndex -= 1;
      blockChanged = true;
    }
    windowOffset = 0;
    cursorOffset = 0;
  } else if (event.type === "pan_right") {
    const currentText = getBlockDisplayText(blocks[blockIndex]);
    const nextOffset = windowOffset + cellWidth;
    if (nextOffset < currentText.length) {
      windowOffset = nextOffset;
      cursorOffset = windowOffset;
    } else if (blockIndex < blocks.length - 1) {
      blockIndex += 1;
      blockChanged = true;
      windowOffset = 0;
      cursorOffset = 0;
    }
  } else if (event.type === "pan_left") {
    if (windowOffset > 0) {
      windowOffset = Math.max(0, windowOffset - cellWidth);
      cursorOffset = windowOffset;
    } else if (blockIndex > 0) {
      blockIndex -= 1;
      blockChanged = true;
      const prevText = getBlockDisplayText(blocks[blockIndex]);
      if (prevText.length <= cellWidth) {
        windowOffset = 0;
      } else {
        windowOffset = Math.floor((prevText.length - 1) / cellWidth) * cellWidth;
      }
      cursorOffset = windowOffset;
    }
  } else if (event.type === "route_cursor") {
    const currentText = getBlockDisplayText(blocks[blockIndex]);
    const targetOffset = windowOffset + Math.max(0, event.cellIndex);
    cursorOffset = Math.min(currentText.length, targetOffset);
  }

  const finalText = getBlockDisplayText(blocks[blockIndex]);
  const activeTextWindow = finalText.slice(windowOffset, windowOffset + cellWidth);

  return {
    nextState: {
      blockIndex,
      windowOffset,
      cellWidth,
      cursorOffset,
    },
    activeTextWindow,
    blockChanged,
  };
}
