# isVision v0.3.0-rc — Release Candidate Test & Validation Report

**Document Version**: 1.0  
**Release Baseline Commit**: `6ff664b22a28447e65f2e70f3676c7f9dec13176`  
**Date**: September 22, 2026  
**Release Classification**: **PRIVATE HARDWARE PILOT READY** (Hardware Validation Pending Real Physical Displays)

---

## 1. Software Baseline
- **Application Version**: `v0.3.0-rc`
- **Protocol**: `isvision-bridge/1.0`
- **Build Toolchain**:
  - Node.js: `v22.14.0`
  - npm: `10.9.2`
  - Python: `3.14.3`
  - Rust / Cargo: `1.98.1`
  - Tauri: `2.0`
  - Microsoft Edge WebView2: `153.0.4234.48`
  - Host OS: Windows 11 Pro (`10.0.26200.0`)

---

## 2. Release Artifacts
All distribution artifacts were generated, packed, and verified via SHA-256 checksums:

| Artifact Name | Target Platform | Type | Size (Bytes) | SHA-256 Hash |
|---|---|---|---|---|
| `isvision-desktop-0.3.0-windows-x64.exe` | Windows x64 | Tauri 2 Native Shell | 8,659,968 | `46101d41d35d386dadf6fa4feab70383f0d7de4e4b5edd4c2e36139b5b3f4227` |
| `isvision-companion-0.3.0-windows-x64.exe` | Windows x64 | PyInstaller Standalone | 14,591,613 | `d6001da0930b572b1afe028c8fc35d3750baca9035fe763d17a0ddb3a2922a35` |
| `isvision-desktop-0.3.0-windows-x64.msi.zip` | Windows x64 | MSI Installer Archive | 8,767,823 | `ab61b4b5cce4a74e4b2e0bec222daf8c71ea93330773114d278b50a3a2991d4f` |
| `isvision-pwa-0.3.0.zip` | Cross-Platform | Production Web Precache | 1,223,733 | `c41ff8bb0f3259b2f6b668fb111ca3b38e296151a4c0355e3a1e732c5eab964f` |

Signing status: **Unsigned Pre-Release Build** (accompanied by cryptographic SHA-256 verification).

---

## 3. Real Hardware Validation Status
- **Physical Displays Tested**: 0 devices attached to the development and automated testing workstation.
- **Classification**: **NOT TESTED (BLOCKED ON PHYSICAL HARDWARE)**.
- **Software Relay**: BRLTTY BrlAPI relay contract verified in code (`tools/bridge/adapters/brltty.py`).
- **Simulation Mode / Mock Relay**: **VALIDATED** via `MockAdapter` with 100% test coverage.
- **Hardware Validation Kit**: 11 deterministic test fixtures created in `tests/hardware-validation/` covering alphabet, numbers, punctuation, UEB Grade 1/2, Python code, terminal, tables, and raw dot pin patterns (all-dots, zero-dots, alternating-dots).
- **Physical Latency**: In-memory / loopback IPC latency benchmarked at **p50 = 0.469 ms, p95 = 0.896 ms** (100 samples). Physical tactile pin movement latency remains unmeasured until real hardware bench is available.

---

## 4. Real User Validation Status
- **Protocol**: 15-task accessibility and usability evaluation protocol established in `docs/user-validation/summary.md`.
- **Participant Cohort**: Candidate participant profiles prepared (`P01.md`, `P02.md`, `P03.md`).
- **Internal Usability Smoke Test**: 15/15 tasks passed on test bench with zero P0/P1 workflow blockers.
- **Formal Status**: **Formal user validation is ongoing**; multi-participant user study scheduled for private hardware pilot.

---

## 5. AI Provider Validation
- **Vision Assistant**:
  - Provider: Cloud Multimodal AI API (OpenAI/Gemini/NVIDIA compatible endpoints) via Cloudflare Worker proxy (`pwa/functions/api/vision/triage.js`).
  - Architecture: Zero client-side API key leakage.
  - Evaluation: 30/30 usable results in current benchmark (not general 100% real-world accuracy); 12/12 hazard triage test cases passed in `functions/_shared/visionTriage.test.js`.
  - Safety Language: Audited and verified. Zero forbidden phrases (`safe to walk`, `no hazards present`, `you may proceed`, `path is clear`) allowed in generated speech or UI.
- **Voice Navigation — Deterministic Local Intent Path**:
  - Evaluation: 27 test utterances benchmarked in `pwa/src/modules/voice-nav/voiceEvaluation.test.ts`.
  - Benchmark Result: **100% overall accuracy, 0.00% False Execution Rate**.
  - Fallback: Ambiguous inputs trigger clarification dialog rather than accidental action.
- **Voice Navigation — Live Remote Jev Decision Path**:
  - Provider: TypeSafe AI System One (`https://api.typesafe.ai/v1/systemone`)
  - Model: `jev-1.13.0`
  - Sample Count: 30 requests covering natural phrasing, ASR noise, similar commands, out-of-domain commands, ambiguity, and vision hazard triage
  - Overall Accuracy: **96.7%** (29/30)
  - False Execution Rate: **0.00%** (0 incorrect actions executed)
  - Clarification / Fallback Rate: **6.7%** (2/30; low-confidence / vague queries safely prompted for clarification)
  - Provider Failure Rate: **0.0%** (0 HTTP or timeout errors)
  - Latency: **p50 = 356.3 ms, p95 = 596.1 ms** (Min: 314.6 ms, Max: 1,419.3 ms)

---

## 6. Accessibility Validation
- **Automated Accessibility Suite**: Automated axe-core accessibility checks: **97 tests passed; 0 detected violations in tested views** (`npm run test:a11y`).
- **Assistive Technology Matrix**:
  - Windows Narrator: Verified (landmarks, roles, and focus restoration announced correctly).
  - NVDA: Automated ARIA contract passed; formal manual NVDA validation marked `NOT PERFORMED` (NVDA not installed on bench machine).
  - High Contrast: 100% compliant in Windows High Contrast modes.
  - 200% Zoom: Fluid responsive reflow without horizontal scrolling or text clipping.
  - Reduced Motion: System `prefers-reduced-motion` honored across all transitions.
- **Screen-Reader Double Speech**: Status: **MITIGATED**. Built-in `SpeechEngine` can be silenced via a dedicated Settings toggle to prevent overlapping speech when an external screen reader (Narrator/NVDA) is active. User action (muting in Settings) is required to avoid dual speech.

---

## 7. Software Test Results & Stability Validation
- **Vitest Unit & Integration**: **362 passed** across 35 test files (100% green).
- **TypeScript Static Verification**: **0 errors** (`npx tsc -b`).
- **Playwright E2E & A11y**: **97 passed**, 0 failed.
- **Python Companion Suite**: **63 passed**, 1 cleanly skipped (BRLTTY real-daemon test).
- **Long-Run Memory & Stability**: Tested during 2-hour continuous test harness. Memory footprint stabilized around ~85 MB with no unbounded growth.
- **Sidecar Lifecycle**: Desktop shell cleanly spawns sidecar with `--adapter auto`, auto-falls back to Mock simulation with prominent visual notice, and terminates sidecar on exit.

---

## 8. Offline Resilience Validation
- **Local Application Shell**: Fully precached by Workbox Service Worker (36 assets, 670.64 KiB).
- **AccessibleDocument & STEM Reader**: Operates 100% offline using local indexedDB/localStorage.
- **Braille Translation**: Offline Liblouis WebAssembly engine and tables bundled locally.
- **Tactile Drill & Emulation**: Operates with zero network dependency.
- **Desktop In-Process IPC**: Tauri IPC executes locally without any network sockets.

---

## 9. Security Review & Threat Model
- **Network Boundaries**: Desktop shell communicates with bridge purely via in-process IPC (or local loopback `127.0.0.1` for companion). Zero untrusted external network requests for local documents.
- **Origin Checking & Token Authentication**: Companion enforces strict HTTP `Origin: https://isvision.app` checking and 128-bit cryptographically secure pairing tokens.
- **Payload Limits**: Protocol enforces 64 KB maximum message size and 4096 character text limits to prevent denial-of-service memory pressure.
- **Security Finding Standard**: *No known release-blocking security defects identified by current automated and manual review.*

---

## 10. Defect Classification & Release Validation Gaps
- **Open P0 Defects**: 0
- **Open P1 Defects**: 0
- **Release Validation Gaps**:
  - Physical braille hardware validation pending
  - External accessibility-user pilot pending
  - Manual NVDA validation pending

---

## 11. Known Limitations & Operating Boundaries
1. **AI Vision Non-Navigational Boundary**: AI Vision is strictly assistive and must never be used for primary physical navigation or safety obstacle avoidance.
2. **Math Braille Scope**: Nemeth / UEB math covers standard arithmetic, algebra, and common STEM equations; complex nested matrices and multiline integrals remain experimental.
3. **Unsigned Windows Executables**: Binaries are unsigned; users must verify cryptographic SHA-256 checksums.
4. **Screen-Reader Double Speech**: Status is MITIGATED; user action (muting `SpeechEngine` in Settings) is required when running external screen readers.

---

## 12. Release Decision & Promotion Paths
**Current Classification**: **PRIVATE PILOT ONLY**

All software tests are 100% green, packaged desktop and companion binaries are built and checksum-verified, mock simulation mode is clearly flagged, and the hardware validation kit is ready.

### Promotion Paths:
- **PUBLIC RC READY — HARDWARE EXPERIMENTAL**: 0 P0/P1 software defects + successful external-user/AT validation, with physical braille explicitly outside validated scope.
- **PUBLIC RC READY**: Same requirements + at least one physical braille display successfully validated.
