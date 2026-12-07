# isVision — Production Troubleshooting Guide

Document Version: 1.0 (Phase 7 Distribution)
Last Updated: 2026-09-22

---

## 1. Deterministic Troubleshooting Flowchart

Follow this systematic step-by-step procedure whenever an issue occurs. Never disable firewalls, disable antivirus protection, or toggle insecure browser developer flags.

```text
Problem: isVision Tactile Lab cannot connect to Local Companion
  │
  ├─► Step 1: Is the companion installed?
  │     NO  ──► Download isvision-companion-0.3.0-windows-x64.exe from release page.
  │     YES ──► Proceed to Step 2.
  │
  ├─► Step 2: Is the companion process running?
  │     NO  ──► Launch isvision-companion-0.3.0-windows-x64.exe in a command prompt or terminal.
  │     YES ──► Proceed to Step 3.
  │
  ├─► Step 3: Run the doctor command
  │     Command: isvision-companion-0.3.0-windows-x64.exe doctor
  │     Is Loopback bind reported as OK?
  │       NO  ──► Check if another process bound 127.0.0.1 or system TCP stack is restricted.
  │       YES ──► Proceed to Step 4.
  │     Is Port 8765 Available?
  │       NO  ──► Close previous companion instance or specify alternate port: --port 8766.
  │       YES ──► Proceed to Step 5.
  │
  ├─► Step 4: Is your browser blocking loopback access?
  │     Are you accessing isVision from a public HTTPS URL (e.g., https://isvision.app)?
  │       YES ──► Modern browsers (Chrome, Edge, Firefox, Safari) enforce Mixed Content /
  │               Private Network Access restrictions.
  │               Solution: Run isVision from a local origin (http://localhost:5173 or
  │               local desktop shell) or use on-screen Tactile Lab without companion.
  │               Do NOT enable chrome://flags/#unsafely-treat-insecure-origin-as-secure.
  │       NO  ──► Proceed to Step 5.
  │
  ├─► Step 5: Pairing Token Authentication
  │     Did you enter the exact one-time token displayed in the companion terminal?
  │       NO  ──► Enter the token printed under "Pairing token:" in Tactile Lab.
  │       YES ──► Proceed to Step 6.
  │
  └─► Step 6: Protocol Version Mismatch
        Does the companion report "Protocol isvision-bridge/1.0"?
        Ensure both PWA client and companion share protocol version 1.0.
```

---

## 2. Specific Failure Diagnoses & Remedies

### Port Collision (`Error: Port 8765 is already in use`)
- **Cause**: An earlier companion process was left running in the background, or another software package (e.g. development proxy) claimed port 8765.
- **Resolution**:
  1. Open Task Manager and look for `isvision-companion.exe`. Terminate any orphan instances.
  2. Alternatively, launch the companion on a custom port:
     ```cmd
     .\isvision-companion-0.3.0-windows-x64.exe --port 8766
     ```
     And enter port 8766 in isVision Tactile Output settings.

### BRLTTY Display Not Actuating (`BrlAPI: Unavailable`)
- **Cause**: The `brlapi` Python bindings or Windows BRLTTY service are not installed.
- **Resolution**:
  1. Download and install BRLTTY for Windows from `https://brltty.app`.
  2. Verify the BRLTTY service is started.
  3. Start the companion with `--adapter brltty`.
  4. Note: If BrlAPI is unavailable, the companion safely defaults to Mock mode so software features can be tested.

### Offline Braille Table Cache Miss
- **Cause**: The user attempted to translate using Liblouis Grade 2 without having loaded the Grade 2 tables while previously connected to the internet.
- **Resolution**:
  - Connect to the internet once and open Tactile Lab Grade 2 to cache the table.
  - Or switch to Grade 1 (Computer Braille), which is 100% bundled in the offline application shell.

### Corrupt Application State Recovery
- **Cause**: Browser storage corruption or unexpected schema downgrade.
- **Resolution**:
  - Navigate to `/troubleshoot` and click **Reset Settings Store** or **Reset All Application State**.
  - All stores will safely reset to factory defaults without affecting other websites.
