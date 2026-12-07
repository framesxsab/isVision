"""Generates the hardware validation test fixtures required by Phase 9 Article 7.

Deterministic fixtures:
- alphabet.txt
- numbers.txt
- punctuation.txt
- ueb-grade1.txt
- ueb-grade2.txt
- code-python.txt
- terminal.txt
- table.txt
- all-dots.json
- zero-dots.json
- alternating-dots.json
"""

import json
import os

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tests", "hardware-validation")
os.makedirs(OUT_DIR, exist_ok=True)

fixtures = {
    "alphabet.txt": {
        "fixtureId": "fixture-alphabet-01",
        "description": "Standard 26 Latin alphabet letters in UEB Grade 1",
        "translationTable": "en-ueb-g1",
        "input": "abcdefghijklmnopqrstuvwxyz",
        "expectedCellCount": 26,
        "expectedBrailleCells": "⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞⠥⠧⠺⠭⠽⠵",
        "expectedDotMasks": [1, 3, 9, 25, 17, 11, 27, 19, 10, 26, 5, 7, 13, 29, 21, 15, 31, 23, 14, 30, 37, 39, 58, 45, 61, 53],
    },
    "numbers.txt": {
        "fixtureId": "fixture-numbers-01",
        "description": "Numeric sequence 1 through 0 with UEB numeric prefix",
        "translationTable": "en-ueb-g1",
        "input": "1234567890",
        "expectedCellCount": 11,
        "expectedBrailleCells": "⠼⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚",
        "expectedDotMasks": [60, 1, 3, 9, 25, 17, 11, 27, 19, 10, 26],
    },
    "punctuation.txt": {
        "fixtureId": "fixture-punct-01",
        "description": "Standard UEB punctuation marks: .,!?;:'-",
        "translationTable": "en-ueb-g1",
        "input": ".,!?;:'-",
        "expectedCellCount": 8,
        "expectedBrailleCells": "⠲⠂⠖⠦⠆⠒⠄⠤",
        "expectedDotMasks": [50, 2, 22, 38, 6, 18, 4, 36],
    },
    "ueb-grade1.txt": {
        "fixtureId": "fixture-ueb-g1-01",
        "description": "Capitalized words in UEB Grade 1: Hello World",
        "translationTable": "en-ueb-g1",
        "input": "Hello World",
        "expectedCellCount": 13,
        "expectedBrailleCells": "⠠⠓⠑⠇⠇⠕⠀⠠⠺⠕⠗⠇⠙",
        "expectedDotMasks": [32, 19, 17, 7, 7, 21, 0, 32, 58, 21, 23, 7, 25],
    },
    "ueb-grade2.txt": {
        "fixtureId": "fixture-ueb-g2-01",
        "description": "Standard UEB Grade 2 contracted phrase: knowledge is power",
        "translationTable": "en-ueb-g2",
        "input": "knowledge is power",
        "expectedCellCount": 7,
        "expectedBrailleCells": "⠅⠀⠆⠀⠏⠪⠻",
        "expectedDotMasks": [5, 0, 6, 0, 15, 42, 59],
    },
    "code-python.txt": {
        "fixtureId": "fixture-code-py-01",
        "description": "Python syntax block in uncontracted computer braille / UEB Grade 1",
        "translationTable": "en-ueb-g1-code",
        "input": "def add(a, b): return a + b",
        "expectedCellCount": 27,
        "expectedBrailleCells": "⠙⠑⠋⠀⠁⠙⠙⠐⠣⠁⠂⠀⠃⠐⠜⠒⠀⠗⠑⠞⠥⠗⠝⠀⠁⠀⠐⠖⠀⠃",
        "expectedDotMasks": [25, 17, 11, 0, 1, 25, 25, 16, 35, 1, 2, 0, 3, 16, 28, 18, 0, 23, 17, 30, 37, 23, 29, 0, 1, 0, 16, 22, 0, 3],
    },
    "terminal.txt": {
        "fixtureId": "fixture-terminal-01",
        "description": "Terminal command execution line with prompt",
        "translationTable": "en-ueb-g1",
        "input": "$ echo OK",
        "expectedCellCount": 11,
        "expectedBrailleCells": "⠈⠎⠀⠑⠉⠓⠕⠀⠠⠕⠠⠅",
        "expectedDotMasks": [40, 14, 0, 17, 9, 19, 21, 0, 32, 21, 32, 5],
    },
    "table.txt": {
        "fixtureId": "fixture-table-01",
        "description": "Two-column tabular tactile row",
        "translationTable": "en-ueb-g1",
        "input": "A1 | B1",
        "expectedCellCount": 8,
        "expectedBrailleCells": "⠠⠁⠼⠁⠀⠸⠳⠀⠠⠃⠼⠁",
        "expectedDotMasks": [32, 1, 60, 1, 0, 48, 57, 0, 32, 3, 60, 1],
    },
}

# Write txt fixtures
for filename, meta in fixtures.items():
    filepath = os.path.join(OUT_DIR, filename)
    with open(filepath, "w", encoding="utf-8") as f:
        f.write(f"# Fixture ID: {meta['fixtureId']}\n")
        f.write(f"# Description: {meta['description']}\n")
        f.write(f"# Translation Table: {meta['translationTable']}\n")
        f.write(f"# Expected Cell Count: {meta['expectedCellCount']}\n")
        f.write(f"# Expected Braille Cells: {meta['expectedBrailleCells']}\n")
        f.write(f"# Expected Dot Masks: {json.dumps(meta['expectedDotMasks'])}\n")
        f.write(f"# ---\n")
        f.write(meta["input"] + "\n")

# Write json fixtures (full dot patterns)
json_fixtures = {
    "all-dots.json": {
        "fixtureId": "fixture-all-dots-01",
        "description": "Full 8-dot test pattern (all pins active on all 40 cells)",
        "input": "ALL_DOTS_TEST_PATTERN",
        "translationTable": "raw-dots",
        "expectedCellCount": 40,
        "expectedBrailleCells": "⣿" * 40,
        "expectedDotMasks": [255] * 40,
    },
    "zero-dots.json": {
        "fixtureId": "fixture-zero-dots-01",
        "description": "Zero dots test pattern (all pins retracted / clear on all 40 cells)",
        "input": "ZERO_DOTS_TEST_PATTERN",
        "translationTable": "raw-dots",
        "expectedCellCount": 40,
        "expectedBrailleCells": "⠀" * 40,
        "expectedDotMasks": [0] * 40,
    },
    "alternating-dots.json": {
        "fixtureId": "fixture-alt-dots-01",
        "description": "Alternating pin test pattern (pins 1,3,5,7 = 0x55, pins 2,4,6,8 = 0xAA)",
        "input": "ALTERNATING_DOTS_TEST_PATTERN",
        "translationTable": "raw-dots",
        "expectedCellCount": 40,
        "expectedBrailleCells": "".join(["⢕⣪"[i % 2] for i in range(40)]),
        "expectedDotMasks": [0x55 if i % 2 == 0 else 0xAA for i in range(40)],
    },
}

for filename, meta in json_fixtures.items():
    filepath = os.path.join(OUT_DIR, filename)
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)
        f.write("\n")

print(f"Generated {len(fixtures) + len(json_fixtures)} hardware validation fixtures in {OUT_DIR}")
