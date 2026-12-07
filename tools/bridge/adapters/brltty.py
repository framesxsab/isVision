"""BRLTTY / BrlAPI Output Adapter for isVision Bridge.

Implements Phase 6 Section 16:
- Communicates with a local running BRLTTY daemon via BrlAPI Python bindings.
- Bridges canonical braille dot frames directly to physical refreshable braille displays.
- Gracefully handles missing bindings or unreachable daemons.
"""

from __future__ import annotations

import sys
from typing import Any

from tools.bridge.adapters.base import OutputAdapter
from tools.bridge.protocol import BridgeCapabilities, BridgeError, BridgeErrorCode

# Standard BrlAPI command constants (BrlAPI 0.8+ key encoding: command | arg)
BRLAPI_KEY_TYPE_CMD = 0x20000000
BRLAPI_KEY_CMD_BLK_MASK = 0x1FFF0000
BRLAPI_KEY_CMD_ARG_MASK = 0x0000FFFF
BRLAPI_KEY_CMD_LNUP = 1
BRLAPI_KEY_CMD_LNDN = 2
BRLAPI_KEY_CMD_FWINLT = 7
BRLAPI_KEY_CMD_FWINRT = 8
BRLAPI_KEY_CMD_ROUTE = BRLAPI_KEY_TYPE_CMD | (1 << 16)


def map_brlapi_key_command(
    key_code: int,
    brlapi_mod: Any | None = None,
) -> dict[str, Any] | None:
    """Map a raw BrlAPI key code into a normalized BrailleInputEvent dict."""
    if not isinstance(key_code, int) or isinstance(key_code, bool):
        return None

    if brlapi_mod is not None and hasattr(brlapi_mod, "KEY_CMD_FWINLT"):
        cmd_lnup = int(getattr(brlapi_mod, "KEY_CMD_LNUP", BRLAPI_KEY_CMD_LNUP))
        cmd_lndn = int(getattr(brlapi_mod, "KEY_CMD_LNDN", BRLAPI_KEY_CMD_LNDN))
        cmd_fwinlt = int(getattr(brlapi_mod, "KEY_CMD_FWINLT", BRLAPI_KEY_CMD_FWINLT))
        cmd_fwinrt = int(getattr(brlapi_mod, "KEY_CMD_FWINRT", BRLAPI_KEY_CMD_FWINRT))
        cmd_route = int(getattr(brlapi_mod, "KEY_CMD_ROUTE", BRLAPI_KEY_CMD_ROUTE))
        arg_mask = int(getattr(brlapi_mod, "KEY_FLG_ARG_MASK", BRLAPI_KEY_CMD_ARG_MASK))
    else:
        cmd_lnup = BRLAPI_KEY_CMD_LNUP
        cmd_lndn = BRLAPI_KEY_CMD_LNDN
        cmd_fwinlt = BRLAPI_KEY_CMD_FWINLT
        cmd_fwinrt = BRLAPI_KEY_CMD_FWINRT
        cmd_route = BRLAPI_KEY_CMD_ROUTE
        arg_mask = BRLAPI_KEY_CMD_ARG_MASK

    base_cmd = key_code & ~arg_mask
    if base_cmd == cmd_fwinlt or key_code == cmd_fwinlt:
        return {"type": "pan_left"}
    if base_cmd == cmd_fwinrt or key_code == cmd_fwinrt:
        return {"type": "pan_right"}
    if base_cmd == cmd_lnup or key_code == cmd_lnup:
        return {"type": "prev_block"}
    if base_cmd == cmd_lndn or key_code == cmd_lndn:
        return {"type": "next_block"}
    if base_cmd == (cmd_route & ~arg_mask):
        cell_index = int(key_code & arg_mask)
        return {"type": "route_cursor", "cellIndex": cell_index}

    return None


class BrlttyAdapter(OutputAdapter):
    """Output adapter communicating with BRLTTY via BrlAPI."""

    def __init__(self) -> None:
        self._connection: Any = None
        self._cell_count: int = 40
        self._dot_count: int = 8
        self._is_connected: bool = False

    def capabilities(self) -> BridgeCapabilities:
        return BridgeCapabilities(
            braille=True,
            tactileFrames=True,
            brltty=True,
            serial=False,
            mock=False,
            cellCount=self._cell_count,
            dotCount=self._dot_count,
            deviceName="BRLTTY Display via BrlAPI",
            supportsText=True,
            supportsFrames=True,
        )

    def connect(self) -> None:
        try:
            import brlapi  # type: ignore[import-not-found]
        except ImportError as exc:
            raise BridgeError(
                BridgeErrorCode.BRLTTY_UNAVAILABLE,
                "BRLTTY Python bindings (brlapi) are not installed."
            ) from exc

        try:
            self._connection = brlapi.Connection()
            self._connection.enterTtyMode()
            size = self._connection.displaySize
            if size and len(size) >= 1 and size[0] > 0:
                self._cell_count = int(size[0])
            self._is_connected = True
        except Exception as exc:
            if self._connection is not None:
                try:
                    self._connection.leaveTtyMode()
                except Exception:
                    pass
                self._connection = None
            self._is_connected = False
            raise BridgeError(
                BridgeErrorCode.BRLTTY_UNAVAILABLE,
                f"Could not connect to BRLTTY daemon: {exc}"
            ) from exc

    def write_text(self, text: str) -> None:
        if not self._is_connected or self._connection is None:
            raise BridgeError(BridgeErrorCode.DEVICE_DISCONNECTED, "BRLTTY is not connected.")
        # Translate characters to 8-dot masks (offset 0x2800 if unicode braille or ascii)
        cells = bytearray(self._cell_count)
        for i, char in enumerate(text[: self._cell_count]):
            code = ord(char)
            if 0x2800 <= code <= 0x28FF:
                cells[i] = (code - 0x2800) & 0xFF
            else:
                # ASCII direct fallback
                cells[i] = code & 0xFF
        self._connection.writeDots(bytes(cells))

    def write_frame(self, index: int, cell_start: int, masks: tuple[int, ...]) -> None:
        if not self._is_connected or self._connection is None:
            raise BridgeError(BridgeErrorCode.DEVICE_DISCONNECTED, "BRLTTY is not connected.")

        cells = bytearray(self._cell_count)
        for offset, mask in enumerate(masks):
            c_idx = cell_start + offset
            if 0 <= c_idx < self._cell_count:
                cells[c_idx] = mask & 0xFF

        self._connection.writeDots(bytes(cells))

    def clear(self) -> None:
        if self._is_connected and self._connection is not None:
            try:
                self._connection.writeDots(bytes(self._cell_count))
            except Exception:
                pass

    def close(self) -> None:
        if self._connection is not None:
            try:
                self._connection.leaveTtyMode()
            except Exception:
                pass
            finally:
                self._connection = None
                self._is_connected = False

    def read_input_event(self) -> dict[str, Any] | None:
        if not self._is_connected or self._connection is None:
            return None
        try:
            key = self._connection.readKey(False)
        except Exception:
            return None
        if key is None:
            return None
        try:
            import brlapi  # type: ignore[import-not-found]
        except ImportError:
            brlapi = None
        return map_brlapi_key_command(int(key), brlapi)
