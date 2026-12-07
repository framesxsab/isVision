"""Contract test for real BRLTTY / BrlAPI environment.

Phase 6 Section 40:
Skipped cleanly when brlapi is not installed or when no BRLTTY daemon is running.
"""

import unittest
from tools.bridge.adapters.brltty import BrlttyAdapter


class BrlttyContractTests(unittest.TestCase):
    def test_real_brltty_daemon_contract(self):
        try:
            import brlapi  # type: ignore # noqa: F401
        except ImportError:
            self.skipTest("brlapi python library is not installed in this environment")

        adapter = BrlttyAdapter()
        try:
            adapter.connect()
        except Exception as exc:
            self.skipTest(f"BRLTTY daemon or display is not reachable: {exc}")

        # If we reach here, a real BRLTTY daemon is available
        caps = adapter.capabilities()
        self.assertTrue(caps.brltty)
        self.assertGreater(caps.cellCount, 0)

        # Write test dots and clear
        adapter.write_text("isVision")
        adapter.clear()
        adapter.close()


if __name__ == "__main__":
    unittest.main()
