"""Integration and unit tests for the isVision Companion stdio private transport.

Implements Phase 10 Section 23:
- stdio hello
- version negotiation
- capabilities
- send text
- send document block
- send frame
- clear
- malformed JSON
- oversized payload
- unknown operation
- clean EOF
- shutdown / disconnect
- content-safe stderr
"""

import json
import subprocess
import sys
import unittest

from tools.bridge.adapters.mock import MockAdapter
from tools.bridge.auth import SessionAuthenticator
from tools.bridge.protocol import PROTOCOL_NAME, PROTOCOL_VERSION
from tools.bridge.server import COMPANION_VERSION, StdioBridgeServer, dispatch_bridge_message


class StdioBridgeDirectUnitTests(unittest.TestCase):
    """Direct in-memory unit tests for dispatch_bridge_message and StdioBridgeServer."""

    def setUp(self):
        self.mock_adapter = MockAdapter(cell_count=40)
        self.mock_adapter.connect()
        self.authenticator = SessionAuthenticator(active_token="test-secret-123", require_auth=True)
        self.last_seq = {}

    def test_hello_and_version_negotiation(self):
        msg = {
            "id": "h-1",
            "type": "hello",
            "protocol": PROTOCOL_NAME,
            "version": PROTOCOL_VERSION,
            "desktopVersion": "0.3.0",
        }
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message=json.dumps(msg),
            last_frame_sequence=self.last_seq,
            adapter_name="mock",
            brlapi_available=False,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "hello_ack")
        self.assertEqual(res["protocol"], "isvision-bridge")
        self.assertEqual(res["version"], "1.0")
        self.assertEqual(res["companionVersion"], COMPANION_VERSION)
        self.assertEqual(res["desktopVersion"], "0.3.0")
        self.assertFalse(res["authRequired"])
        self.assertTrue(res["simulationMode"])
        self.assertEqual(res["capabilities"]["cellCount"], 40)

    def test_get_capabilities(self):
        # Pre-authenticate
        self.authenticator.authenticate_session("desktop-stdio-session", "test-secret-123")
        msg = {"id": "c-1", "type": "get_capabilities"}
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message=json.dumps(msg),
            last_frame_sequence=self.last_seq,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "capabilities")
        self.assertEqual(res["capabilities"]["cellCount"], 40)
        self.assertTrue(res["capabilities"]["mock"])

    def test_send_document_block(self):
        self.authenticator.authenticate_session("desktop-stdio-session", "test-secret-123")
        block = {
            "id": "block-test-42",
            "type": "code",
            "text": "def test(): pass",
            "tactileText": "⠙⠑⠋⠀⠞⠑⠎⠞",
        }
        msg = {"id": "b-1", "type": "send_document_block", "block": block}
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message=json.dumps(msg),
            last_frame_sequence=self.last_seq,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "block_ack")
        self.assertEqual(res["blockId"], "block-test-42")
        self.assertEqual(self.mock_adapter.text_written[-1], "⠙⠑⠋⠀⠞⠑⠎⠞")

    def test_send_braille_frame(self):
        self.authenticator.authenticate_session("desktop-stdio-session", "test-secret-123")
        frame = {
            "index": 1,
            "cellStart": 0,
            "masks": [1, 2, 4, 8],
        }
        msg = {"id": "f-1", "type": "send_braille_frame", "frame": frame, "sequence": 1}
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message=json.dumps(msg),
            last_frame_sequence=self.last_seq,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "frame_ack")
        self.assertEqual(res["index"], 1)
        self.assertEqual(len(self.mock_adapter.frames_written), 1)

    def test_clear_display(self):
        self.authenticator.authenticate_session("desktop-stdio-session", "test-secret-123")
        msg = {"id": "clr-1", "type": "clear_display"}
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message=json.dumps(msg),
            last_frame_sequence=self.last_seq,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "clear_ack")
        self.assertEqual(self.mock_adapter.clear_count, 1)

    def test_device_status_query(self):
        self.authenticator.authenticate_session("desktop-stdio-session", "test-secret-123")
        msg = {"id": "s-1", "type": "get_device_status"}
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message=json.dumps(msg),
            last_frame_sequence=self.last_seq,
            adapter_name="mock",
            brlapi_available=False,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "device_status")
        self.assertTrue(res["status"]["bridgeReady"])
        self.assertEqual(res["status"]["adapter"], "mock")
        self.assertTrue(res["status"]["simulationMode"])
        self.assertFalse(res["status"]["brlapiInstalled"])

    def test_malformed_json(self):
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message="not a valid json string {{{",
            last_frame_sequence=self.last_seq,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "error")
        self.assertEqual(res["code"], "UNSUPPORTED_MESSAGE")

    def test_oversized_payload(self):
        huge_text = "x" * 70000
        msg = {"id": "big-1", "type": "send_text", "text": huge_text}
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message=json.dumps(msg),
            last_frame_sequence=self.last_seq,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "error")
        self.assertEqual(res["code"], "PAYLOAD_TOO_LARGE")

    def test_unknown_operation(self):
        self.authenticator.authenticate_session("desktop-stdio-session", "test-secret-123")
        msg = {"id": "unk-1", "type": "warp_drive_engage"}
        res = dispatch_bridge_message(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            session_id="desktop-stdio-session",
            raw_message=json.dumps(msg),
            last_frame_sequence=self.last_seq,
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["type"], "error")
        self.assertEqual(res["code"], "UNSUPPORTED_MESSAGE")


class StdioSubprocessEndToEndTests(unittest.TestCase):
    """End-to-end integration tests spawning the companion with --transport stdio."""

    def _spawn_companion(self, adapter="mock"):
        return subprocess.Popen(
            [sys.executable, "tools/bridge/server.py", "--transport", "stdio", "--adapter", adapter],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

    def test_stdio_e2e_pipeline_and_content_safe_stderr(self):
        proc = self._spawn_companion()
        secret_document = "CONFIDENTIAL_TOP_SECRET_MEDICAL_NOTES_PATIENT_XYZ"

        commands = [
            {"id": "1", "type": "hello", "protocol": PROTOCOL_NAME, "version": PROTOCOL_VERSION, "desktopVersion": "0.3.0"},
            {"id": "2", "type": "get_capabilities"},
            {"id": "3", "type": "send_document_block", "block": {"id": "sec-1", "type": "paragraph", "text": secret_document}},
            {"id": "4", "type": "send_braille_frame", "frame": {"index": 0, "cellStart": 0, "masks": [1, 3, 7]}},
            {"id": "5", "type": "clear_display"},
            {"id": "6", "type": "status"},
            {"id": "7", "type": "disconnect"},
        ]

        payload = "\n".join(json.dumps(c) for c in commands) + "\n"
        stdout_raw, stderr_raw = proc.communicate(input=payload, timeout=10)
        self.assertEqual(proc.returncode, 0)

        lines = [line.strip() for line in stdout_raw.strip().splitlines() if line.strip()]
        self.assertEqual(len(lines), 7)

        responses = [json.loads(line) for line in lines]
        self.assertEqual(responses[0]["type"], "hello_ack")
        self.assertEqual(responses[0]["companionVersion"], COMPANION_VERSION)
        self.assertEqual(responses[0]["desktopVersion"], "0.3.0")
        self.assertFalse(responses[0]["authRequired"])

        self.assertEqual(responses[1]["type"], "capabilities")
        self.assertEqual(responses[2]["type"], "block_ack")
        self.assertEqual(responses[3]["type"], "frame_ack")
        self.assertEqual(responses[4]["type"], "clear_ack")
        self.assertEqual(responses[5]["type"], "device_status")
        self.assertEqual(responses[6]["type"], "disconnected")

        # Verify content safety on stderr (Section 18 & 44)
        # Secret document content and pairing tokens must NEVER leak to stderr or stdout
        self.assertNotIn(secret_document, stderr_raw)
        self.assertNotIn("token", stderr_raw.lower())

    def test_clean_eof_shutdown(self):
        """Closing stdin cleanly triggers adapter cleanup and zero orphan process."""
        proc = self._spawn_companion()
        # Send hello then close stdin
        proc.stdin.write(json.dumps({"id": "1", "type": "hello", "protocol": PROTOCOL_NAME, "version": PROTOCOL_VERSION}) + "\n")
        proc.stdin.flush()
        first_line = proc.stdout.readline()
        ack = json.loads(first_line)
        self.assertEqual(ack["type"], "hello_ack")

        # Close stdin (simulate parent process termination / pipe break)
        proc.stdin.close()
        proc.wait(timeout=5)
        self.assertEqual(proc.returncode, 0)
        proc.stdout.close()
        proc.stderr.close()


if __name__ == "__main__":
    unittest.main()
