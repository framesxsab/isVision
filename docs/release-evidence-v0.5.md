# isVision `v0.5.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phase B.1 + B.2 Release Candidate)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v0.5.0-rc`  
Evaluation Date: 2026-12-07

---

## Executive Summary

`v0.5.0-rc` delivers Phase B.1 and Phase B.2 capabilities across the PWA, Tauri Desktop Shell, and Python Companion while maintaining zero axe-core violations and strict least-privilege IPC:
1. **Real-Time Camera Framing Guidance & 100% Offline OCR Fallback**: Pure `frameAnalyzer.ts` evaluates brightness, Laplacian sharpness, and motion stability at ~2.5 FPS with debounced `aria-live="polite"` announcements (respecting `screenReaderMode`) and optional **Auto-Capture when steady**; `offlineOcrProvider.ts` runs Tesseract.js v7 locally from `/ocr/` assets with a **Private / Offline OCR Only** toggle and automatic offline fallback for `read_text` / `understand_document`.
2. **Standard `.brf` Braille Ready Format Export**: Zero-dependency `brfExporter.ts` converts Unicode Braille (`U+2800`–`U+283F`) into NABCC ASCII `.brf` with 40/80-cell wrapping, `\r\n` endings, and `\f` page breaks every 25 lines via a local Blob download in Tactile Lab.
3. **Bidirectional Braille Display Input**: Typed `BrailleInputEvent` (`pan_left`, `pan_right`, `prev_block`, `next_block`, `route_cursor`) wired end-to-end across `BridgeTransport` (WebSocket + Tauri `isvision_bridge_input` typed event), `useReader.ts` / `TactileOutputPage.tsx`, `HardwareEmulatorPage.tsx` simulation controls, and Python companion BrlAPI key command mapping (`FWINLT`, `FWINRT`, `LNUP`, `LNDN`, `ROUTE`).

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **SOFTWARE/MOCK QUALIFIED — HARDWARE & EXTERNAL USER PILOT PENDING (0 P0/P1 Software Defects)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && npm test`
- **Status**: **403 passed** across **41 test files** (0 failed)
- **New Phase B.1 + B.2 Coverage**:
  - `frameAnalyzer.test.ts` (6 tests): dark, overexposed, blurry, sharp, moving, steady, and downscaled frames.
  - `offlineOcrProvider.test.ts` (8 tests): strict local `/ocr/` paths, worker reuse, timeout/error termination, and `visionProvider` fallback routing.
  - `brfExporter.test.ts` (4 tests): 64-cell NABCC mapping, 40/80-cell wrapping, 25-line `\f` pagination, filename sanitization, and empty input.
  - `brailleInputController.test.ts` (3 tests): window panning with block rollover, block navigation, cursor routing, and `WebSocketBridgeTransport` / `TauriBridgeTransport` `onInput` dispatch.

### Production Build (`npm run build`)
- **Status**: **Passed** (`tsc -b` + `copy-liblouis` + `copy-ocr` + Vite + Workbox SW, 0 errors)
- **Main Entry Chunk**: `dist/assets/index-CzW6t9sY.js` (`281.85 kB` / `89.38 kB` gzip)
- **Workbox Precache**: `38` entries (`748.69 KiB`); 8 local `/ocr/` assets (`22.26 MB`) excluded from install-time precache and cached on demand via `ocr-assets-v1` (`CacheFirst`).

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && npm run test:a11y` (with `NO_PROXY=localhost,127.0.0.1`)
- **Status**: **106 passed**, **0 failed**, **0 axe-core violations** across all tested views
- **New Coverage**:
  - `vision-guidance-offline.spec.ts`: Auto-Capture switch, Private/Offline OCR switch, persistence, and 0 axe-core violations.
  - `tactile-brf-and-input.spec.ts`: Offline `.brf` export download + polite live region confirmation, Hardware Emulator simulated braille keys + cursor-routing cells, and 0 axe-core violations.

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Status**: **75 passed**, **1 skipped** (Real BRLTTY daemon test skipped when unreachable; 76 total tests in `13.01s`)
- **New Coverage**:
  - `test_bridge_input.py`: `map_brlapi_key_command` mapping (`FWINLT`, `FWINRT`, `LNUP`, `LNDN`, `ROUTE`) and authenticated WebSocket broadcast from `MockAdapter.inject_input`.

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --release --features custom-protocol` in `pwa/src-tauri` (MSVC x64 environment, `Finished release profile [optimized] target(s) in 3m 09s`)
- **Staged Artifact**: `dist/isvision-desktop-0.5.0-windows-x64.exe`
- **Size**: `19,039,744` bytes (**18.16 MB**)
- **Size Delta vs `v0.4.0-rc` (`8,758,784` bytes / `8.35 MB`)**: `+10,280,960` bytes (**+9.80 MB** compressed, embedding the complete standalone `pwa/dist` bundle including Liblouis WASM/tables and the 8 local `/ocr/` assets: `worker.min.js`, `eng.traineddata.gz`, and 3 LSTM WASM/JS pairs)
- **SHA-256**: `c8c2a8559f038d0200c3d0d7ff38cd6e49d85b4950c26a872ca9ad4116431930` (recorded in `dist/SHA256SUMS.txt`)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared; external blind user cohort pending pilot rollout. |
