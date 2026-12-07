"""Base Output Adapter Interface for isVision Bridge.

Implements Phase 6 Section 18:
Single unified interface for all bridge output devices (Mock, BRLTTY, Serial).
Separates transport/protocol concerns from device-specific I/O.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from tools.bridge.protocol import BridgeCapabilities


class OutputAdapter(ABC):
    """Abstract base class for tactile and braille output adapters."""

    @abstractmethod
    def capabilities(self) -> BridgeCapabilities:
        """Returns the capabilities of this output device."""
        raise NotImplementedError

    @abstractmethod
    def connect(self) -> None:
        """Establishes connection to the underlying device or daemon."""
        raise NotImplementedError

    @abstractmethod
    def write_text(self, text: str) -> None:
        """Outputs plain or translated braille text to the device."""
        raise NotImplementedError

    @abstractmethod
    def write_frame(self, index: int, cell_start: int, masks: tuple[int, ...]) -> None:
        """Outputs tactile dot masks starting at a specified cell index."""
        raise NotImplementedError

    @abstractmethod
    def clear(self) -> None:
        """Clears all cells/pins on the display."""
        raise NotImplementedError

    @abstractmethod
    def close(self) -> None:
        """Releases the device connection cleanly."""
        raise NotImplementedError

    def read_input_event(self) -> dict[str, Any] | None:
        """Non-blocking poll for an inbound tactile key / routing event."""
        return None
