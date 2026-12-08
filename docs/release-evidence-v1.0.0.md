# isVision `v1.0.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phases D.4a + D.4b Release Candidate)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v1.0.0-rc`  
Evaluation Date: 2026-12-08

---

## Executive Summary

`v1.0.0-rc` completes Phases D.4a and D.4b on top of the verified `v0.11.0-rc` baseline across the Web PWA, standalone Windows x64 Tauri Desktop Shell, and Python Companion with zero detected axe-core violations, zero new npm or Rust dependencies, unchanged least-privilege Tauri IPC (`["core:default"]`), and a lean `297.02 kB` main PWA entry bundle:

1. **Open-Source Plugin SDK (`pwa/src/sdk/`, `sdkVersion: "1.0.0"`) & Synthetic Clinical Benchmark Suite (Phase D.4a)**: Defines semver-gated, fault-isolated contracts (`DocumentParserPlugin`, `VisionRecognitionPlugin`, `SpatialCueProfile`, `AssistiveTransportPlugin`), dogfoods built-in adapters (`builtin.offline-ocr`, `builtin.high-stakes-clinical-parser`, `example.clinic-discharge-summary`, and `SpatialCueProfile`s), adds the opt-in Local Vision Model Manager seam (`localModelManager.ts`) with safe WebGPU/WASM SIMD probing and SHA-256 Web Crypto verification, and verifies **18/18** synthetic clinical/stress fixtures + **2/2** discharge summary plugin fixtures (`clinicalEvaluation.test.ts`).
2. **Live `DocumentParserPlugin` & `SpatialCueProfile` Runtime Wiring (Phase D.4b)**: Wires `pluginRegistry` via dynamic `import()` into `fileImporter.ts` and `ReaderPage.tsx` (attaching `parserPluginId` / `parserPluginName` provenance, announcing `"Structured with <pluginName>"` via `aria-live="polite"`, and falling back cleanly on plugin errors). Persists `spatialCueProfileId` in `settingsStore.ts` (schema `v11`) and routes live scaling parameters through the zero-dependency `spatialCueRuntime.ts` pub/sub bridge into `Earcons.ts`, `HapticEngine.ts`, and `SpatialAudio.ts` across 4 built-in profiles (including `builtin.spatial-quiet-haptic`).
3. **Loopback-Only Local VLM Bridge & Follow-Up Visual Q&A (Phase D.4b)**: Implements `builtin.local-vlm-bridge` (`localVlmPlugin.ts`) strictly restricted to `http://127.0.0.1:*` and `http://localhost:*` (rejecting remote hosts, non-HTTP schemes, and embedded credentials, with CSP `connect-src 'self' http://127.0.0.1:* http://localhost:*` in `pwa/index.html`) and automatic fallback to `builtin.offline-ocr` with polite announcements in `useVisionAssistant.ts`. Adds Follow-Up Visual Q&A (`visionFollowUpQa.ts`, `VisionAssistantPage.tsx`) with quick-question chips, deterministic 100% offline OCR Q&A fallback, explicit zero-fabrication refusal (`"Not found in the captured text; verify with a caregiver or pharmacist."`), and volatile memory wipe via `clearVisionQaHistory()` in `endKioskSessionAndWipe()` (`Alt+Shift+W`).

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **SOFTWARE/MOCK QUALIFIED — HARDWARE & EXTERNAL USER PILOT PENDING (0 P0/P1 Software Defects)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && node node_modules\vitest\vitest.mjs run --pool=forks --poolOptions.forks.maxForks=2`
- **Status**: **486 passed** across **56 test files** (`0` failed, `30.84s`)
- **Voice Benchmark**: `voiceEvaluation.test.ts` — `27` utterances tested, `0.00%` False Execution Rate (`100.0%` benchmark accuracy)
- **Clinical Benchmark**: `clinicalEvaluation.test.ts` — `18` synthetic clinical/extractor/stress fixtures (`16/16` kind accuracy `100.0%`, `15/15` Rx field accuracy `100.0%`, `10/10` safety banners, `2/2` low-confidence pharmacist warnings, `4/4` lab tables, `3/3` receipts, `3/3` malformed inputs safely ignored) + `2/2` discharge summary SDK fixtures
- **New Phase D.4a / D.4b Coverage**:
  - `pluginRegistry.test.ts` (4 tests): verifies SDK registration, semver gate, fault-isolated sync/async failure isolation, and built-in/discharge parser execution.
  - `localModelManager.test.ts` (4 tests): verifies safe WebGPU/WASM probe fallbacks, Kiosk persistent-cache blocking, and Web Crypto SHA-256 verification.
  - `localVlmPlugin.test.ts` (4 tests): verifies loopback-only URL validation (rejecting remote domains, private LAN IPs, cloud metadata IPs, spoofed hostnames, embedded credentials, and non-HTTP schemes), Ollama/OpenAI schema parsing, unreachable handling, and `AbortController` timeouts.
  - `visionFollowUpQa.test.ts` (5 tests): verifies offline deterministic answers for dosage, expiry, warnings, Rx#, totals, subtotal, and tax, honest `"Not found..."` refusal when absent, Local VLM routing + offline fallback, and `endKioskSessionAndWipe()` cleanup.
  - `fileImporter.test.ts` (12 tests): adds verification that `clinicDischargeSummaryPlugin` runs on synthetic discharge summaries, crashing custom plugins fall back cleanly, and ordinary `.md`/`.txt` files retain native parsing.
  - `stateMigration.test.ts` (13 tests): adds `settingsStore` `v10 -> v11` migration verification and live `SpatialCueProfile` parameter propagation across `Earcons`, `HapticEngine`, and `SpatialAudio`.

### Production Build (`prebuild` + `tsc -b` + `vite-build.mjs`)
- **Status**: **Passed** (`check-env` ok + `copy-liblouis` [38 assets] + `copy-ocr` [8 assets, `22.26 MB`] + `copy-pdf` [`pdf.worker.min.mjs`, `1.21 MB`] + `tsc -b` 0 errors + `GOMAXPROCS=1` Vite + Workbox SW)
- **Main Entry Chunk**: `dist/assets/index-CL1yoi8_.js` (`297,020` bytes / **`297.02 kB`** raw, `93.86 kB` gzip) — **`+4.58 kB`** vs `292.44 kB` Phase D.4a baseline (`+4.67 kB` vs `v0.11.0-rc` `292.35 kB`)
- **Lazy Phase D.4 Chunks**:
  - `dist/assets/localModelManager-g8XgULJg.js` (`2.82 kB` raw, `1.35 kB` gzip)
  - `dist/assets/localVlmPlugin-BIS0aumV.js` (`6.40 kB` raw, `2.71 kB` gzip)
  - `dist/assets/visionFollowUpQa-BtKUrXhx.js` (`8.18 kB` raw, `2.79 kB` gzip)
  - `dist/assets/pluginRegistry-CIfit7pb.js` (`13.02 kB` raw, `4.20 kB` gzip)
- **Workbox Precache**: `57` entries (`1457.73 KiB`)

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && NO_PROXY=localhost,127.0.0.1 node node_modules\@playwright\test\cli.js test --workers=2` (against managed `vite preview`)
- **Status**: **126 passed**, **0 failed**, **0 detected axe-core violations** across all tested views (`2m19s`)
- **New Phase D.4a / D.4b Coverage**:
  - `v100-sdk-model-manager.spec.ts` (2 tests): verifies Settings SDK plugin list, opt-in local model catalog (`Not Installed`), `SpatialCueProfile` switcher, Kiosk privacy guard, and `DeviceDiagnosticsPage` WebGPU/WASM probe (`0` axe-core violations).
  - `v100-sdk-runtime-wiring.spec.ts` (3 tests): verifies Reader invokes `clinicDischargeSummaryPlugin` on uploaded discharge summary and announces via `aria-live="polite"`, AI Vision Follow-Up Visual Q&A answers deterministically offline, refuses fabrication, and wipes cleanly on `Alt+Shift+W`, and `SpatialCueProfile` persists across reload while Local VLM rejects remote URLs and 4-item primary navigation holds (`0` axe-core violations).

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python -m unittest discover -s tests`
- **Status**: **81 passed**, **1 skipped** (Real BRLTTY daemon test skipped when unreachable; `82` total tests in `10.217s`)

### Rust Unit Tests (`pwa/src-tauri`)
- **Command**: `cargo test --manifest-path pwa\src-tauri\Cargo.toml --offline -j 1` (inline VS 2019 `vcvars64.bat`)
- **Status**: **12 passed**, **0 failed** (`os_inspector::tests` 5/5 + `supervisor::tests` 7/7)

### Automated Release Preflight (`python scripts/verify_release_preflight.py`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python scripts/verify_release_preflight.py`
- **Status**: **PASSED (`0` error(s))** — verified `isvision-desktop-1.0.0-windows-x64.exe` (`20,446,208` bytes) SHA-256 checksum in `dist/SHA256SUMS.txt` and offline runtime asset directories (`tables/`: `36` files, `ocr/`: `8` files, `pdf/`: `1` file). Superseded pre-release binaries (`0.8.0`–`0.11.0`) pruned from `dist/`.

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --manifest-path pwa\src-tauri\Cargo.toml --release --features custom-protocol --offline -j 1` (inline VS 2019 `vcvars64.bat`, `Finished release profile [optimized] target(s) in 6m 09s`)
- **Staged Artifact**: `dist/isvision-desktop-1.0.0-windows-x64.exe`
- **Size**: `20,446,208` bytes (**`19.50 MB`**)
- **Size Delta vs `v0.11.0-rc` (`20,427,776` bytes / `19.48 MB`)**: `+18,432` bytes (`+18.00 KB` / `+0.02 MB`, embedding the Phase D.4a + D.4b `pwa/dist` bundle)
- **SHA-256**: `1f290c233fa047892a66bbf3a78cd64c7c5681bce68c92309b8b1b0f412e240b` (recorded in `dist/SHA256SUMS.txt`)
- **IPC Capabilities**: `["core:default"]` (unchanged)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared in [`docs/pilot-validation-runbook.md`](pilot-validation-runbook.md); external blind user cohort pending pilot rollout. |
