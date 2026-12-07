# Validated Hardware Registry

This document records the exact physical braille displays evaluated with **isVision**.

Per the **Phase 9 Hardware Honesty Standard**:
> A device is NEVER listed as "Supported" solely because BRLTTY or an operating system driver documents it.
> Devices are classified strictly into one of four verified categories:
> - **VALIDATED**
> - **VALIDATED WITH LIMITATIONS**
> - **FAILED VALIDATION**
> - **NOT TESTED**

---

## 1. Validated Devices

> No physical braille display has yet completed validation.

Currently, automated test suites execute against in-memory software mocks (`MockAdapter`) and verified BrlAPI protocol contracts. While the BRLTTY integration and BrlAPI communication relay have been verified in unit and mock integration tests, **no physical braille display has been attached to a validation workstation to complete end-to-end tactile verification**.

---

## 2. Validated with Limitations

*None at this time.*

---

## 3. Community Reported

*No community test reports have been verified for v0.3.0-rc.*

---

## 4. Not Tested (Target Displays for Pilot)

The following devices are planned for physical testing during the Phase 9 RC pilot through the `isVision` Companion bridge and BRLTTY relay:

| Device Manufacturer | Device Model | Connection Type | Cell Count | Target Driver / Protocol | Current Status |
|---|---|---|---|---|---|
| Freedom Scientific | Focus 40 Blue (5th Gen) | USB / Bluetooth | 40 | BRLTTY `fs` driver | **NOT TESTED** |
| Freedom Scientific | Focus 14 Blue | USB / Bluetooth | 14 | BRLTTY `fs` driver | **NOT TESTED** |
| HumanWare | Brailliant BI 40X / 20X | USB / Bluetooth | 40 / 20 | BRLTTY `bm` driver | **NOT TESTED** |
| Orbit Research | Orbit Reader 20 / 40 | USB / Bluetooth | 20 / 40 | BRLTTY `al` driver | **NOT TESTED** |
| American Printing House (APH) | Chameleon 20 / Mantis Q40 | USB / Bluetooth | 20 / 40 | BRLTTY `bm` driver | **NOT TESTED** |
| HIMS | Braille Sense / Polaris | USB / Bluetooth | 32 / 40 | BRLTTY `hm` driver | **NOT TESTED** |

---

## 5. Hardware Validation Protocol

Every device validation run must execute the 18-step physical test protocol defined in Phase 9 Section 10:

1. **Connect display**: Physical USB or Bluetooth pairing.
2. **Detect capabilities**: Inspect cell count, dot count, and device name reported via BrlAPI.
3. **Send plain text**: Verify Grade 1 uncontracted rendering.
4. **Send Grade 1**: Verify UEB Grade 1 formatting.
5. **Send Grade 2**: Verify UEB Grade 2 contractions (Liblouis).
6. **Send code**: Verify Python/STEM monospace blocks and indentation preservation.
7. **Send terminal output**: Verify prompt and stdout line wrapping.
8. **Send Reader block**: Verify AccessibleDocument block stream from Reader.
9. **Send table cell**: Verify tabular cell row output.
10. **Send Vision output**: Verify tactile streaming of AI Vision labels and OCR.
11. **Send all-dot pattern**: Verify pins 1–8 active on all cells (`all-dots.json`).
12. **Send alternating pattern**: Verify pins 1,3,5,7 then 2,4,6,8 (`alternating-dots.json`).
13. **Clear display**: Verify all pins retract instantly.
14. **Disconnect device**: Verify companion handles physical disconnection gracefully without crashing.
15. **Reconnect device**: Verify session recovery and auto-reconnection.
16. **Restart BRLTTY**: Verify companion reconnects to BRLTTY daemon.
17. **Restart isVision**: Verify application reconnects to local bridge.
18. **Restart desktop application**: Verify end-to-end desktop relaunch.

Results must be recorded in `tests/hardware-results/<date>-<device>.json` adhering to the standard schema.
