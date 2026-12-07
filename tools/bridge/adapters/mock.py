"""Mock Output Adapter for Testing and Simulation.

Implements Phase 6 Section 17:
- Deterministic mock behavior recording frames written, text written, clear operations,
  and connection events.
- Allows complete end-to-end bridge testing without requiring physical BRLTTY or serial devices.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any
from tools.bridge.adapters.base import OutputAdapter
from tools.bridge.protocol import BridgeCapabilities, validate_braille_input_event


@dataclass
class RecordedFrame:
    index: int
    cell_start: int
    masks: tuple[int, ...]
    timestamp: float


@dataclass
class MockAdapter(OutputAdapter):
    """Deterministic in-memory mock output adapter."""

    cell_count: int = 40
    dot_count: int = 8
    device_name: str = "Mock Braille Display (40 cells)"
    is_connected: bool = False

    # Event recording for test verification
    frames_written: list[RecordedFrame] = field(default_factory=list)
    text_written: list[str] = field(default_factory=list)
    clear_count: int = 0
    connect_count: int = 0
    close_count: int = 0
    _input_queue: list[dict[str, Any]] = field(default_factory=list)

    def capabilities(self) -> BridgeCapabilities:
        return BridgeCapabilities(
            braille=True,
            tactileFrames=True,
            brltty=False,
            serial=False,
            mock=True,
            cellCount=self.cell_count,
            dotCount=self.dot_count,
            deviceName=self.device_name,
            supportsText=True,
            supportsFrames=True,
        )

    def connect(self) -> None:
        self.is_connected = True
        self.connect_count += 1

    def write_text(self, text: str) -> None:
        if not self.is_connected:
            raise RuntimeError("Cannot write text before connect()")
        self.text_written.append(text)

    def write_frame(self, index: int, cell_start: int, masks: tuple[int, ...]) -> None:
        if not self.is_connected:
            raise RuntimeError("Cannot write frame before connect()")
        self.frames_written.append(
            RecordedFrame(
                index=index,
                cell_start=cell_start,
                masks=masks,
                timestamp=time.time(),
            )
        )

    def clear(self) -> None:
        self.clear_count += 1

    def close(self) -> None:
        self.is_connected = False
        self.close_count += 1

    def inject_input(self, event: dict[str, Any]) -> None:
        """Queues a simulated BrailleInputEvent for deterministic testing."""
        validated = validate_braille_input_event(event)
        self._input_queue.append(validated)

    def read_input_event(self) -> dict[str, Any] | None:
        if not self._input_queue:
            return None
        return self._input_queue.pop(0)
