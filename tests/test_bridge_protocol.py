"""Unit tests for the isVision bridge protocol schema and validation."""

import unittest
from tools.bridge.protocol import (
    MAX_CELL_COUNT,
    MAX_MESSAGE_BYTES,
    PROTOCOL_NAME,
    PROTOCOL_VERSION,
    BrailleFramePayload,
    BridgeCapabilities,
    BridgeError,
    BridgeErrorCode,
    DocumentBlockPayload,
    build_auth_ack,
    build_error_message,
    build_hello_ack,
    parse_and_validate_message,
    validate_document_block,
    validate_frame,
)


class BridgeProtocolTests(unittest.TestCase):
    def test_parse_valid_hello_message(self):
        raw = '{"protocol": "isvision-bridge", "version": "1.0", "type": "hello", "id": "req-1"}'
        parsed = parse_and_validate_message(raw)
        self.assertEqual(parsed["protocol"], PROTOCOL_NAME)
        self.assertEqual(parsed["version"], PROTOCOL_VERSION)
        self.assertEqual(parsed["type"], "hello")
        self.assertEqual(parsed["id"], "req-1")

    def test_rejects_payload_exceeding_max_bytes(self):
        oversized = "a" * (MAX_MESSAGE_BYTES + 10)
        with self.assertRaises(BridgeError) as ctx:
            parse_and_validate_message(oversized)
        self.assertEqual(ctx.exception.code, BridgeErrorCode.PAYLOAD_TOO_LARGE)

    def test_rejects_invalid_json(self):
        with self.assertRaises(BridgeError) as ctx:
            parse_and_validate_message("not valid json {")
        self.assertEqual(ctx.exception.code, BridgeErrorCode.UNSUPPORTED_MESSAGE)

    def test_rejects_protocol_mismatch(self):
        raw = '{"protocol": "alien-bridge", "version": "1.0", "type": "hello"}'
        with self.assertRaises(BridgeError) as ctx:
            parse_and_validate_message(raw)
        self.assertEqual(ctx.exception.code, BridgeErrorCode.PROTOCOL_MISMATCH)

    def test_rejects_version_mismatch(self):
        raw = '{"protocol": "isvision-bridge", "version": "99.0", "type": "hello"}'
        with self.assertRaises(BridgeError) as ctx:
            parse_and_validate_message(raw)
        self.assertEqual(ctx.exception.code, BridgeErrorCode.PROTOCOL_MISMATCH)

    def test_rejects_missing_type(self):
        raw = '{"protocol": "isvision-bridge", "version": "1.0"}'
        with self.assertRaises(BridgeError) as ctx:
            parse_and_validate_message(raw)
        self.assertEqual(ctx.exception.code, BridgeErrorCode.UNSUPPORTED_MESSAGE)

    def test_validate_frame_valid(self):
        data = {"index": 2, "cellStart": 0, "masks": [1, 3, 9, 27]}
        frame = validate_frame(data)
        self.assertIsInstance(frame, BrailleFramePayload)
        self.assertEqual(frame.index, 2)
        self.assertEqual(frame.cell_start, 0)
        self.assertEqual(frame.masks, (1, 3, 9, 27))

    def test_validate_frame_rejects_out_of_range_mask(self):
        data = {"index": 0, "cellStart": 0, "masks": [1, 300]}
        with self.assertRaises(BridgeError) as ctx:
            validate_frame(data)
        self.assertEqual(ctx.exception.code, BridgeErrorCode.INVALID_FRAME)

    def test_validate_frame_rejects_excessive_cell_count(self):
        data = {"index": 0, "cellStart": 0, "masks": [1] * (MAX_CELL_COUNT + 10)}
        with self.assertRaises(BridgeError) as ctx:
            validate_frame(data)
        self.assertEqual(ctx.exception.code, BridgeErrorCode.INVALID_FRAME)

    def test_validate_document_block_valid(self):
        data = {
            "id": "block-1",
            "type": "code",
            "text": "print('hello')",
            "sourceType": "reader",
            "recommendedBrailleMode": "g1",
            "tactileText": "print('hello')",
        }
        block = validate_document_block(data)
        self.assertIsInstance(block, DocumentBlockPayload)
        self.assertEqual(block.id, "block-1")
        self.assertEqual(block.type, "code")
        self.assertEqual(block.recommended_braille_mode, "g1")

    def test_build_hello_ack(self):
        caps = BridgeCapabilities(cellCount=40)
        msg = build_hello_ack("sess-123", caps, auth_required=True, req_id="r1")
        self.assertEqual(msg["type"], "hello_ack")
        self.assertEqual(msg["sessionId"], "sess-123")
        self.assertTrue(msg["authRequired"])
        self.assertEqual(msg["capabilities"]["cellCount"], 40)
        self.assertEqual(msg["id"], "r1")

    def test_build_error_message(self):
        err = build_error_message(BridgeErrorCode.AUTH_FAILED, "Bad token", req_id="r2")
        self.assertEqual(err["type"], "error")
        self.assertEqual(err["code"], "AUTH_FAILED")
        self.assertEqual(err["message"], "Bad token")
        self.assertEqual(err["id"], "r2")


if __name__ == "__main__":
    unittest.main()
