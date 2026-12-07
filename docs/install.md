# isVision — Installation & Setup Guide

Document Version: 1.0 (Phase 7 Distribution)
Target Platform: Windows x64 & Modern Web Browsers
Last Updated: 2026-09-22

---

## 1. Using isVision Without the Companion (Mode A: PWA Only)

isVision is first and foremost an accessible web application. You do **not** need to install or run any software to use core features:

1. Open the application URL in any modern browser (Google Chrome, Microsoft Edge, Mozilla Firefox, or Apple Safari).
2. Use **Accessible Reader** to read, navigate, and convert structured headings, tables, code blocks, and math formulas.
3. Use **Tactile Lab** on-screen braille display and **Tactile Drill** to practice braille with audio feedback.
4. Use **AI Vision** to capture and describe your surroundings (requires internet access).
5. **Install as a PWA**: Click the "Install" button in the address bar or app banner to install isVision directly to your desktop or mobile home screen. It will open in a standalone window and run offline.

No terminal, Python, or administrative permissions are required.

---

## 2. Installing the Local Companion (Modes B & C)

The local companion (`isvision-companion`) is an optional desktop utility required **only** if you want to stream tactile braille blocks to a local refreshable braille display via BRLTTY.

### Download & Verification
1. Download `isvision-companion-0.3.0-windows-x64.exe` from the official release page.
2. Download `SHA256SUMS.txt`.
3. Open Windows PowerShell and verify the file checksum before running:
   ```powershell
   Get-FileHash -Algorithm SHA256 .\isvision-companion-0.3.0-windows-x64.exe
   ```
   Confirm the resulting hash matches the value in `SHA256SUMS.txt`.

The companion is a self-contained single-file executable. It does **not** require Python, pip, or virtual environments.

---

## 3. Starting the Companion

1. Double-click `isvision-companion-0.3.0-windows-x64.exe` or run it from a command prompt:
   ```cmd
   .\isvision-companion-0.3.0-windows-x64.exe
   ```
2. The companion will print its startup banner:
   ```text
   ============================================================
     isVision Companion ready.
   ============================================================
     Interface: ws://127.0.0.1:8765
     Protocol:  isvision-bridge/1.0
     Output:    Mock
     BRLTTY:    Unavailable (BrlAPI not installed)
     Pairing token: 8f3a1b...
     Waiting for isVision connection.
   ============================================================
   ```
3. Keep the companion window open while using isVision.

---

## 4. Pairing with isVision

1. Open isVision and navigate to **Tactile Output** (`/tactile-output`).
2. Scroll to the **Local Companion Bridge** panel.
3. If not already paired, enter the **Pairing Token** shown in the companion terminal.
4. Click **Connect & Pair**.
5. When paired, the status indicator will announce: `"Bridge state: Connected (Ready)"`.

*Note: For security, the pairing token is regenerated each time the companion restarts and is held strictly in transient browser session memory.*

---

## 5. Optional BRLTTY Setup (Mode C: Hardware Relay)

To relay tactile frames to a physical braille display:
1. Install BRLTTY for Windows from the official [BRLTTY Project](https://brltty.app).
2. Configure BRLTTY for your specific display hardware driver and braille translation table.
3. Ensure the BRLTTY service/daemon is running (`brlapi` socket listening on `127.0.0.1`).
4. Start the companion with the BRLTTY adapter:
   ```cmd
   .\isvision-companion-0.3.0-windows-x64.exe --adapter brltty
   ```
5. Note: Software contracts and IPC are fully verified. **Real physical braille display validation has not yet been performed** on all commercial hardware models.

---

## 6. Verifying the Connection

Run the companion diagnostic command:
```cmd
.\isvision-companion-0.3.0-windows-x64.exe doctor
```
Expected output:
```text
isVision Companion diagnostics

Version: 0.3.0
Protocol: 1.0
Loopback bind: OK
Port 8765: Available
Mock adapter: Available
BrlAPI bindings: Available / Not installed
BRLTTY daemon: Running / Not detected
Configuration: Valid (default built-in)
```

---

## 7. Offline Capabilities

| Subsystem | Internet Required? | Companion Required? |
|---|---|---|
| Accessible Reader (Local text) | No | No |
| Tactile Drill & Quiz | No | No |
| Computer Braille Translation | No | No |
| Liblouis Grade 1/2 Translation | Cached after 1st use | No |
| Local Companion Bridge | No (Loopback only) | Yes |
| Hardware BRLTTY Relay | No (Local IPC) | Yes |
| AI Vision Camera Descriptions | Yes | No |

---

## 8. Troubleshooting

If isVision cannot connect to the companion:
1. **Check if running**: Verify `isvision-companion-0.3.0-windows-x64.exe` is running.
2. **Check the port**: Run `doctor` to verify port 8765 is not occupied by another program.
3. **Browser security**: If accessing isVision from a public HTTPS URL, your browser's Mixed Content policy blocks insecure WebSocket (`ws://`) connections to loopback. To use the bridge, run isVision locally or see `docs/loopback-browser-compatibility.md`.
4. **Never disable security**: Do **NOT** disable firewalls, disable antivirus, or enable dangerous browser flags like `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.

---

## 9. Uninstall & Removal

To remove isVision:
1. **PWA**: In your browser settings or PWA window menu, select "Uninstall isVision".
2. **Companion**: Delete the downloaded `isvision-companion-0.3.0-windows-x64.exe` file. It makes no registry changes and installs no background system drivers.
3. **Local Data**: Click "Reset Application Settings" in the Troubleshoot page to clear all locally cached browser settings.
