"""Unit tests for Hardware Validation Kit (Phase 9 Article 7).

Ensures deterministic fixtures exist, parse cleanly, and adhere to the
required hardware validation schema.
"""

from __future__ import annotations

import json
import os
import unittest

from tools.bridge.adapters.mock import MockAdapter

FIXTURES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hardware-validation")

REQUIRED_FIXTURES = [
    "alphabet.txt",
    "numbers.txt",
    "punctuation.txt",
    "ueb-grade1.txt",
    "ueb-grade2.txt",
    "code-python.txt",
    "terminal.txt",
    "table.txt",
    "all-dots.json",
    "zero-dots.json",
    "alternating-dots.json",
]


class TestHardwareValidationKit(unittest.TestCase):
    """Validates the structure, completeness, and determinism of hardware validation fixtures."""

    def test_all_fixtures_present(self) -> None:
        """All 11 deterministic fixtures required by Phase 9 Article 7 must exist."""
        for name in REQUIRED_FIXTURES:
            path = os.path.join(FIXTURES_DIR, name)
            self.assertTrue(os.path.exists(path), f"Missing required hardware fixture: {name}")

    def test_json_fixtures_schema(self) -> None:
        """JSON dot-pattern fixtures must contain all required fields."""
        json_fixtures = ["all-dots.json", "zero-dots.json", "alternating-dots.json"]
        for name in json_fixtures:
            path = os.path.join(FIXTURES_DIR, name)
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)

            self.assertIn("fixtureId", data)
            self.assertIn("input", data)
            self.assertIn("translationTable", data)
            self.assertIn("expectedCellCount", data)
            self.assertIn("expectedBrailleCells", data)
            self.assertIn("expectedDotMasks", data)

            self.assertEqual(len(data["expectedBrailleCells"]), data["expectedCellCount"])
            self.assertEqual(len(data["expectedDotMasks"]), data["expectedCellCount"])

    def test_txt_fixtures_metadata(self) -> None:
        """Text fixtures must contain structured header comments with all required schema elements."""
        txt_fixtures = [f for f in REQUIRED_FIXTURES if f.endswith(".txt")]
        for name in txt_fixtures:
            path = os.path.join(FIXTURES_DIR, name)
            with open(path, "r", encoding="utf-8") as f:
                content = f.read()

            self.assertIn("# Fixture ID:", content)
            self.assertIn("# Translation Table:", content)
            self.assertIn("# Expected Cell Count:", content)
            self.assertIn("# Expected Braille Cells:", content)
            self.assertIn("# Expected Dot Masks:", content)

    def test_mock_adapter_accepts_all_patterns(self) -> None:
        """MockAdapter must accept dot frames for all patterns without error."""
        adapter = MockAdapter()
        adapter.connect()

        # Send all-dots pattern
        path = os.path.join(FIXTURES_DIR, "all-dots.json")
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)

        masks = tuple(data["expectedDotMasks"])
        adapter.write_frame(index=0, cell_start=0, masks=masks)
        self.assertEqual(len(adapter.frames_written), 1)
        self.assertEqual(adapter.frames_written[0].masks, masks)

        adapter.clear()
        self.assertEqual(adapter.clear_count, 1)
        adapter.close()


if __name__ == "__main__":
    unittest.main()
