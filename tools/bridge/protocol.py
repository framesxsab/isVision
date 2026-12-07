"""isVision Local OS Companion Bridge — Protocol v1.0 Definition.

Implements Phase 6 of the isVision Production Engineering Master Instructions:
- Strict versioned protocol ("isvision-bridge", version "1.0").
- Deterministic message serialization and validation.
- Standardized error codes.
- Frame boundary and payload validation.
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from enum import Enum
from typing import Any

PROTOCOL_NAME = "isvision-bridge"
PROTOCOL_VERSION = "1.0"
MAX_MESSAGE_BYTES = 65536  # 64 KB max payload size
MAX_CELL_COUNT = 160        # Maximum braille cells on high-end desktop displays
MAX_TEXT_LENGTH = 4096      # Maximum characters per single text send


class BridgeErrorCode(str, Enum):
    """Normalized error codes for the isVision bridge."""
    COMPANION_NOT_FOUND = "COMPANION_NOT_FOUND"
    PAIRING_REQUIRED = "PAIRING_REQUIRED"
    AUTH_FAILED = "AUTH_FAILED"
    PROTOCOL_MISMATCH = "PROTOCOL_MISMATCH"
    BRLTTY_UNAVAILABLE = "BRLTTY_UNAVAILABLE"
    DEVICE_DISCONNECTED = "DEVICE_DISCONNECTED"
    UNSUPPORTED_MESSAGE = "UNSUPPORTED_MESSAGE"
    INVALID_FRAME = "INVALID_FRAME"
    PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE"
    RATE_LIMITED = "RATE_LIMITED"
    TIMEOUT = "TIMEOUT"
    INTERNAL_ERROR = "INTERNAL_ERROR"


class BridgeError(Exception):
    """Bridge protocol error carrying a normalized error code."""
    def __init__(self, code: BridgeErrorCode, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class BridgeCapabilities:
    """Capabilities reported by the companion to the browser."""
    braille: bool = True
    tactileFrames: bool = True
    brltty: bool = False
    serial: bool = False
    mock: bool = True
    cellCount: int = 40
    dotCount: int = 8
    deviceName: str = "Mock Braille Display"
    supportsText: bool = True
    supportsFrames: bool = True

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class BrailleFramePayload:
    """One braille frame payload."""
    index: int
    cell_start: int
    masks: tuple[int, ...]

    def to_dict(self) -> dict[str, Any]:
        return {
            "index": self.index,
            "cellStart": self.cell_start,
            "masks": list(self.masks),
        }


@dataclass(frozen=True)
class DocumentBlockPayload:
    """Structured AccessibleDocument block payload for tactile output."""
    id: str
    type: str
    text: str
    source_type: str = "reader"
    recommended_braille_mode: str = "g1"
    tactile_text: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "text": self.text,
            "sourceType": self.source_type,
            "recommendedBrailleMode": self.recommended_braille_mode,
            "tactileText": self.tactile_text or self.text,
        }


def parse_and_validate_message(raw: str | bytes) -> dict[str, Any]:
    """Validates message size, JSON syntax, protocol name, and version."""
    if isinstance(raw, str):
        encoded = raw.encode("utf-8")
    else:
        encoded = raw

    if len(encoded) > MAX_MESSAGE_BYTES:
        raise BridgeError(
            BridgeErrorCode.PAYLOAD_TOO_LARGE,
            f"Message size {len(encoded)} bytes exceeds limit of {MAX_MESSAGE_BYTES} bytes."
        )

    try:
        data = json.loads(encoded.decode("utf-8"))
    except Exception as exc:
        raise BridgeError(BridgeErrorCode.UNSUPPORTED_MESSAGE, "Invalid JSON payload.") from exc

    if not isinstance(data, dict):
        raise BridgeError(BridgeErrorCode.UNSUPPORTED_MESSAGE, "Payload must be a JSON object.")

    # Validate protocol header if present (required on hello, hello_ack, etc.)
    proto = data.get("protocol")
    if proto is not None and proto != PROTOCOL_NAME:
        raise BridgeError(
            BridgeErrorCode.PROTOCOL_MISMATCH,
            f"Unknown protocol '{proto}', expected '{PROTOCOL_NAME}'."
        )

    ver = data.get("version")
    if ver is not None and str(ver) != PROTOCOL_VERSION:
        raise BridgeError(
            BridgeErrorCode.PROTOCOL_MISMATCH,
            f"Unsupported protocol version '{ver}', expected '{PROTOCOL_VERSION}'."
        )

    msg_type = data.get("type")
    if not isinstance(msg_type, str) or not msg_type:
        raise BridgeError(BridgeErrorCode.UNSUPPORTED_MESSAGE, "Missing or invalid 'type' field.")

    return data


def validate_frame(frame_data: dict[str, Any]) -> BrailleFramePayload:
    """Strictly validates a tactile frame payload before passing to hardware."""
    if not isinstance(frame_data, dict):
        raise BridgeError(BridgeErrorCode.INVALID_FRAME, "Frame data must be an object.")

    index = frame_data.get("index", 0)
    if not isinstance(index, int) or index < 0:
        raise BridgeError(BridgeErrorCode.INVALID_FRAME, "Frame index must be a non-negative integer.")

    cell_start = frame_data.get("cellStart", frame_data.get("cell_start", 0))
    if not isinstance(cell_start, int) or cell_start < 0 or cell_start > MAX_CELL_COUNT:
        raise BridgeError(
            BridgeErrorCode.INVALID_FRAME,
            f"cellStart must be an integer between 0 and {MAX_CELL_COUNT}."
        )

    raw_masks = frame_data.get("masks", [])
    if not isinstance(raw_masks, list):
        raise BridgeError(BridgeErrorCode.INVALID_FRAME, "masks must be a list of integers.")

    if len(raw_masks) > MAX_CELL_COUNT:
        raise BridgeError(
            BridgeErrorCode.INVALID_FRAME,
            f"Frame exceeds maximum cell count of {MAX_CELL_COUNT}."
        )

    clean_masks: list[int] = []
    for m in raw_masks:
        if not isinstance(m, int) or m < 0 or m > 255:
            raise BridgeError(BridgeErrorCode.INVALID_FRAME, f"Dot mask {m!r} is out of byte range [0, 255].")
        clean_masks.append(m & 0xFF)

    return BrailleFramePayload(index=index, cell_start=cell_start, masks=tuple(clean_masks))


def validate_document_block(block_data: dict[str, Any]) -> DocumentBlockPayload:
    """Validates an AccessibleDocument block for tactile transmission."""
    if not isinstance(block_data, dict):
        raise BridgeError(BridgeErrorCode.UNSUPPORTED_MESSAGE, "Block data must be an object.")

    block_id = str(block_data.get("id", ""))
    block_type = str(block_data.get("type", "paragraph"))
    text = str(block_data.get("text", ""))

    if len(text) > MAX_MESSAGE_BYTES:
        raise BridgeError(BridgeErrorCode.PAYLOAD_TOO_LARGE, "Block text exceeds payload limits.")

    return DocumentBlockPayload(
        id=block_id,
        type=block_type,
        text=text,
        source_type=str(block_data.get("sourceType", "reader")),
        recommended_braille_mode=str(block_data.get("recommendedBrailleMode", "g1")),
        tactile_text=str(block_data.get("tactileText", text)),
    )


def build_error_message(code: BridgeErrorCode, message: str, req_id: str | None = None) -> dict[str, Any]:
    """Constructs a normalized error response."""
    msg: dict[str, Any] = {
        "protocol": PROTOCOL_NAME,
        "version": PROTOCOL_VERSION,
        "type": "error",
        "code": code.value,
        "message": message,
    }
    if req_id is not None:
        msg["id"] = req_id
    return msg


def build_hello_ack(
    session_id: str,
    capabilities: BridgeCapabilities,
    auth_required: bool = True,
    req_id: str | None = None
) -> dict[str, Any]:
    """Constructs a hello_ack response."""
    msg: dict[str, Any] = {
        "protocol": PROTOCOL_NAME,
        "version": PROTOCOL_VERSION,
        "type": "hello_ack",
        "sessionId": session_id,
        "authRequired": auth_required,
        "capabilities": capabilities.to_dict(),
    }
    if req_id is not None:
        msg["id"] = req_id
    return msg


def build_auth_ack(
    capabilities: BridgeCapabilities,
    status: str = "authenticated",
    req_id: str | None = None
) -> dict[str, Any]:
    """Constructs an auth_ack response."""
    msg: dict[str, Any] = {
        "protocol": PROTOCOL_NAME,
        "version": PROTOCOL_VERSION,
        "type": "auth_ack",
        "status": status,
        "capabilities": capabilities.to_dict(),
    }
    if req_id is not None:
        msg["id"] = req_id
    return msg


VALID_BRAILLE_INPUT_TYPES = frozenset(
    {"pan_left", "pan_right", "prev_block", "next_block", "route_cursor"}
)


def validate_braille_input_event(event_data: dict[str, Any]) -> dict[str, Any]:
    """Strictly validates a bidirectional BrailleInputEvent payload."""
    if not isinstance(event_data, dict):
        raise BridgeError(BridgeErrorCode.UNSUPPORTED_MESSAGE, "Input event must be an object.")

    ev_type = event_data.get("type")
    if not isinstance(ev_type, str) or ev_type not in VALID_BRAILLE_INPUT_TYPES:
        raise BridgeError(
            BridgeErrorCode.UNSUPPORTED_MESSAGE,
            f"Unsupported braille input event type '{ev_type}'.",
        )

    if ev_type == "route_cursor":
        cell_index = event_data.get("cellIndex", event_data.get("cell_index"))
        if not isinstance(cell_index, int) or isinstance(cell_index, bool) or cell_index < 0:
            raise BridgeError(
                BridgeErrorCode.UNSUPPORTED_MESSAGE,
                "route_cursor requires a non-negative integer cellIndex.",
            )
        return {"type": "route_cursor", "cellIndex": cell_index}

    return {"type": ev_type}


def build_braille_input_message(event_data: dict[str, Any]) -> dict[str, Any]:
    """Constructs a validated braille_input envelope for WebSocket / stdio relay."""
    validated = validate_braille_input_event(event_data)
    return {
        "protocol": PROTOCOL_NAME,
        "version": PROTOCOL_VERSION,
        "type": "braille_input",
        "event": validated,
    }
