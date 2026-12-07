# isVision `v0.4.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Daily-Usability Release Candidate)  
Product Surface: Web PWA & Windows x64 Desktop Shell  
Release Tag: `v0.4.0-rc`  
Evaluation Date: 2026-12-06

---

## Executive Summary

`v0.4.0-rc` resolves three core daily-usability barriers for blind and low-vision users without adding new npm dependencies or modifying Tauri IPC permissions:
1. **Screen Reader Mode** (`Alt+Shift+S`, Onboarding Step 1, Settings) cleanly suppresses built-in Web Speech TTS so NVDA, JAWS, Narrator, or VoiceOver handle speech without overlap, while keeping `aria-live`, earcons, haptics, and Braille output active.
2. **Simplified 4-Item Primary Navigation** (**Reader**, **AI Vision**, **Tactile Output**, **Settings**) with a collapsed-by-default **Advanced / Developer** disclosure (`aria-expanded`, `aria-controls`, `Enter`/`Space`/`Escape` keyboard operable) while keeping all 16 routes directly accessible.
3. **100% Offline Local File Import & IndexedDB Library** supporting `.md`, `.txt`, `.html` (DOMPurify-sanitized), `.docx`, `.epub` (hardened `STORE` + `DEFLATE` PKZIP reader with zip-slip path traversal rejection and decompression size bounds), and common source code files, with persistent reading position and per-document bookmarks.

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **PRIVATE PILOT READY (0 P0/P1 Software Defects; Physical Hardware & External User Validation Pending)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Status**: 100% Passing (**382 passed** across **37 test files**)
- **New/Expanded Coverage**:
  - `SpeechEngine.test.ts`: Screen Reader Mode TTS suppression, immediate active-speech cancellation, and clean resume.
  - `fileImporter.test.ts`: `.md`, `.txt`, `.html` sanitization, `.docx`, `.epub` (including mixed `STORE` + `DEFLATE` archives), indented source code, unsupported/corrupt rejection, and zip-slip path traversal rejection.
  - `readerLibrary.test.ts`: Persistent IndexedDB document save/list/delete, exact reading position restoration, and per-document bookmarks.

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Status**: 100% Passing (**103 passed**, **0 failed**, **0 axe-core violations** across tested views)
- **New/Expanded Coverage**:
  - `screen-reader-mode.spec.ts`: Onboarding Step 1 switch, Settings switch, and global `Alt+Shift+S` `aria-live="polite"` announcements.
  - `navigation-simplified.spec.ts`: 4-item primary nav count, keyboard toggle of Advanced/Developer disclosure (`Enter`/`Space`/`Escape`), and direct URL access to all secondary/developer routes.
  - `reader-file-library.spec.ts`: Local Markdown import, IndexedDB library persistence & position restoration across reload, bookmarking, deletion, and `aria-live="assertive"` rejection of unsupported files.

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Status**: **73 passed**, **1 skipped** (Real BRLTTY daemon test skipped when hardware/daemon unreachable; 74 total tests discovered in 7.28s)

---

## 2. Packaged Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --release` in `pwa/src-tauri`
- **Artifact**: `pwa/src-tauri/target/release/app.exe`
- **Size**: `8,758,784` bytes (**8.35 MB**)
- **SHA-256**: `A76F75494D7CBCF4A8C2522CDB3B133EB0110EFAB6EA2ECC3CEFF5E54A9B34E5`
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

### Frontend Production Bundle (`npm run build`)
- **PWA Precache**: 36 entries (`714.10 KiB`)
- **Main Chunk**: `dist/assets/index-DeGfZK7i.js` (`281.68 kB` / `89.32 kB` gzip)
- **Reader Chunk**: `dist/assets/ReaderPage-WoUnIT0B.js` (`93.07 kB` / `29.11 kB` gzip)
- **New npm Dependencies**: `0`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Protocol and fixtures verified against mock adapter; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared; external blind user cohort pending pilot rollout. |
