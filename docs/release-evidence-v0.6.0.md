# isVision `v0.6.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phase B Complete Release Candidate)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v0.6.0-rc`  
Evaluation Date: 2026-12-07

---

## Executive Summary

`v0.6.0-rc` completes Phase B across the Web PWA, standalone Tauri Windows x64 Desktop Shell, and Python Companion while preserving zero axe-core violations and strict least-privilege IPC:
1. **Smart Camera Framing Guidance & 100% Offline OCR Fallback (Phase B.1)**: Pure `frameAnalyzer.ts` evaluates brightness, Laplacian sharpness, and motion stability at ~2.5 FPS with debounced `aria-live="polite"` guidance (respecting `screenReaderMode`) and optional **Auto-Capture when steady**; `offlineOcrProvider.ts` runs Tesseract.js v7 locally from `/ocr/` assets with a **Private / Offline OCR Only** toggle and automatic offline fallback.
2. **Standard `.brf` Export & Bidirectional Braille Input (Phase B.2)**: `brfExporter.ts` exports 40/80-cell NABCC ASCII `.brf` files (`\r\n` endings, 25-line `\f` page breaks) 100% client-side, paired with typed `BrailleInputEvent` (`pan_left`, `pan_right`, `prev_block`, `next_block`, `route_cursor`) across WebSocket, Tauri `isvision_bridge_input`, Python BrlAPI mapping, and Hardware Emulator simulation controls.
3. **Three-Tier Local PDF Import (Phase B.3)**: Dynamically imported `pdfjs-dist` (`GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs"`, zero CDN calls) classifies and imports local PDFs (up to 25 MB) into `AccessibleDocument`: **Tier 1** Tagged PDF (`page.getStructTree()`), **Tier 2** Untagged reading-order fallback with polite notice, and **Tier 3** Scanned/Image-Only classification with cancellable on-device Offline OCR handoff (10-page cap).
4. **Expanded Offline Liblouis Tables & Structural Math AST Navigation (Phase B.4)**: Bundled 38 local Liblouis assets into `/tables/`, adding **8-Dot Computer Braille** (`en-comp8`), **Spanish Grade 1** (`es-g1`), **Hindi/Devanagari Grade 1** (`hi-g1`), and **Nemeth Math** (`nemeth`) alongside non-intrusive code/math quick-switch controls; added zero-dependency recursive-descent `mathAst.ts` (LaTeX & MathML) with interactive `Enter` / `Escape` / `Backspace` / `ArrowLeft` / `ArrowRight` sub-expression zoom navigation and `aria-live="polite"` breadcrumbs in Structured Reader.

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **SOFTWARE/MOCK QUALIFIED — HARDWARE & EXTERNAL USER PILOT PENDING (0 P0/P1 Software Defects)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && npm test`
- **Status**: **415 passed** across **43 test files** (`0` failed)
- **New Phase B.3 + B.4 Coverage**:
  - `pdfImporter.test.ts` (5 tests): `/pdf/pdf.worker.min.mjs` enforcement, Tier 1 tagged roles (`H1`–`H6`, `P`, `L`/`LI`, `Table`, `Code`), Tier 2 untagged reading-order extraction, Tier 3 scanned PDF classification, and password/corrupt/oversized rejection.
  - `mathAst.test.ts` (6 tests): nested fractions, square/nth roots, exponents/subscripts (`subsup` squared/cubed), 2x2 matrices with row/column coordinates, MathML markup, zoom-in/step-out/sibling traversal, and malformed LaTeX fallback.
  - `liblouisAdapter.test.ts` (6 tests): verifies every `LIBLOUIS_TABLES` chain (`en-g2`, `en-g1`, `fr-g2`, `de-g2`, `en-comp8`, `es-g1`, `hi-g1`, `nemeth`) loads from `public/tables/` with zero missing includes and translates non-empty Unicode Braille (including 8-dot computer delimiters).

### Production Build (`npm run build`)
- **Status**: **Passed** (`tsc -b` 0 errors + `copy-liblouis` [38 assets] + `copy-ocr` [8 assets, 22.26 MB] + `copy-pdf` [`pdf.worker.min.mjs`, 1.21 MB] + Vite + Workbox SW)
- **Main Entry Chunk**: `dist/assets/index-6zRXoHIL.js` (`281.91 kB` / `89.41 kB` gzip)
- **Lazy Chunks**: `pdfImporter-B5JG6_1h.js` (`8.53 kB` / `3.53 kB` gzip), `pdf-AVAxhmeW.js` (`501.34 kB` / `150.11 kB` gzip)
- **Workbox Precache**: `41` entries (`1274.78 KiB`); local `/ocr/` (`22.26 MB`) and `/pdf/` (`1.21 MB`) assets excluded from install-time precache and served on demand via `CacheFirst` runtime caching (`ocr-assets-v1`, `pdf-assets-v1`).

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && npm run test:a11y` (with `NO_PROXY=localhost,127.0.0.1`)
- **Status**: **108 passed**, **0 failed**, **0 axe-core violations** across all tested views
- **New Coverage**:
  - `reader-pdf-import.spec.ts`: local `.pdf` import into `AccessibleDocument`, Library persistence, untagged notice, and 0 axe-core violations.
  - `reader-math-navigation.spec.ts`: Markdown `$$...$$` math import, zoom into fraction/exponent sub-expressions via toolbar buttons and keyboard (`Enter`, `ArrowRight`, `ArrowLeft`, `Escape`), breadcrumb announcements, and 0 axe-core violations.
  - `tactile-language.spec.ts`: expanded 7-table Liblouis selector, `8-Dot Computer Braille` code quick-switch, and 0 axe-core violations.

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Command**: `python -m unittest discover -s tests` (with `NO_PROXY=localhost,127.0.0.1`)
- **Status**: **75 passed**, **1 skipped** (Real BRLTTY daemon test skipped when unreachable; 76 total tests in `11.829s`)

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --release --features custom-protocol` in `pwa/src-tauri` (MSVC x64 environment, `Finished release profile [optimized] target(s) in 2m 13s`)
- **Staged Artifact**: `dist/isvision-desktop-0.6.0-windows-x64.exe`
- **Size**: `19,548,672` bytes (**18.64 MB**)
- **Size Delta vs `v0.5.0-rc` (`19,039,744` bytes / `18.16 MB`)**: `+508,928` bytes (**+0.49 MB** compressed, embedding the complete standalone `pwa/dist` bundle including Liblouis WASM + 38 table assets, `/ocr/`, `/pdf/pdf.worker.min.mjs`, and `pdfjs-dist` chunk)
- **SHA-256**: `ad1a319c162cbc92ec17727d309f1fe4bb021967c01b285c37ce1bb2289058f3` (recorded in `dist/SHA256SUMS.txt`)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared; external blind user cohort pending pilot rollout. |
