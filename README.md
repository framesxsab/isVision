# isVision (`v1.0.1`)

An open-source, offline-capable accessibility platform for blind and visually impaired users — combining structured document reading, Liblouis braille translation, camera & local OCR/VLM assistance, OS-wide cursor exploration, personal memory tagging, and an open-source plugin SDK across a W3C Progressive Web App and standalone Windows x64 Desktop Shell.

> **Try Instant Web PWA**: [**https://framesxsab.github.io/isVision/**](https://framesxsab.github.io/isVision/) — one-click HTTPS browser access with 100% local on-device execution (offline Liblouis Braille, Tesseract OCR, PDF.js, Personal Vault) and zero Windows SmartScreen friction.

---

## 1. Problem & Accessibility Approach

Blind and low-vision readers frequently encounter tools that flatten semantic structure (headings, source code indentation, table headers, and math expressions) into linear text, require expensive proprietary braille hardware drivers, or force browser users to fight Mixed Content and Private Network Access blocks when connecting to local assistive daemons such as BRLTTY.

isVision addresses these barriers with a canonical `AccessibleDocument` intermediate representation, offline WebAssembly runtimes (Liblouis, Tesseract.js v7, PDF.js), screen-reader-first ARIA and keyboard parity, strict least-privilege desktop IPC (`["core:default"]`), and zero-fabrication safety boundaries on high-stakes clinical text.

---

## 2. Core Platform Capabilities (`v1.0.1`)

### Accessibility-First Reading, Braille & Voice Core

- **v1.0.1 Accessibility Ergonomics Polish**: High-contrast **Skip-to-main** link (`#main-content`), deterministic `<Suspense>` route focus sync (`useRouteAnnounce.ts`), WCAG 2.2 Focus Not Obscured (`scroll-padding` & sticky `KioskSessionBar` clearance), **1-action Screen Reader fast start** in Onboarding Step 1, `Escape`-to-close disclosure/form focus restoration, roving-tabindex toolbar/tablist parity (`rovingFocus.ts`), and `AriaLive` deduplication (`AriaLive.tsx`).
- **Screen Reader Mode (`Alt+Shift+S`)**: Available in Onboarding Step 1, Settings, and globally via `Alt+Shift+S`. Suppresses built-in Web Speech TTS immediately so NVDA, JAWS, Narrator, or VoiceOver handle speech without double-talking, while keeping `aria-live` announcements, earcons, haptics, and Braille output active.
- **Focused 4-Item Primary Navigation**: Top-level navigation keeps daily workflows concise (**Reader**, **AI Vision**, **Tactile Output**, **Settings**), with secondary and developer routes grouped inside a collapsed-by-default **Advanced / Developer** disclosure.
- **3-Tier Offline PDF & Local File Import**: Parses `.md`, `.txt`, `.html`, `.docx`, `.epub`, `.pdf`, and source code files 100% locally (`fileImporter.ts`, `pdfImporter.ts`) with three PDF tiers (Tagged `getStructTree()`, Untagged visual reading-order fallback, and Scanned/Image-Only on-device OCR via `/pdf/` + `/ocr/`), persistent IndexedDB library storage, reading-position restoration, and bookmarks.
- **Structural Math AST Navigation**: Zero-dependency recursive-descent parser (`mathAst.ts`) for LaTeX and MathML supporting non-visual sub-expression zoom (`Enter`, `Backspace`/`Escape`, `ArrowLeft`, `ArrowRight`) in Structured Reader.
- **Offline Liblouis Braille, `.brf` Export & Bidirectional Input**: Real-time WebAssembly Liblouis translation across 7 selectable tables (`en-g2`, `fr-g2`, `de-g2`, `en-comp8` 8-Dot Computer Braille, `es-g1`, `hi-g1`, `nemeth`), 100% offline NABCC `.brf` export (40/80-cell wrapping, 25-line `\f` pagination), and typed `BrailleInputEvent` routing (`pan_left`, `pan_right`, `prev_block`, `next_block`, `route_cursor`) across WebSocket, Tauri (`isvision_bridge_input`), Python BrlAPI, and Hardware Emulator.
- **Offline Voice Command Fallback & Global Desktop Shortcuts**: Pure deterministic `voiceCommandParser.ts` with an accessible **Local / Manual Command Input** fallback on `VoiceNavPage` when offline or when `SpeechRecognition` is unavailable. In the Tauri Desktop shell, `Ctrl+Alt+R` (`CommandOrControl+Alt+R`) opens clipboard text straight into Structured Reader and `Ctrl+Alt+B` (`CommandOrControl+Alt+B`) sends clipboard text directly to Tactile Output.

### Hospital, Clinical & Everyday Privacy Utilities

- **AI Vision Framing Guidance & Offline OCR Spatial Touch-to-Explore**: ~2.5 FPS live camera framing feedback (`frameAnalyzer.ts`), optional **Auto-Capture when steady**, **Private / Offline OCR Only** (`tesseract.js` v7 via `/ocr/`), and normalized `[0..1]` line/word bounding-box exploration (`OcrDocumentSurface.tsx`) with boundary earcons, haptic pulses, stereo spatial audio cues, and full arrow-key parity.
- **High-Stakes Medication, Lab & Receipt Extractors**: Deterministic, zero-network `structuredExtractors.ts` detects prescriptions (medication, strength, dosage, expiry, Rx#, refills, warnings, low-confidence pharmacist verification banners), clinical lab tables (out-of-range flags, follow-up dates), and receipts/invoices, prepending priority **Key Highlights** with one-click `.brf` and `.txt` export.
- **Zero-Persistence Shared / Clinic Kiosk Mode (`Alt+Shift+W`)**: Settings toggle (`kioskMode`) enables `screenReaderMode` and `offlineOcrOnly`, blocks IndexedDB, `sessionStorage`, and persistent model/vault writes, and provides an **End Session & Wipe Data** button + global `Alt+Shift+W` shortcut that clears Reader documents, OCR layouts, tactile handoffs, OS inspector trails, volatile vault items, and Visual Q&A history.

### OS-Wide Windows Cursor & Touch Explorer

- **Win32 UI Automation (`Ctrl+Alt+I`)**: In the Windows Tauri desktop shell, `os_inspector.rs` runs `uiautomation v0.25.3` on a dedicated background MTA thread (opt-in OFF by default with `Condvar` parking for zero idle CPU, ~130 ms deduplicated polling), redacts password fields to `"Password field (content hidden)"`, and toggles globally via `Ctrl+Alt+I` (`CommandOrControl+Alt+I`).
- **Spatial Audio & Tactile Control Feedback**: Hovered desktop controls trigger stereo spatial audio, boundary earcons, haptics, `aria-live="polite"` announcements honoring `screenReaderMode`, and a volatile 5-item inspection trail.

### Personal Recognition Memory Vault & Encrypted Backup

- **Known Item Tagging & Matching (`/vault`)**: Stores user-authored known item tags (`medication`, `document`, `household`, `personal`) locally in IndexedDB (`isvision-personal-vault`) and automatically matches AI Vision OCR output via priority exact code matching and token/bigram fingerprint matching (`itemMatcher.ts`) plus optional `BarcodeDetector` probing and one-click **Save to My Item Vault**.
- **Accessible Reconnect & Routine Hub**: Collapsible under `Advanced / Developer` (preserving the 4-item primary nav) with tabs for **Known Items**, **Reconnect Contacts** (due/overdue nudges, `mailto:` / `tel:` / editable draft handoff), and **Daily Routines**.
- **Native Web Crypto Backup & Restore (`.isv-vault.json`)**: Passphrase-protected export/restore using `PBKDF2-SHA256` (`600,000` iterations, random 16-byte salt + 12-byte IV) and `AES-256-GCM` authenticated encryption (`vaultCrypto.ts`), with atomic schema verification before replacing live state.

### Open-Source Plugin SDK, Local VLM Bridge & Follow-Up Visual Q&A

- **Versioned Plugin SDK (`pwa/src/sdk/`, `sdkVersion: "1.0.0"`)**: Fault-isolated contracts for `DocumentParserPlugin`, `VisionRecognitionPlugin`, `SpatialCueProfile`, and `AssistiveTransportPlugin` (`pluginRegistry.ts`), wired live into:
  - `fileImporter.ts` + `ReaderPage.tsx` (custom/specialized parsers such as `example.clinic-discharge-summary` run before generic fallback and announce `"Structured with <pluginName>"` via `aria-live="polite"`),
  - `spatialCueRuntime.ts` + `Earcons.ts` + `HapticEngine.ts` + `SpatialAudio.ts` (persisted `spatialCueProfileId` across 4 built-in profiles including `Quiet Clinic (Haptic-First)`), and
  - `DeviceDiagnosticsPage.tsx` / `SettingsPage.tsx` (Opt-In Local Vision Model Manager with WebGPU/WASM SIMD probe, SHA-256 verification, and Kiosk cache guard).
- **18-Fixture Synthetic Clinical Benchmark Suite**: Deterministic evaluation (`clinicalEvaluation.test.ts`) verifying prescription field extraction, safety banners, low-confidence warnings, clinical lab out-of-range detection, receipts, discharge summary plugin output, and malformed OCR resilience.
- **Loopback-Only Local VLM Bridge (`builtin.local-vlm-bridge`)**: Connects strictly to user-hosted `http://127.0.0.1:*` or `http://localhost:*` endpoints (Ollama `/api/generate`, `/api/chat`, or OpenAI-compatible `/v1/chat/completions`) with strict SSRF host/scheme/credential rejection (`localVlmPlugin.ts`) and automatic fault-isolated fallback to `builtin.offline-ocr`.
- **Follow-Up Visual Q&A (`visionFollowUpQa.ts`)**: Accessible **Ask a Follow-Up Question** form + quick-question chips (*"What is the expiry date?"*, *"What is the dosage?"*, *"What is the total amount?"*, *"Any warnings?"*) on `VisionAssistantPage`. Routes to Local VLM if active and reachable, or answers deterministically 100% offline from captured OCR text and `structuredExtractors` — explicitly returning `"Not found in the captured text; verify with a caregiver or pharmacist."` when absent, with volatile history cleared on `Alt+Shift+W`.

---

## 3. Architecture & Runtime Modes

```text
┌──────────────────────────────────────────────────────────────────────┐
│                        REACT / VITE PWA (v1.0.0-rc)                  │
│  AccessibleDocument • Liblouis WASM • Tesseract OCR • Plugin SDK     │
└──────────────────────────────────────────────────────────────────────┘
                                   │
                    BridgeTransport Abstraction
                   ┌───────────────┴───────────────┐
                   ▼                               ▼
       [TauriBridgeTransport]          [WebSocketBridgeTransport]
                   │                               │
     Tauri IPC (["core:default"])          ws://127.0.0.1:8765
                   │                               │
                   ▼                               ▼
       ┌───────────────────────┐       ┌───────────────────────┐
       │   TAURI RUST CORE     │       │   PYTHON COMPANION    │
       │ - Embedded PWA        │       │ - Token auth          │
       │ - Global shortcuts    │       │ - Frame queue         │
       │ - Win32 UIA Inspector │       │ - BrlAPI mapping      │
       └───────────┬───────────┘       └───────────┬───────────┘
                   │                               │
                   └───────────────┬───────────────┘
                                   ▼
                            BRLTTY / BrlAPI
                                   │
                                   ▼
                        Physical Braille Display
```

| Feature | Web Mode (PWA) | Desktop Mode (Tauri Shell) |
|---|---|---|
| **Distribution** | Static HTTPS Web Application | Standalone Windows x64 Executable |
| **Runtime** | Browser Engine (Chromium, Firefox, Safari) | Native Rust Core + OS Microsoft Edge WebView2 |
| **Local Bridge Transport** | Authenticated Loopback WebSocket (`ws://127.0.0.1:8765`) | Direct Native IPC (`TauriBridgeTransport`) |
| **Global Shortcuts & OS Explorer** | Safe no-op fallback (`Alt+Shift+S` / `Alt+Shift+W` / `F6` active) | `Ctrl+Alt+R`, `Ctrl+Alt+B`, `Ctrl+Alt+I` (Win32 UIA) |
| **Offline Support** | Workbox Precache Service Worker (`57` entries) | Embedded offline PWA + `/tables/`, `/ocr/`, `/pdf/` |

---

## 4. Measured Evidence (`v1.0.1`)

Every claim in isVision is separated into explicit verification tiers (see [`docs/release-evidence-v1.0.0.md`](docs/release-evidence-v1.0.0.md)):

| Verification Tier | Measured Metric | Result | Status |
|---|---|---|---|
| **AUTOMATED-TESTED** | Frontend Unit & Integration Tests (Vitest) | **496 passed** (58 test files, 0 failed) | Verified |
| **AUTOMATED-TESTED** | Clinical & Accessibility Benchmark (`clinicalEvaluation.test.ts`) | **18/18** clinical/stress + **2/2** discharge fixtures (`100%` kind & Rx field accuracy) | Verified |
| **AUTOMATED-TESTED** | Voice Command Benchmark (`voiceEvaluation.test.ts`) | **27/27** utterances (`0.00%` False Execution Rate) | Verified |
| **AUTOMATED-TESTED** | Automated Axe-Core A11y & E2E Checks (Playwright) | **132 passed**, **0 failed**, **0 detected axe-core violations** | Verified |
| **AUTOMATED-TESTED** | Rust Desktop Core & UIA Inspector (`cargo test`) | **12 passed**, **0 failed** | Verified |
| **AUTOMATED-TESTED** | Companion Protocol, Auth, Preflight & Input Mapping (Python) | **81 passed**, **1 skipped** (Real BRLTTY) | Verified |
| **PACKAGED-TESTED** | PWA Main Entry Chunk (`index-1VvRIhe9.js`) | **299.87 kB** (`94.71 kB` gzip; 0 TS errors; subpath `/isVision/` + `404.html` verified) | Verified |
| **PACKAGED-TESTED** | Desktop Standalone Binary (`v1.0.0-rc`) | **19.50 MB** (`20,446,208` bytes, `dist/isvision-desktop-1.0.0-windows-x64.exe`) | Verified |
| **PACKAGED-TESTED** | Automated Release & Offline Asset Preflight | **PASSED (0 error(s))** (`tables/` 36, `ocr/` 8, `pdf/` 1) | Verified |
| **DEPLOYED-TESTED** | Local Bridge Roundtrip Latency | `0.469 ms` p50 / `0.896 ms` p95 (100 samples) | Verified |
| **DEVICE-TESTED** | Real Braille Display Validation | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | **BLOCKED** |
| **USER-VALIDATED** | Real Blind / Low-Vision User Pilot Studies | **NOT PERFORMED (0 participants recruited)** | **UNVALIDATED** |

---

## 5. Installation & Checksum Verification

### Desktop Release Candidate (`v1.0.0-rc`, Windows x64)

1. Obtain `dist/isvision-desktop-1.0.0-windows-x64.exe` from the release artifacts.
2. Verify the SHA-256 checksum against [`dist/SHA256SUMS.txt`](dist/SHA256SUMS.txt):
   ```powershell
   Get-FileHash dist\isvision-desktop-1.0.0-windows-x64.exe -Algorithm SHA256
   ```
   Expected SHA-256:
   ```text
   1f290c233fa047892a66bbf3a78cd64c7c5681bce68c92309b8b1b0f412e240b
   ```
3. Launch the executable directly. All offline runtime assets (`/tables/`, `/ocr/`, `/pdf/`) are embedded; no Python runtime or separate server is required for core reading, OCR, or braille translation.

> **Unsigned Binary Notice**: `isvision-desktop-1.0.0-windows-x64.exe` is an unsigned pre-release binary. Always verify the SHA-256 digest before execution.

### Web PWA

- **Try Instant Web PWA (GitHub Pages)**: Open [**https://framesxsab.github.io/isVision/**](https://framesxsab.github.io/isVision/) in Chrome, Edge, or Safari for instant one-click access with 100% local on-device execution (Liblouis Braille, Tesseract OCR, PDF.js, Personal Vault) and zero Windows SmartScreen friction. Choose **Install isVision** when prompted.
- **Self-Hosted / Subpath Build**: Run `npm run build` in `pwa/` for root `"/"` hosting, or set `VITE_BASE_PATH=/isVision/` for GitHub Pages / subpath hosting (emits `dist/404.html` SPA fallback automatically).

---

## 6. Documentation Index

- Accessibility Commitment, Shortcuts & Screen Reader Guarantees: [`ACCESSIBILITY.md`](ACCESSIBILITY.md)
- Open-Source Plugin SDK Guide (`sdkVersion: "1.0.0"`): [`docs/sdk-plugin-guide.md`](docs/sdk-plugin-guide.md)
- Hardware & Pilot Validation Runbook: [`docs/pilot-validation-runbook.md`](docs/pilot-validation-runbook.md)
- `v1.0.0-rc` Full Release Evidence Report: [`docs/release-evidence-v1.0.0.md`](docs/release-evidence-v1.0.0.md)
- Project Roadmap & Milestone Ledger: [`ROADMAP.md`](ROADMAP.md)
- Known Limitations & Safety Boundaries: [`docs/limitations.md`](docs/limitations.md)
- Security & Threat Model: [`SECURITY.md`](SECURITY.md), [`docs/bridge-threat-model.md`](docs/bridge-threat-model.md), [`docs/desktop-threat-model.md`](docs/desktop-threat-model.md)

---

## 7. Honest Hardware & Validation Status

- **Physical Refreshable Braille Displays (`DEVICE-TESTED`)**: **BLOCKED — NOT PERFORMED (DEVICE NOT AVAILABLE)**. Bidirectional input and tactile frame dispatch are verified against `MockAdapter` and the Hardware Emulator; physical USB/Bluetooth braille hardware validation awaits device access.
- **Blind & Low-Vision User Studies (`USER-VALIDATED`)**: **UNVALIDATED — NOT PERFORMED (0 participants recruited)**. A 15-task evaluation protocol and consent/logging templates are staged in [`docs/pilot-validation-runbook.md`](docs/pilot-validation-runbook.md).

---

## 8. Local Development & Verification Commands

### Prerequisites

- Node.js 20+
- Python 3.10+
- Rust 1.77+ with Visual Studio C++ Build Tools (for Windows Tauri shell builds)

### Frontend (`pwa/`)

```powershell
cd pwa
npm install
npm run build
node node_modules\vitest\vitest.mjs run --pool=forks --poolOptions.forks.maxForks=2
node node_modules\@playwright\test\cli.js test --workers=2
```

### Backend & Release Preflight (Repo Root)

```powershell
python scripts/verify_release_preflight.py
python -m unittest discover -s tests
```

### Desktop Shell (`pwa/src-tauri`)

```powershell
cmd.exe /c '"C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvars64.bat" && cargo test --manifest-path pwa\src-tauri\Cargo.toml --offline -j 1'
cmd.exe /c '"C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvars64.bat" && cargo build --manifest-path pwa\src-tauri\Cargo.toml --release --features custom-protocol --offline -j 1'
```

---

## 9. Contributing

Contributions must preserve automated axe-core compliance (`0` violations across tested views), least-privilege Tauri IPC (`["core:default"]`), strict offline/loopback privacy boundaries, and honest hardware/user validation reporting. See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`SECURITY.md`](SECURITY.md).
