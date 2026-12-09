# isVision `v1.1.2-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Beta Parity Polish & Desktop Release)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v1.1.2-rc`  
Evaluation Date: 2026-12-09

---

## Executive Summary

`v1.1.2-rc` closes the Reader library edge cases, adds a zero-telemetry redacted diagnostic snapshot for beta testers, and brings the Windows x64 Tauri desktop binary into full parity with the `v1.1.1` + `v1.1.2` Web PWA on top of `fbe47b5` with zero new npm or Rust dependencies, unchanged least-privilege Tauri IPC (`["core:default"]`), and `0` axe-core violations:

1. **Reader Library Hygiene (`pwa/src/modules/reader/readerLibrary.ts`, `ReaderPage.tsx`)**: Adds `CURRENT_PARSER_VERSION = 2` so stale pre-`v1.1.1` library entries automatically re-parse and strip false-positive prepended medication blocks when opened, preserves true `.md` extensions instead of `.txt`, deduplicates identical re-imports via deterministic FNV-1a content hashing (`computeContentHash`), disambiguates modified same-filename re-imports with timestamps, and exposes a manual `"Re-parse"` action (`data-testid="reader-library-reparse"`).
2. **Zero-Telemetry Redacted Diagnostic Snapshot (`pwa/src/core/diagnostics/redactedSnapshot.ts`, `SettingsPage.tsx`)**: Adds pure allowlisted `buildRedactedDiagnosticSnapshot()` + `collectRedactedDiagnosticSnapshot()` capturing only `appVersion` (`1.1.2`), `platformRuntime` (`web-pwa` / `tauri-desktop`), `userAgent`, viewport dimensions, media preferences, accessibility settings, speech synthesis status (`supported`, `voiceCount`), offline readiness booleans, and hardware capability booleans — strictly excluding document contents, filenames, URLs, personal vault items, notes, or local file paths — wired into **Settings → System & Developer Settings → Release Candidate Diagnostics & Health** (`data-testid="copy-redacted-diagnostics"`).
3. **Windows x64 Desktop Parity**: Rebuilds `isvision-desktop-1.1.2-windows-x64.exe` embedding the `v1.1.2` PWA production bundle with `pwa/src-tauri/capabilities/default.json` unchanged (`["core:default"]`) and zero Rust runtime permission changes.

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **DEVICE-TESTED: BLOCKED (Real Braille Display Not Available) | USER-VALIDATED: UNVALIDATED (0 external participants)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && node node_modules\vitest\vitest.mjs run --pool=forks --poolOptions.forks.maxForks=2`
- **Status**: **516 passed** across **60 test files** (`0` failed, `22.59s`)
- **Voice Benchmark**: `voiceEvaluation.test.ts` — `27` utterances tested, `0.00%` False Execution Rate (`100.0%` benchmark accuracy)
- **Clinical Benchmark**: `clinicalEvaluation.test.ts` — `18` synthetic clinical/extractor/stress fixtures (`16/16` kind accuracy `100.0%`, `15/15` Rx field accuracy `100.0%`, `10/10` safety banners, `2/2` low-confidence pharmacist warnings, `4/4` lab tables, `3/3` receipts, `3/3` malformed inputs safely ignored) + `2/2` discharge summary SDK fixtures
- **New `v1.1.2` Coverage**:
  - `readerLibrary.test.ts` (`6` tests): verifies stale pre-`v1.1.2` entry auto-upgrade (`parserVersion: 2`), removal of false-positive prepended medication blocks, `.md` extension restoration, identical re-import deduplication, and modified same-filename timestamp disambiguation.
  - `redactedSnapshot.test.ts` (`2` tests): verifies `appVersion: "1.1.2"` allowlist fields across `web-pwa` and `tauri-desktop` and verifies sensitive inputs (`documentText`, `fileName`, `url`, `vaultItems`, `notes`, `localPath`, `lastSession`) never leak into serialized snapshots.

### Production Builds (`prebuild` + `tsc -b` + `vite-build.mjs`)
- **Subpath `/isVision/` Build**: **Passed** (`dist/assets/index-93LVpxHw.js` `304.63 kB` raw / `96.05 kB` gzip; `0` double slashes in `dist/index.html`, `dist/404.html`, `dist/manifest.webmanifest`; `36` Liblouis tables, `8` OCR assets, `1` PDF worker).
- **Default `/` Build**: **Passed** (`dist/assets/index-CwGBL3Jv.js` `304.59 kB` raw / `96.04 kB` gzip — **`+0.03 kB`** vs `v1.1.1` `304.56 kB`; Workbox precache `58` entries / `1473.04 KiB`).

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && NO_PROXY=localhost,127.0.0.1 node node_modules\@playwright\test\cli.js test --workers=2` (against managed `vite preview`)
- **Status**: **139 passed**, **0 failed**, **0 detected axe-core violations** across all tested routes (`1.9m`)
- **New `v1.1.2` Coverage**:
  - `v112-library-diagnostics.spec.ts` (`3` tests): verifies Reader library deduplication, `.md` extension preservation, modified-import disambiguation, and `Re-parse` button; verifies `"Copy Redacted Diagnostic Snapshot"` (`appVersion: "1.1.2"`, `AriaLive` polite status, zero leaked sensitive user data, clipboard-blocked fallback textarea) with `0` axe-core violations.

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python -m unittest discover -s tests`
- **Status**: **81 passed**, **1 skipped** (real BRLTTY daemon test skipped when hardware/daemon unavailable; `82` total tests in `7.087s`)

### Rust Unit Tests (`pwa/src-tauri`)
- **Command**: `cargo test --manifest-path pwa\src-tauri\Cargo.toml --offline -j 1` (inline VS 2019 `vcvars64.bat`)
- **Status**: **12 passed**, **0 failed** (`os_inspector::tests` 5/5 + `supervisor::tests` 7/7)

### Automated Release Preflight (`python scripts/verify_release_preflight.py`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python scripts/verify_release_preflight.py`
- **Status**: **PASSED (`0` error(s))** — verified `isvision-desktop-1.1.2-windows-x64.exe` (`20,454,400` bytes) SHA-256 checksum in `dist/SHA256SUMS.txt` and offline runtime asset directories (`tables/`: `36` files, `ocr/`: `8` files, `pdf/`: `1` file).

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --manifest-path pwa\src-tauri\Cargo.toml --release --features custom-protocol --offline -j 1` (inline VS 2019 `vcvars64.bat`, `Finished release profile [optimized] target(s) in 4m 05s`)
- **Staged Artifact**: `dist/isvision-desktop-1.1.2-windows-x64.exe`
- **Size**: `20,454,400` bytes (**`19.51 MB`**)
- **Size Delta vs `v1.0.0-rc` (`20,446,208` bytes / `19.50 MB`)**: `+8,192` bytes (`+8.00 KB`)
- **SHA-256**: `30b5c855b945911dd632c7215b861a8c4abb9995c50723d09de2ae6ac8892426` (recorded in `dist/SHA256SUMS.txt`)
- **IPC Capabilities**: `["core:default"]` (unchanged)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **BLOCKED** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **UNVALIDATED** | 15-task pilot protocol prepared in [`docs/pilot-validation-runbook.md`](pilot-validation-runbook.md); 0 external participants recruited yet. |
