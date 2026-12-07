# isVision `v0.8.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phase C.1 + C.2 Release Candidate)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v0.8.0-rc`  
Evaluation Date: 2026-12-07

---

## Executive Summary

`v0.8.0-rc` qualifies Phase C.1 and Phase C.2 together across the Web PWA, standalone Windows x64 Tauri Desktop Shell, and Python Companion with zero axe-core violations and unchanged least-privilege IPC:
1. **System-Wide Tauri Global Shortcuts (`CommandOrControl+Alt+R` & `CommandOrControl+Alt+B`, Phase C.1)**: Registered independently in Rust (`pwa/src-tauri/src/shortcuts.rs`) via `tauri-plugin-global-shortcut` (`v2.4.1`) and `arboard` (`v3.7.0`) inside `#[cfg(desktop)]`, keeping `capabilities/default.json` unchanged (`["core:default"]`). Conflicts register resiliently and surface via `get_shortcut_status`, while Web/PWA sessions fall back cleanly to a no-op.
2. **Entry Bundle Hygiene (Phase C.2)**: Deferred eager `AccessibleDocument`, `inputAdapters`, `bridgeClient`, and `bridgeStore` imports behind dynamic `import()` inside `pwa/src/core/platform/desktopShortcuts.ts` and `pwa/src/core/hooks/useDesktopGlobalShortcuts.ts` shortcut handlers, reducing the main entry chunk (`dist/assets/index-*.js`) from `338.49 kB` (`v0.7.0-rc`) to **`288.54 kB`** (`91.33 kB` gzip) without adding dependencies or widening IPC permissions.
3. **Offline-Resilient Voice Command Routing & Local Fallback (Phase C.2)**: Extracted a pure, zero-network/zero-store deterministic parser (`pwa/src/modules/voice-nav/voiceCommandParser.ts`) returning structured match metadata (`matched`, `action`, `confidence`, `reason`, `normalizedTranscript`), short-circuited `resolveVoiceCommand` when offline, and added an accessible **Local / Manual Command Input** fallback (labeled text input, quick command buttons, and `aria-live="polite"` feedback) on `VoiceNavPage.tsx` that preserves `screenReaderMode` speech suppression.

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **SOFTWARE/MOCK QUALIFIED — HARDWARE & EXTERNAL USER PILOT PENDING (0 P0/P1 Software Defects)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && npm test`
- **Status**: **431 passed** across **45 test files** (`0` failed)
- **Voice Benchmark**: `voiceEvaluation.test.ts` — `27` utterances tested, `0.00%` False Execution Rate (`100.0%` benchmark accuracy)
- **New Phase C.2 Coverage**:
  - `voiceCommandParser.test.ts` (10 tests): transcript normalization, core navigation/reader/tactile/speech-stop intents, match reasons (`exact`, `substring`, `word_coverage`, `fuzzy`), empty/unrecognized handling, multi-alternative selection, offline AI resolver bypass, and async dynamic desktop shortcut routing (`routeClipboardToReader` / `routeClipboardToBraille`).
  - `desktopShortcuts.test.ts` (6 tests): updated for async dynamic routing while preserving browser fallback, polite/assertive live announcements, and `g1` code detection assertions.

### Production Build (`npm run build`)
- **Status**: **Passed** (`tsc -b` 0 errors + `copy-liblouis` [38 assets] + `copy-ocr` [8 assets, 22.26 MB] + `copy-pdf` [`pdf.worker.min.mjs`, 1.21 MB] + Vite + Workbox SW)
- **Main Entry Chunk**: `dist/assets/index-Zbubn04k.js` (`288.54 kB` / `91.33 kB` gzip) — down **`49.95 kB`** from `v0.7.0-rc` (`338.49 kB` / `105.90 kB` gzip)
- **Split Lazy Chunks**: `AccessibleDocument-BTiIbYJK.js` (`38.82 kB` / `11.56 kB` gzip), `bridgeClient-Bk5IAeWv.js` (`14.35 kB` / `4.21 kB` gzip), `inputAdapters-adRdGLTd.js` (`1.88 kB` / `1.07 kB` gzip), `bridgeStore-oSdblqss.js` (`0.66 kB` / `0.29 kB` gzip), `pdfImporter-dZPTB5br.js` (`8.60 kB` / `3.56 kB` gzip), `pdf-AVAxhmeW.js` (`501.34 kB` / `150.11 kB` gzip)
- **Workbox Precache**: `43` entries (`1291.06 KiB`)

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && NO_PROXY=localhost,127.0.0.1 npm run test:a11y`
- **Status**: **112 passed**, **0 failed**, **0 axe-core violations** across all tested views
- **New Phase C.2 Coverage**:
  - `voice-nav.spec.ts` (+2 tests, 6 total): verifies the accessible **Local / Manual Command Input** fallback when `SpeechRecognition` is unavailable (`0` axe-core violations), and verifies offline local command execution with `screenReaderMode` enabled (`0` `speechSynthesis.speak` calls, polite live-region feedback, and `0` axe-core violations).

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python -m unittest discover -s tests`
- **Status**: **75 passed**, **1 skipped** (Real BRLTTY daemon test skipped when unreachable; `76` total tests in `10.287s`)

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --release --features custom-protocol` in `pwa/src-tauri` (MSVC x64 environment via `vcvars64.bat`, `Finished release profile [optimized] target(s) in 1m 59s`)
- **Staged Artifact**: `dist/isvision-desktop-0.8.0-windows-x64.exe`
- **Size**: `20,288,000` bytes (**19.35 MB**)
- **Size Delta vs `v0.7.0-rc` (`20,282,880` bytes / `19.34 MB`)**: `+5,120` bytes (`+5.00 KB` / `+0.005 MB`, embedding the Phase C.2 `pwa/dist` bundle with `voiceCommandParser.ts`, `VoiceNavPage` offline fallback, and split chunks)
- **SHA-256**: `13a1fa1005699934bb75189ba0c43897196b960025b2b90c09c48480342c1e99` (recorded in `dist/SHA256SUMS.txt`)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared; external blind user cohort pending pilot rollout. |
