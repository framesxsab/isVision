"""Integration tests for the isVision Bridge Server over WebSockets."""

import asyncio
import json
import unittest

import websockets

from tools.bridge.adapters.mock import MockAdapter
from tools.bridge.auth import SessionAuthenticator
from tools.bridge.protocol import PROTOCOL_NAME, PROTOCOL_VERSION
from tools.bridge.server import BridgeServer

TEST_PORT = 8899


class BridgeServerIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.mock_adapter = MockAdapter(cell_count=20)
        self.authenticator = SessionAuthenticator(active_token="test-secret-456", require_auth=True)
        self.server = BridgeServer(
            adapter=self.mock_adapter,
            authenticator=self.authenticator,
            host="127.0.0.1",
            port=TEST_PORT,
        )
        await self.server.start()

    async def asyncTearDown(self):
        await self.server.stop()

    async def test_full_bridge_workflow(self):
        uri = f"ws://127.0.0.1:{TEST_PORT}"
        async with websockets.connect(uri, origin="http://127.0.0.1:5173") as ws:
            # 1. Hello
            hello_msg = {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "hello",
                "client": "isvision-pwa",
                "id": "req-hello",
            }
            await ws.send(json.dumps(hello_msg))
            resp = json.loads(await ws.recv())
            self.assertEqual(resp["type"], "hello_ack")
            self.assertTrue(resp["authRequired"])
            session_id = resp["sessionId"]
            self.assertEqual(resp["capabilities"]["cellCount"], 20)

            # 2. Attempt unauthenticated control message (must fail)
            blocked_msg = {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "send_text",
                "text": "should fail",
            }
            await ws.send(json.dumps(blocked_msg))
            err_resp = json.loads(await ws.recv())
            self.assertEqual(err_resp["type"], "error")
            self.assertEqual(err_resp["code"], "PAIRING_REQUIRED")

            # 3. Authenticate with bad token (must fail)
            bad_auth = {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "authenticate",
                "sessionId": session_id,
                "token": "wrong-secret",
            }
            await ws.send(json.dumps(bad_auth))
            bad_resp = json.loads(await ws.recv())
            self.assertEqual(bad_resp["type"], "error")
            self.assertEqual(bad_resp["code"], "AUTH_FAILED")

            # 4. Authenticate with valid token
            valid_auth = {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "authenticate",
                "sessionId": session_id,
                "token": "test-secret-456",
            }
            await ws.send(json.dumps(valid_auth))
            auth_resp = json.loads(await ws.recv())
            self.assertEqual(auth_resp["type"], "auth_ack")
            self.assertEqual(auth_resp["status"], "authenticated")

            # 5. Send Braille Frame
            frame_msg = {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "send_braille_frame",
                "sequence": 1,
                "frame": {
                    "index": 0,
                    "cellStart": 0,
                    "masks": [1, 3, 9, 27],
                },
            }
            await ws.send(json.dumps(frame_msg))
            frame_resp = json.loads(await ws.recv())
            self.assertEqual(frame_resp["type"], "frame_ack")
            self.assertEqual(frame_resp["index"], 0)
            self.assertEqual(len(self.mock_adapter.frames_written), 1)
            self.assertEqual(self.mock_adapter.frames_written[0].masks, (1, 3, 9, 27))

            # 6. Send Document Block
            block_msg = {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "send_document_block",
                "block": {
                    "id": "block-code-1",
                    "type": "code",
                    "text": "def compute():\n    return 42",
                    "tactileText": "def compute():\n    return 42",
                },
            }
            await ws.send(json.dumps(block_msg))
            block_resp = json.loads(await ws.recv())
            self.assertEqual(block_resp["type"], "block_ack")
            self.assertEqual(block_resp["blockId"], "block-code-1")
            self.assertIn("def compute():\n    return 42", self.mock_adapter.text_written)

            # 7. Clear display
            clear_msg = {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "clear_display",
            }
            await ws.send(json.dumps(clear_msg))
            clear_resp = json.loads(await ws.recv())
            self.assertEqual(clear_resp["type"], "clear_ack")
            self.assertGreaterEqual(self.mock_adapter.clear_count, 1)

    async def test_rejects_unauthorized_origin(self):
        uri = f"ws://127.0.0.1:{TEST_PORT}"
        with self.assertRaises(websockets.exceptions.ConnectionClosed):
            async with websockets.connect(uri, origin="https://malicious-site.com") as ws:
                msg = {"protocol": PROTOCOL_NAME, "version": PROTOCOL_VERSION, "type": "hello"}
                await ws.send(json.dumps(msg))
                # The server closes connection with 1008 policy violation
                await ws.recv()
                await ws.recv()


if __name__ == "__main__":
    unittest.main()
