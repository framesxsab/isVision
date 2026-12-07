import asyncio
import json
import unittest

import websockets

from tools.bridge.adapters.brltty import (
    BRLAPI_KEY_CMD_FWINLT,
    BRLAPI_KEY_CMD_FWINRT,
    BRLAPI_KEY_CMD_LNDN,
    BRLAPI_KEY_CMD_LNUP,
    BRLAPI_KEY_CMD_ROUTE,
    map_brlapi_key_command,
)
from tools.bridge.adapters.mock import MockAdapter
from tools.bridge.auth import SessionAuthenticator
from tools.bridge.server import BridgeServer


class BrlapiKeyMappingTests(unittest.TestCase):
    def test_maps_brlapi_commands_to_braille_input_events(self) -> None:
        self.assertEqual(map_brlapi_key_command(BRLAPI_KEY_CMD_FWINLT), {"type": "pan_left"})
        self.assertEqual(map_brlapi_key_command(BRLAPI_KEY_CMD_FWINRT), {"type": "pan_right"})
        self.assertEqual(map_brlapi_key_command(BRLAPI_KEY_CMD_LNUP), {"type": "prev_block"})
        self.assertEqual(map_brlapi_key_command(BRLAPI_KEY_CMD_LNDN), {"type": "next_block"})
        self.assertEqual(
            map_brlapi_key_command(BRLAPI_KEY_CMD_ROUTE | 12),
            {"type": "route_cursor", "cellIndex": 12},
        )
        self.assertIsNone(map_brlapi_key_command(0x0000FFFF))


class MockInputAndWebSocketBroadcastTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.adapter = MockAdapter()
        self.auth = SessionAuthenticator(active_token="test-token-input", require_auth=True)
        self.server = BridgeServer(self.adapter, self.auth, host="127.0.0.1", port=0)
        await self.server.start()
        sockets = self.server._server.sockets
        self.port = sockets[0].getsockname()[1]

    async def asyncTearDown(self) -> None:
        await self.server.stop()

    async def test_mock_adapter_input_broadcasts_over_authenticated_websocket(self) -> None:
        uri = f"ws://127.0.0.1:{self.port}"
        async with websockets.connect(uri, origin="http://127.0.0.1:5173") as ws:
            await ws.send(json.dumps({"protocol": "isvision-bridge", "version": "1.0", "type": "hello"}))
            hello_ack = json.loads(await ws.recv())
            session_id = hello_ack["sessionId"]

            await ws.send(
                json.dumps(
                    {
                        "protocol": "isvision-bridge",
                        "version": "1.0",
                        "type": "authenticate",
                        "sessionId": session_id,
                        "token": "test-token-input",
                    }
                )
            )
            auth_ack = json.loads(await ws.recv())
            self.assertEqual(auth_ack["type"], "auth_ack")

            # Inject a cursor-routing input into the mock adapter
            self.adapter.inject_input({"type": "route_cursor", "cellIndex": 9})

            inbound = json.loads(await asyncio.wait_for(ws.recv(), timeout=2.0))
            self.assertEqual(inbound["type"], "braille_input")
            self.assertEqual(inbound["event"], {"type": "route_cursor", "cellIndex": 9})


if __name__ == "__main__":
    unittest.main()
