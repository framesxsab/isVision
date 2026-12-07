# isVision Local OS Companion — Setup & Integration Guide

> **Target Audience:** Developers, testers, and power users  
> **Status:** Production Reference  
> **Constitutional Reference:** Phase 6, Section 48  

---

## 1. Purpose

The `isVision` Local Companion is an optional lightweight daemon that bridges browser-rendered tactile output to physical refreshable braille displays via BRLTTY (or simulates displays using in-memory mock adapters).

---

## 2. Prerequisites

- Python 3.10+
- `websockets` Python package:
  ```bash
  pip install websockets
  ```
- **Optional (for real physical braille displays via BRLTTY):**
  - BRLTTY daemon installed and running.
  - Python BrlAPI bindings:
    - On Debian/Ubuntu: `sudo apt install python3-brlapi`
    - On Fedora: `sudo dnf install python3-brlapi`
    - On Windows / macOS: Requires BRLTTY Windows service and native BrlAPI library.

---

## 3. Starting the Companion

### A. Simulated / Mock Mode (Recommended for testing and development)
Does not require physical hardware or BRLTTY:
```bash
python tools/bridge/server.py --adapter mock
```
The console will display:
```text
============================================================
  isVision Local OS Companion Bridge
============================================================
  Interface:  ws://127.0.0.1:8765
  Adapter:    mock
  PAIRING TOKEN: 5xK9pL_1qA...
  (Enter this token in isVision Tactile Lab to pair)
============================================================
```

### B. Real BRLTTY Mode
Connects to an active BRLTTY daemon driving a connected refreshable braille display:
```bash
python tools/bridge/server.py --adapter brltty
```

---

## 4. Pairing with the PWA

1. Open the isVision PWA in your browser (`http://localhost:5173` or `https://isvision.app`).
2. Navigate to **Tactile Output Lab**.
3. Under **Local OS Bridge (BRLTTY / Companion)**, click **Connect**.
4. When prompted with **Pairing Required**, copy the **PAIRING TOKEN** printed in the companion terminal and paste it into the pairing field.
5. Click **Confirm Pairing**. The display status will transition to:
   ```text
   Output: Mock Braille Display (40 cells)
   Cells: 40
   Dots: 8
   Connection: Ready
   ```

---

## 5. Stopping the Companion

Press `Ctrl + C` in the companion terminal.
On exit, the companion sends an immediate blank frame to the display, ensuring no personal text remains raised on the physical braille pins.
