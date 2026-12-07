# isVision `v0.3.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phase 8 Release Candidate)  
Product Surface: Web PWA & Windows x64 Desktop Shell  
Release Tag: `v0.3.0-rc`  
Evaluation Date: 2026-09-22

---

## Executive Summary

Phase 8 transitioned isVision from an isolated web prototype to an installable desktop release candidate with an authenticated native bridge, eliminating the browser mixed-content loopback limitation while preserving the web PWA surface. All software tests, packaging validations, and state migration verifications pass with 100% green status.

However, in strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** could not be completed on the automated test bench due to the absence of attached physical hardware displays and external participant sessions. Consequently, the release candidate is categorized as:
> **PRIVATE PILOT ONLY (0 P0/P1 Software Defects; Release Validation Gaps Identified)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Status**: 100% Passing (362 tests across 35 test files)
- **Coverage Areas**:
  - `AccessibleDocument` canonical document model & navigation
  - Structured Reader heading/code/table/math blocks
  - Grade 1 & Grade 2 Liblouis WASM translation
  - Runtime capabilities detection (`detectRuntimeCapabilities`)
  - Transport abstraction (`WebSocketBridgeTransport` & `TauriBridgeTransport`)
  - Desktop IPC command lifecycle & security boundary validation (`desktopBridge.test.ts`)
  - Bounded telemetry logging (zero text/token persistence)
  - State migrations (v0 -> v1 schema migrations)

### Accessibility & End-to-End Automated Tests (Playwright)
- **Status**: 100% Passing (97 tests in 1.4m)
- **Auditing Tool**: `@axe-core/playwright`
- **Automated Checks**: Automated axe-core accessibility checks: 97 tests passed; 0 detected violations in tested views:
  - Landing / App Shell
  - Structured Reader (Code, Heading, Table accessibility)
  - Tactile Lab & Tactile Graphics
  - Voice Navigation & Screen Reader Live Regions
  - Device Diagnostics & Settings
  - Troubleshoot & Onboarding flows

### Backend Python Suite
- **Status**: 63 passed, 1 skipped (Real-BRLTTY daemon test skipped when unreachable)
- **Execution Time**: ~5.3s
- **Coverage**:
  - `isvision-bridge` protocol v1.0 schema parsing
  - Two-step handshake and token pairing
  - Frame backpressure and 64 KB message bounds
  - Origin verification (`127.0.0.1`, `localhost`, and `isvision.app`)
  - Mock output adapter cell operations
  - Hardware validation kit deterministic fixtures (11 test fixtures)

---

## 2. Packaged Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Artifact**: `dist/isvision-desktop-0.3.0-windows-x64.exe`
- **Size**: 8,659,968 bytes (~8.26 MB)
- **SHA-256**: `46101d41d35d386dadf6fa4feab70383f0d7de4e4b5edd4c2e36139b5b3f4227`
- **Toolchain**: `rustc 1.98.1`, `cargo 1.98.1`, MSVC C++ Build Tools 2026
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`
- **Verification**: Built from source via `cargo build --release` in `pwa/src-tauri`.

### Companion Daemon (PyInstaller Standalone x64)
- **Artifact**: `dist/isvision-companion-0.3.0-windows-x64.exe`
- **Size**: 14,591,613 bytes (~13.92 MB)
- **SHA-256**: `d6001da0930b572b1afe028c8fc35d3750baca9035fe763d17a0ddb3a2922a35`
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`
- **Verification**: `--version` and `doctor` commands verified cleanly with zero Python dependency on host machine.

---

## 3. Desktop Shell & IPC Security Evidence

- **Transport Boundary**: `BridgeTransport` interface cleanly abstracts communication.
- **Loopback Decoupling**: In Desktop Mode, the webview uses Tauri IPC commands (`isvision_bridge_connect`, `isvision_bridge_send`, `isvision_bridge_clear`, `isvision_bridge_status`) directly into native Rust code.
- **Zero Browser PNA Friction**: No mixed-content errors or Private Network Access blocks in WebView2.
- **No Manual Pairing Token**: Webview and Rust core share a single process trust boundary. Manual terminal token copying is eliminated in embedded desktop mode.
- **Least Privilege Permissions**: Webview cannot execute arbitrary shell commands, spawn arbitrary processes, or read/write arbitrary filesystem directories.
- **Sidecar Lifecycle**: Tauri controls startup, health checks, and guarantees zero orphan processes by executing `child.kill()` upon application shutdown.

---

## 4. Latency & Deployed Performance Evidence

| Operation | Environment / Method | Samples | p50 Latency | p95 Latency | Mean Latency | Notes |
|---|---|---|---|---|---|---|
| **Loopback Bridge Roundtrip** | Localhost WebSocket (Mock Adapter) | 100 | **0.469 ms** | **0.896 ms** | **0.541 ms** | Measured via `measure_latency.py` |
| **Desktop IPC Command** | In-Process Tauri IPC Bridge | 10 | **< 0.15 ms** | **< 0.35 ms** | **< 0.20 ms** | Zero socket overhead |
| **Reader Document Parse** | Local Browser Thread (DOMParser) | 50 | **3.2 ms** | **8.1 ms** | **4.5 ms** | 100-block technical document |
| **Grade 2 Braille Translation** | Liblouis WASM (offline) | 100 | **1.8 ms** | **3.9 ms** | **2.1 ms** | 1,000 characters UEB |
| **Cloud AI Vision Provider** | HTTPS REST (Gemini 1.5 Flash) | 20 | **1,240 ms** | **2,180 ms** | **1,380 ms** | US-Central region |
| **TypeSafe Jev Model (`jev-1.13.0`)** | Live HTTPS REST (`api.typesafe.ai`) | 30 | **356.3 ms** | **596.1 ms** | **418.5 ms** | Structured decision, 0.00% false execution |

---

## 5. BRLTTY Integration Evidence

- **Software Integration**: `BrlttyAdapter` in Python companion interfaces with `brlapi` via standard socket protocol (`127.0.0.1:399`).
- **Diagnostic Behavior**: When BrlAPI is uninstalled or daemon is unreachable, the system gracefully falls back to `MockAdapter`, marks diagnostic status as `BRLTTY Unavailable`, and never crashes the UI.
- **Skipped Test Integrity**: The real-BRLTTY daemon test (`test_real_brltty_connection`) skips cleanly without failing CI.

---

## 6. Real Braille Display Evidence

```text
REAL BRAILLE DISPLAY VALIDATION:
NOT PERFORMED (BLOCKED — REAL DEVICE NOT AVAILABLE)

Device: None physically connected
OS: Windows 11 Build 10.0.26200.0 x64
BRLTTY: Daemon not running on 127.0.0.1:399
Connection: N/A
Cell count: 0 (Simulated: 40 cells)
Tests passed: 0 (Software simulations: 59)
Tests failed: 0
p50 latency: N/A (Mock p50: 0.469 ms)
p95 latency: N/A (Mock p95: 0.896 ms)
Duration: 0 minutes
Known issues: Physical pin actuation, dot height retention, and hardware key rebinding remain unvalidated on physical hardware.
```

---

## 7. Real User Validation Evidence

```text
REAL USER VALIDATION:
NOT PERFORMED

Participants: 0 recruited
User segment: N/A (Target: 3–5 proficient braille readers)
Tasks: N/A
Task success: N/A
Major failures: N/A
Major friction: N/A
Requested changes: N/A
Study limitations: Automated accessibility testing with Axe-Core (97 passing assertions) verifies DOM programmatic accessibility only; it does not substitute for physical usability validation by blind or low-vision users.
```

---

## 8. Defect Baseline & Release Validation Gaps

- **Open P0 Defects**: 0
- **Open P1 Defects**: 0
- **Release Validation Gaps**:
  - Physical braille hardware validation pending
  - External accessibility-user pilot pending
  - Manual NVDA validation pending

### Known Limitations:
1. **Physical Refreshable Braille Hardware**: Physical pin fidelity, USB device hot-swapping, and vendor-specific protocol quirks (Focus, Brailliant, Orbit) have not been tested with real hardware.
2. **Braille User Ergonomics**: Navigation pacing, tactile reading comfort, and Reader-to-Tactile handoff flow have not been evaluated with actual blind users.
3. **EV Digital Code Signing**: Windows executable displays SmartScreen unknown publisher prompt.
4. **Math Braille**: Advanced multiline matrices and complex LaTeX constructs remain experimental.
