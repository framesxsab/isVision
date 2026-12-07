"""isVision Local OS Companion Bridge Package."""

from tools.bridge.protocol import (
    PROTOCOL_NAME,
    PROTOCOL_VERSION,
    BridgeCapabilities,
    BridgeError,
    BridgeErrorCode,
    parse_and_validate_message,
    validate_document_block,
    validate_frame,
)

__all__ = [
    "PROTOCOL_NAME",
    "PROTOCOL_VERSION",
    "BridgeCapabilities",
    "BridgeError",
    "BridgeErrorCode",
    "parse_and_validate_message",
    "validate_document_block",
    "validate_frame",
]
