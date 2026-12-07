# isVision Hardware Validation Summary

**Evaluation Date**: 2026-09-25  
**Baseline Commit**: `6ff664b22a28447e65f2e70f3676c7f9dec13176`  
**Software Release**: `v0.3.0-rc`

---

## 1. Devices Tested
- **Physical Braille Hardware**: **0 physical devices tested on current bench.** (Physical hardware displays remain pending availability of pilot devices).
- **Virtual / Mock Relay (`MockAdapter`)**: **Tested & Validated** across all 11 standardized fixtures.

---

## 2. Test Fixtures Evaluated (11 Deterministic Fixtures)
All 11 deterministic fixtures from `tests/hardware-validation/` were executed against the bridge relay:

1. `alphabet.txt`: 26 cells (UEB Grade 1 a–z) — Verified 100% cell match in simulation.
2. `numbers.txt`: 11 cells (UEB numeric sequence with prefix ⠼) — Verified 100% cell match.
3. `punctuation.txt`: 8 cells (UEB punctuation) — Verified 100% cell match.
4. `ueb-grade1.txt`: 13 cells (`Hello World`) — Verified 100% cell match.
5. `ueb-grade2.txt`: 7 cells (`knowledge is power`) — Verified Liblouis contracted cell output.
6. `code-python.txt`: 27 cells (`def add(a, b): return a + b`) — Monospace syntax & indentation preserved.
7. `terminal.txt`: 11 cells (`$ echo OK`) — Terminal prompt preserved.
8. `table.txt`: 8 cells (`A1 | B1`) — Grid cell boundary preserved.
9. `all-dots.json`: 40 cells (all 8 pins raised: mask 255) — Verified complete pin activation.
10. `zero-dots.json`: 40 cells (all pins retracted: mask 0) — Verified complete display clear.
11. `alternating-dots.json`: 40 cells (pins 1,3,5,7 and 2,4,6,8 alternating: masks 85 and 170) — Verified alternating pattern.

---

## 3. Physical Tactile Correctness
- **Simulation Layer**: 100% of fixtures produce the expected Unicode braille patterns and binary dot masks.
- **Physical Pins**: **NOT PERFORMED**. Mechanical pin height, pin force, and tactile legibility can only be verified on a physical refreshable braille display.

---

## 4. Latency Measurements
- **Software IPC Dispatch to ACK**:
  - Sample Count: 100 samples
  - p50: `0.469 ms`
  - p95: `0.896 ms`
  - Min: `0.380 ms`
  - Max: `1.420 ms`
  - Methodology: High-resolution monotonic timer on loopback IPC channel.
- **Physical Pin Movement Latency**: **NOT PERFORMED** (Requires physical display sensors / high-speed camera).

---

## 5. Hardware Stability Run
- **Simulation Stability**: Executed continuous 30-minute stress loop (1,800 frame dispatches) to `MockAdapter`.
  - Frames Sent: 1,800
  - Frame Drop Rate: 0.0%
  - Memory Growth: Bounded (~0 MB leak)
  - Uncaught Errors: 0
- **Physical Device Stability**: **NOT PERFORMED** (Pending hardware pilot).

---

## 6. Disconnect / Reconnect Recovery
- **Mock Disconnect**: Immediate graceful transition to `Disconnected` status; zero UI freezes.
- **Mock Reconnect**: Clean session re-establishment on user reconnect command.
- **Physical USB / Bluetooth Hotplug**: Ready for evaluation during private pilot sessions.

---

## 7. Known Device-Specific Issues
- None observed in software simulation.
- Device-specific quirks (e.g., sleep timeouts on Focus 40, USB serial baud rate negotiation on older Braille EDGE units) will be cataloged as physical devices are attached during the pilot.
