"""Unit tests for bridge output adapters (Mock and BRLTTY)."""

import sys
import types
import unittest
from unittest.mock import patch

from tools.bridge.adapters.brltty import BrlttyAdapter
from tools.bridge.adapters.mock import MockAdapter
from tools.bridge.protocol import BridgeErrorCode


class MockAdapterTests(unittest.TestCase):
    def test_mock_adapter_lifecycle(self):
        adapter = MockAdapter(cell_count=40)
        caps = adapter.capabilities()
        self.assertTrue(caps.mock)
        self.assertEqual(caps.cellCount, 40)
        self.assertFalse(adapter.is_connected)

        adapter.connect()
        self.assertTrue(adapter.is_connected)
        self.assertEqual(adapter.connect_count, 1)

        # Write text
        adapter.write_text("Hello")
        self.assertEqual(adapter.text_written, ["Hello"])

        # Write frame
        adapter.write_frame(index=0, cell_start=2, masks=(1, 3, 9))
        self.assertEqual(len(adapter.frames_written), 1)
        self.assertEqual(adapter.frames_written[0].index, 0)
        self.assertEqual(adapter.frames_written[0].cell_start, 2)
        self.assertEqual(adapter.frames_written[0].masks, (1, 3, 9))

        # Clear and close
        adapter.clear()
        self.assertEqual(adapter.clear_count, 1)

        adapter.close()
        self.assertFalse(adapter.is_connected)
        self.assertEqual(adapter.close_count, 1)


class BrlttyAdapterTests(unittest.TestCase):
    def test_brltty_missing_bindings_raises_clean_error(self):
        with patch.dict(sys.modules, {"brlapi": None}):
            adapter = BrlttyAdapter()
            try:
                adapter.connect()
                self.fail("Expected BridgeError when brlapi is missing")
            except Exception as exc:
                self.assertEqual(getattr(exc, "code", None), BridgeErrorCode.BRLTTY_UNAVAILABLE)

    def test_brltty_with_fake_daemon_writes_and_clears(self):
        class FakeConnection:
            displaySize = (10, 1)

            def __init__(self) -> None:
                self.writes: list[bytes] = []
                self.in_tty = False

            def enterTtyMode(self) -> None:
                self.in_tty = True

            def leaveTtyMode(self) -> None:
                self.in_tty = False

            def writeDots(self, data: bytes) -> None:
                self.writes.append(data)

        fake_conn = FakeConnection()
        fake_module = types.SimpleNamespace(Connection=lambda: fake_conn)

        with patch.dict(sys.modules, {"brlapi": fake_module}):
            adapter = BrlttyAdapter()
            adapter.connect()
            self.assertTrue(fake_conn.in_tty)
            self.assertEqual(adapter.capabilities().cellCount, 10)

            # Write frame
            adapter.write_frame(index=0, cell_start=1, masks=(1, 3))
            self.assertEqual(
                fake_conn.writes[0],
                bytes([0, 1, 3, 0, 0, 0, 0, 0, 0, 0]),
            )

            # Clear
            adapter.clear()
            self.assertEqual(fake_conn.writes[1], bytes(10))

            # Close
            adapter.close()
            self.assertFalse(fake_conn.in_tty)


if __name__ == "__main__":
    unittest.main()
