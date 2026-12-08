# isVision `v0.10.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phase D.2 Release Candidate)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v0.10.0-rc`  
Evaluation Date: 2026-12-08

---

## Executive Summary

`v0.10.0-rc` qualifies Phase D.2 on top of the verified `v0.9.0-rc` baseline across the Web PWA, standalone Windows x64 Tauri Desktop Shell, and Python Companion with zero axe-core violations, zero new npm dependencies, only `uiautomation = "0.25"` (`v0.25.3`) under `[target.'cfg(windows)'.dependencies]`, and unchanged least-privilege IPC (`["core:default"]`):

1. **Dedicated-Thread Win32 UI Automation Inspector (`os_inspector.rs`)**: Runs all `UIAutomation` COM calls strictly on a dedicated background MTA thread (never on Tauri's WebView2 UI thread). Starts OFF by default and parks on a `Condvar` with zero polling overhead when idle; when toggled ON, polls the cursor at ~130 ms intervals, deduplicates hovered controls by stable runtime/geometry identity (`ElementDeduplicator`) before emitting `isvision_os_element_hovered`, normalizes coordinates against virtual screen bounds (`[0..1]`), and redacts password fields (`is_password` or password-like inputs) to `"Password field (content hidden)"`. Non-Windows builds compile cleanly with honest unsupported fallback stubs.
2. **System-Wide Global Toggle (`shortcuts.rs`, `lib.rs`)**: Registers conflict-resilient `CommandOrControl+Alt+I` (`Ctrl+Alt+I / Cmd+Option+I`) in `shortcuts.rs` to toggle OS-wide inspection from anywhere on Windows and emit `isvision_os_inspector_state`, alongside read-only `start_os_inspector`, `stop_os_inspector`, and `get_os_inspector_status` Tauri commands and clean thread shutdown on exit.
3. **Frontend OS-Wide Explorer, Audio/Haptics & Kiosk Wipe (`osInspector.ts`, `OsInspectorPanel.tsx`, `TouchExplorerPage.tsx`, `DeviceDiagnosticsPage.tsx`)**: Adds a lazy-split `osInspector.ts` bridge with an honest Web/PWA fallback (`supported: false`), an **OS-Wide Explorer** tab (`touch-mode-os`) in Touch Explorer featuring a live control card, boundary enter earcons (`Earcons.boundaryEnter()`), stereo `SpatialAudio`, haptics, `aria-live="polite"` announcements respecting `screenReaderMode`, a volatile 5-item trail cleared immediately by Clinic Kiosk `Alt+Shift+W` (`stopOsInspectorAndWipe()`), hotkey documentation on `ShortcutsPage`, and inspector telemetry on `DeviceDiagnosticsPage`.

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **SOFTWARE/MOCK QUALIFIED — HARDWARE & EXTERNAL USER PILOT PENDING (0 P0/P1 Software Defects)**

---

## 1. Automated Software Evidence

### Rust Unit Tests & Desktop Release Check
- **Command**: `cargo test --manifest-path pwa\src-tauri\Cargo.toml --offline -j 1` (MSVC x64 via VS 2019 `vcvars64.bat`)
- **Status**: **12 passed**, **0 failed** (`Finished test profile in 13.53s`)
- **Phase D.2 Coverage (`os_inspector::tests`, 5 tests)**:
  - `default_status_is_opt_in_off_with_130ms_poll`
  - `manager_starts_off_and_stops_cleanly`
  - `deduplicator_suppresses_identical_elements_and_resets`
  - `password_fields_are_always_redacted`
  - `normalize_screen_point_clamps_single_and_multi_monitor_bounds`
- **Supervisor Coverage (`supervisor::tests`, 7 tests)**: All 7 passed.

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && npm test`
- **Status**: **450 passed** across **48 test files** (`0` failed)
- **Voice Benchmark**: `voiceEvaluation.test.ts` — `27` utterances tested, `0.00%` False Execution Rate (`100.0%` benchmark accuracy)
- **New / Updated Phase D.2 Coverage**:
  - `osInspector.test.ts` (5 tests): verifies Web/PWA fallback (`supported: false`), native and heuristic password redaction (`"Password field (content hidden)"`), window/control-type boundary transition detection, `screenReaderMode` TTS suppression, and 5-item volatile trail cap + `endKioskSessionAndWipe()` cleanup.
  - `desktopShortcuts.test.ts` (6 tests): verifies all 3 desktop global shortcuts (`CommandOrControl+Alt+R`, `CommandOrControl+Alt+B`, `CommandOrControl+Alt+I`) and honest browser fallback.

### Production Build (`npm run build`)
- **Status**: **Passed** (`tsc -b` 0 errors + `copy-liblouis` [38 assets] + `copy-ocr` [8 assets, 22.26 MB] + `copy-pdf` [`pdf.worker.min.mjs`, 1.21 MB] + Vite + Workbox SW)
- **Main Entry Chunk**: `dist/assets/index-CmQV0NQA.js` (`291,869` bytes / **`291.87 kB`** raw, `92.29 kB` gzip) — **`+301` bytes** (`+0.29 KiB` / `+0.10%`) vs `v0.9.0-rc` (`291,568` bytes / `291.57 kB`)
- **Lazy Phase D.2 Chunk**: `dist/assets/osInspector-Lsfr7T6c.js` (`5,230` bytes / `5.23 kB` raw, `1.92 kB` gzip)
- **Workbox Precache**: `47` entries (`1349.53 KiB`)

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && NO_PROXY=localhost,127.0.0.1 node node_modules\@playwright\test\cli.js test --workers=2`
- **Status**: **118 passed**, **0 failed**, **0 axe-core violations** across all tested views (`1.8m`)
- **New Phase D.2 Coverage (`v0100-os-inspector.spec.ts`, 3 tests)**:
  - Verifies `TouchExplorerPage` defaults to Sandbox, switches cleanly to **OS-Wide Explorer**, displays honest Web/PWA fallback notice, live card, and volatile trail with `0` axe-core violations.
  - Verifies `ShortcutsPage` lists `Ctrl+Alt+I / Cmd+Option+I` with `0` axe-core violations.
  - Verifies `DeviceDiagnosticsPage` renders `os-inspector-diagnostics` (`130 ms` poll config, `CommandOrControl+Alt+I`) with `0` axe-core violations.

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python -m unittest discover -s tests`
- **Status**: **81 passed**, **1 skipped** (Real BRLTTY daemon test skipped when unreachable; `82` total tests in `9.562s`)

### Automated Release Preflight (`python scripts/verify_release_preflight.py`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python scripts/verify_release_preflight.py`
- **Status**: **PASSED (`0` error(s))** — verified SHA-256 checksums for `isvision-desktop-0.8.0-windows-x64.exe`, `isvision-desktop-0.9.0-windows-x64.exe`, and `isvision-desktop-0.10.0-windows-x64.exe`, plus offline runtime asset directories (`tables/`: 36 files, `ocr/`: 8 files, `pdf/`: 1 file).

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --release --features custom-protocol --offline -j 1` in `pwa/src-tauri` (MSVC x64 environment via VS 2019 `vcvars64.bat`, `Finished release profile [optimized] target(s) in 13m 44s`)
- **Staged Artifact**: `dist/isvision-desktop-0.10.0-windows-x64.exe`
- **Size**: `20,413,952` bytes (**19.47 MB**)
- **Size Delta vs `v0.9.0-rc` (`20,303,872` bytes / `19.36 MB`)**: `+110,080` bytes (`+107.50 KB` / `+0.11 MB`, adding `uiautomation v0.25.3` Win32 UI Automation inspector and the Phase D.2 `pwa/dist` bundle)
- **SHA-256**: `8f5b866d9dd941c1f2218611fb55f7afd76567512d74b54e77bdda2c0b234084` (recorded in `dist/SHA256SUMS.txt`)
- **IPC Capabilities**: `["core:default"]` (unchanged)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared; external blind user cohort pending pilot rollout. |
