# isVision `v0.9.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phase D.1 Release Candidate)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v0.9.0-rc`  
Evaluation Date: 2026-12-07

---

## Executive Summary

`v0.9.0-rc` qualifies Phase D.1 on top of the `v0.8.0-rc` baseline (`commit 63304aa`) across the Web PWA, standalone Windows x64 Tauri Desktop Shell, and Python Companion with zero axe-core violations, zero new npm or Rust dependencies, and unchanged least-privilege IPC (`["core:default"]`):

1. **OCR Spatial Bounding Boxes & Interactive Touch-to-Explore**: `pwa/src/core/ai/offlineOcrProvider.ts` requests structured layout blocks (`{ blocks: true }`) from `tesseract.js` v7 and returns normalized `[0..1]` line/word bounding boxes (`x0`, `y0`, `x1`, `y1`, `text`, `confidence`) alongside `text` and `imageDimensions`. `OcrDocumentSurface.tsx`, `TouchExplorerPage.tsx`, and `VisionAssistantPage.tsx` expose **Explore Layout by Touch / Pointer** and **Captured Document Layout** modes with boundary enter/leave earcons (`Earcons.ts`), haptic pulses, stereo spatial audio cues, `aria-live="polite"` announcements (honoring `screenReaderMode`), and full keyboard parity (`ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight`, `Home` / `End`, `Enter` / `Space`).
2. **High-Stakes Medication, Clinical Lab & Receipt Extractors**: `pwa/src/core/document/structuredExtractors.ts` provides pure, deterministic, zero-network extractors for prescription labels (medication name/strength, dosage instructions, expiry/discard dates, Rx#, refills, warning lines, low-confidence and pharmacist verification banners), clinical lab tables (numeric rows, explicit/range out-of-range flags, follow-up dates), and receipts/invoices (merchant, date, line items, subtotal, tax, total). `HighStakesSummaryPanel.tsx`, `ReaderPage.tsx`, and `VisionAssistantPage.tsx` prepend priority **Key Highlights** to `AccessibleDocument` and offer one-click `.brf` and plain-text `.txt` export.
3. **Zero-Persistence Shared / Clinic Kiosk Mode**: `settingsStore.ts` (schema v10), `SettingsPage.tsx`, `readerLibrary.ts`, `inputAdapters.ts`, `kioskSession.ts`, `KioskSessionBar.tsx`, and `useKioskModeHotkey.ts` add `kioskMode` under **Shared / Clinic Kiosk Privacy**. Enabling Kiosk Mode automatically enforces `screenReaderMode` and `offlineOcrOnly`, blocks IndexedDB and `sessionStorage` writes in favor of volatile memory, and exposes a prominent **End Session & Wipe Data** action (`Alt+Shift+W`) with `aria-live="polite"` confirmation.

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **SOFTWARE/MOCK QUALIFIED — HARDWARE & EXTERNAL USER PILOT PENDING (0 P0/P1 Software Defects)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && npm test`
- **Status**: **445 passed** across **47 test files** (`0` failed)
- **Voice Benchmark**: `voiceEvaluation.test.ts` — `27` utterances tested, `0.00%` False Execution Rate (`100.0%` benchmark accuracy)
- **New / Updated Phase D.1 Coverage**:
  - `offlineOcrProvider.test.ts` (10 tests): verifies `{ blocks: true }` invocation, nested `blocks -> paragraphs -> lines -> words` normalized `[0..1]` extraction, inferred dimension fallback, and offline OCR routing.
  - `structuredExtractors.test.ts` (8 tests): verifies prescription labels, low-confidence pharmacist verification warnings, clinical lab tables (explicit + numeric out-of-range detection and follow-up dates), receipts/invoices, idempotent `AccessibleDocument` Key Highlights prepending/stripping, NABCC `.brf` summary export, and empty/malformed/benchmark-table negative cases.
  - `kioskSession.test.ts` (4 tests): verifies `kioskMode` auto-enforcement of `screenReaderMode` and `offlineOcrOnly`, IndexedDB write suppression in `readerLibrary.ts`, volatile-only `inputAdapters.ts` handoffs, and full `endKioskSessionAndWipe()` cleanup.

### Production Build (`npm run build`)
- **Status**: **Passed** (`tsc -b` 0 errors + `copy-liblouis` [38 assets] + `copy-ocr` [8 assets, 22.26 MB] + `copy-pdf` [`pdf.worker.min.mjs`, 1.21 MB] + Vite + Workbox SW)
- **Main Entry Chunk**: `dist/assets/index-C0XG_wPB.js` (`291,568` bytes / **`291.57 kB`** raw, `92.19 kB` gzip) — **`+3,033` bytes** (`+2.96 KiB` / `+1.05%`) vs `v0.8.0-rc` (`288,535` bytes)
- **Split Phase D.1 & Lazy Chunks**: `OcrDocumentSurface-MRl29xHy.js` (`8.36 kB` / `3.38 kB` gzip), `HighStakesSummaryPanel-D24-FZkF.js` (`17.93 kB` / `6.48 kB` gzip), `ocrLayoutSession-DOzjty6m.js` (`1.90 kB` / `0.88 kB` gzip), `offlineOcrProvider-B_t3p3K4.js` (`4.91 kB` / `2.06 kB` gzip), `AccessibleDocument-BTiIbYJK.js` (`38.82 kB` / `11.56 kB` gzip), `pdf-AVAxhmeW.js` (`501.34 kB` / `150.11 kB` gzip)
- **Workbox Precache**: `46` entries (`1334.11 KiB`)

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && NO_PROXY=localhost,127.0.0.1 npm run test:a11y`
- **Status**: **115 passed**, **0 failed**, **0 axe-core violations** across all tested views (`47.6s`)
- **New Phase D.1 Coverage (`v090-phase-d1.spec.ts`, 3 tests)**:
  - Verifies Touch-to-Explore on captured OCR layout via pointer hover and 2D arrow-key navigation with `0` axe-core violations.
  - Verifies High-Stakes Prescription extraction, safety verification banner, priority Key Highlights block, and `.brf` / `.txt` export controls in Reader with `0` axe-core violations.
  - Verifies Shared / Clinic Kiosk Mode privacy defaults, zero IndexedDB persistence, and `Alt+Shift+W` session wipe with `aria-live="polite"` confirmation and `0` axe-core violations.

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python -m unittest discover -s tests`
- **Status**: **81 passed**, **1 skipped** (Real BRLTTY daemon test skipped when unreachable; `82` total tests in `9.152s`)

### Automated Release Preflight (`python scripts/verify_release_preflight.py`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python scripts/verify_release_preflight.py`
- **Status**: **PASSED (`0` error(s))** — verified SHA-256 checksums for `isvision-desktop-0.8.0-windows-x64.exe` and `isvision-desktop-0.9.0-windows-x64.exe`, plus offline runtime asset directories (`tables/`: 36 files, `ocr/`: 8 files, `pdf/`: 1 file).

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --release --features custom-protocol` in `pwa/src-tauri` (MSVC x64 environment via `vcvars64.bat`, `Finished release profile [optimized] target(s) in 2m 11s`)
- **Staged Artifact**: `dist/isvision-desktop-0.9.0-windows-x64.exe`
- **Size**: `20,303,872` bytes (**19.36 MB**)
- **Size Delta vs `v0.8.0-rc` (`20,288,000` bytes / `19.35 MB`)**: `+15,872` bytes (`+15.50 KB` / `+0.01 MB`, embedding the Phase D.1 `pwa/dist` bundle with Touch-to-Explore OCR layout, high-stakes extractors, and Clinic Kiosk Mode)
- **SHA-256**: `d10ed95745604916f67a3314283fbde44451d214d8dc06a54017d7fa75c83747` (recorded in `dist/SHA256SUMS.txt`)
- **IPC Capabilities**: `["core:default"]` (unchanged)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared; external blind user cohort pending pilot rollout. |
