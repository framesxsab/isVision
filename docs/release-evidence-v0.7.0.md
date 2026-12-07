# isVision `v0.7.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phase C.1 Release Candidate)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v0.7.0-rc`  
Evaluation Date: 2026-12-07

---

## Executive Summary

`v0.7.0-rc` introduces Phase C.1 (System-Wide Tauri Desktop Global Shortcuts & Safe OS Clipboard Handoff) atop the Phase B foundation, qualified across all runtimes with zero axe-core violations and strict least-privilege IPC:
1. **System-Wide Tauri Global Shortcuts (`CommandOrControl+Alt+R` & `CommandOrControl+Alt+B`)**: Registered cleanly in Rust (`pwa/src-tauri/src/shortcuts.rs`) via `tauri-plugin-global-shortcut` (`v2.4.1`) and `arboard` (`v3.7.0`) inside `#[cfg(desktop)]`, keeping `capabilities/default.json` unchanged (`["core:default"]`).
2. **Conflict-Resilient Registration & Least-Privilege IPC**: Each accelerator registers independently; OS/third-party binding conflicts are logged and surfaced via `get_shortcut_status` rather than failing startup. Exposes `read_clipboard_text` and emits typed events `isvision_global_clipboard_reader` (unminimizes, shows, and focuses the main window, then routes clipboard text through `AccessibleDocument` into Reader) and `isvision_global_clipboard_braille` (pushes Tactile Lab handoff, detects code/math for Grade 1 recommendation, and forwards to ready Braille bridge).
3. **Graceful Browser Fallback & Screen-Reader-Safe Announcements**: In pure Web/PWA sessions, `subscribeDesktopShortcuts` returns a clean no-op and `DeviceDiagnosticsPage.tsx` (`desktop-shortcuts-status`) reports unavailability without throwing. Empty/non-text clipboards (`arboard::Error::ContentNotAvailable`) announce cleanly via `aria-live="polite"` while respecting `screenReaderMode`.

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **SOFTWARE/MOCK QUALIFIED — HARDWARE & EXTERNAL USER PILOT PENDING (0 P0/P1 Software Defects)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && npm test`
- **Status**: **421 passed** across **44 test files** (`0` failed)
- **New Phase C.1 Coverage**:
  - `desktopShortcuts.test.ts` (6 tests): non-Tauri safe no-op fallback, `routeClipboardToReader` `AccessibleDocument` preload + polite live announcement, empty/whitespace/error clipboard handling, `routeClipboardToBraille` (`g1` code detection + Tactile handoff), mock Tauri event subscription/cleanup, and payload normalization.

### Production Build (`npm run build`)
- **Status**: **Passed** (`tsc -b` 0 errors + `copy-liblouis` [38 assets] + `copy-ocr` [8 assets, 22.26 MB] + `copy-pdf` [`pdf.worker.min.mjs`, 1.21 MB] + Vite + Workbox SW)
- **Main Entry Chunk**: `dist/assets/index-BqWqbX7C.js` (`338.49 kB` / `105.90 kB` gzip)
- **Lazy Chunks**: `pdfImporter-B5yjo6TO.js` (`8.45 kB` / `3.49 kB` gzip), `pdf-AVAxhmeW.js` (`501.34 kB` / `150.11 kB` gzip)
- **Workbox Precache**: `39` entries (`1279.65 KiB`)

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && npm run test:a11y` (with `NO_PROXY=localhost,127.0.0.1`)
- **Status**: **110 passed**, **0 failed**, **0 axe-core violations** across all tested views
- **New Coverage**:
  - `desktop-shortcuts.spec.ts` (2 tests): verifies `ShortcutsPage` documents `Ctrl+Alt+R / Cmd+Option+R` and `Ctrl+Alt+B / Cmd+Option+B`, verifies `DeviceDiagnosticsPage` surfaces honest browser fallback status (`desktop-shortcuts-status`), and passes `axe-core` with `0` violations.

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Command**: `python -m unittest discover -s tests` (with `NO_PROXY=localhost,127.0.0.1`)
- **Status**: **75 passed**, **1 skipped** (Real BRLTTY daemon test skipped when unreachable; 76 total tests in `12.544s`)

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --release --features custom-protocol` in `pwa/src-tauri` (MSVC x64 environment, `Finished release profile [optimized] target(s) in 7m 30s`)
- **Staged Artifact**: `dist/isvision-desktop-0.7.0-windows-x64.exe`
- **Size**: `20,282,880` bytes (**19.34 MB**)
- **Size Delta vs `v0.6.0-rc` (`19,548,672` bytes / `18.64 MB`)**: `+734,208` bytes (**+0.70 MB**, embedding `tauri-plugin-global-shortcut v2.4.1`, `arboard v3.7.0`, `shortcuts.rs`, and the updated `pwa/dist` bundle)
- **SHA-256**: `f315f66dac19c288eef98aa54e39f52ba997fa3d51e0fc8866456f0546743e36` (recorded in `dist/SHA256SUMS.txt`)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared; external blind user cohort pending pilot rollout. |
