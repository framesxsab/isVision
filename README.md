# isVision

An open, practical accessibility platform for blind and visually impaired users combining structured document reading, offline braille translation, and native assistive device bridging.

---

## 1. Problem

Blind and low-vision users face significant barriers accessing structured digital materials (technical papers, code, tables, and STEM formulas). Mainstream tools either flatten rich hierarchical structure into plain auditory streams or require expensive ($3,000–$8,000) proprietary refreshable braille displays with fragmented, driver-dependent software. Furthermore, web applications attempting to communicate with local assistive daemons (like BRLTTY) encounter browser Mixed Content and Private Network Access blocks.

## 2. What isVision Does

isVision bridges modern multimodal AI and structured document representations to physical assistive hardware and screen readers:
- **Canonical Accessible Document Representation**: Parses web articles, markdown, and text into a structured tree (`AccessibleDocument`) with specialized nodes for headings, code blocks, tables, and math.
- **Offline Grade 1, Grade 2 & Computer Braille**: Translates prose, math, and source code in real time using WebAssembly Liblouis (supporting English UEB, 8-Dot Computer Braille, French, German, Spanish, Hindi, and Nemeth Math) plus offline `.brf` export.
- **Dual Runtime Architecture**: Operates both as a zero-install W3C Progressive Web App and as a secure, native desktop application (Tauri 2) with direct in-process IPC.
- **Assistive Device Bridge**: Dispatches tactile cell frames and structured text blocks to BRLTTY or serial tactile actuators without requiring users to act as system administrators.

## 3. Primary Workflow

```text
Import Text / URL / Camera
           │
           ▼
Structured Reader
(H1–H6, Code Indentation, Table Grid Navigation)
           │
           ▼
Tactile Lab
(Grade 1 / Grade 2 Liblouis Translation)
           │
           ▼
Assistive Device Bridge
(Desktop Tauri IPC or Authenticated Loopback Companion)
           │
           ▼
BRLTTY / Refreshable Braille Hardware
```

## 4. Demo

- **Web Mode**: Run `npm run dev` in `pwa/` and visit `http://localhost:5173`.
- **Desktop Mode**: Launch `dist/isvision-desktop-0.8.0-windows-x64.exe` for the native Windows shell.

## 5. What Works Today

- **Structured Reader, Three-Tier Local PDF Import & Structural Math Navigation**: Non-visual navigation across headings, line-by-line code with indentation announcements, table cell row/column coordinates, and interactive sub-expression math zoom (`Enter` / `Escape` / `Backspace` / `ArrowLeft` / `ArrowRight`) powered by a zero-dependency recursive-descent AST (`mathAst.ts`) for LaTeX and MathML. Supports **100% offline local file import** (`.md`, `.txt`, `.html`, `.docx`, `.epub`, `.pdf`, and source code files) with 3-tier PDF parsing (Tagged `getStructTree()`, Untagged reading-order fallback, and Scanned/Image-Only on-device OCR handoff via `/pdf/` + `/ocr/`), persistent IndexedDB storage, reading-position restoration, and per-document bookmarks.
- **Screen Reader Mode**: First-class toggle in Onboarding Step 1, Settings, and globally via `Alt+Shift+S` that immediately cancels and suppresses built-in Web Speech TTS so NVDA, JAWS, Narrator, or VoiceOver handle speech without double-talking, while keeping `aria-live`, earcons, haptics, and Braille output active.
- **Simplified 4-Item Navigation**: Top-level navigation focuses on daily workflows (**Reader**, **AI Vision**, **Tactile Output**, **Settings**), with secondary and diagnostic tools grouped under a collapsed-by-default **Advanced / Developer** disclosure.
- **AI Vision Framing Guidance & 100% Offline OCR**: Real-time ~2.5 FPS camera framing evaluation (`frameAnalyzer.ts`) with debounced `aria-live="polite"` guidance, optional **Auto-Capture when steady**, and a **Private / Offline OCR Only** mode powered by local `tesseract.js` v7 assets (`/ocr/`, zero external CDN/network calls) with automatic offline fallback for text/document modes.
- **Expanded Offline Braille Engine, `.brf` Export & Bidirectional Braille Input**: Instant Liblouis WASM translation across 7 selectable tables (`en-g2`, `fr-g2`, `de-g2`, `en-comp8` 8-Dot Computer Braille for code, `es-g1`, `hi-g1`, `nemeth`) with Service Worker caching, 100% offline `.brf` (NABCC ASCII) export (40/80-cell wrapping, 25-line `\f` pagination), and typed `BrailleInputEvent` support (`pan_left`, `pan_right`, `prev_block`, `next_block`, `route_cursor`) across WebSocket, Tauri typed event relay (`isvision_bridge_input`), Python BrlAPI mapping, and Hardware Emulator simulation controls.
- **System-Wide Desktop Global Shortcuts (Phase C.1)**: In the Tauri Desktop shell, `CommandOrControl+Alt+R` (`Ctrl+Alt+R / Cmd+Option+R`) focuses isVision and loads plain text from the OS clipboard straight into Structured Reader, and `CommandOrControl+Alt+B` (`Ctrl+Alt+B / Cmd+Option+B`) sends OS clipboard text directly to Tactile Output / Braille. Conflicts register gracefully via `get_shortcut_status`, browser/PWA mode falls back safely to a no-op, and `capabilities/default.json` remains strictly scoped (`["core:default"]`).
- **Entry Bundle Hygiene & Offline-Resilient Voice Command Routing (Phase C.2)**: Heavy `AccessibleDocument`, `inputAdapters`, `bridgeClient`, and `bridgeStore` imports in desktop shortcut listeners are deferred via dynamic `import()`, trimming the main PWA entry chunk from `338.49 kB` to `288.54 kB`. Voice navigation routes through a pure, deterministic `voiceCommandParser.ts` module and exposes an accessible **Local / Manual Command Input** fallback (labeled text input, quick command triggers, and `aria-live="polite"` feedback) on `VoiceNavPage` when offline or when `SpeechRecognition` is unavailable, strictly honoring `screenReaderMode`.
- **Desktop Shell (`v0.8.0-rc`)**: Standalone 19.35 MB Windows x64 binary (`dist/isvision-desktop-0.8.0-windows-x64.exe`) with embedded PWA, Liblouis WASM + 38 table assets, local `/ocr/`, `/pdf/pdf.worker.min.mjs` + `pdfjs-dist` chunk, and system-wide global shortcut plugin (`tauri-plugin-global-shortcut` + `arboard`), with zero Chromium overhead (powered by OS WebView2).
- **Secure Native IPC**: Frontend communicates over explicit, least-privilege Tauri commands (`isvision_bridge_connect`, `isvision_bridge_send`, `clear_display`) and a single typed inbound event (`isvision_bridge_input`), eliminating browser loopback socket restrictions.
- **Zero-Friction Desktop Experience**: In desktop mode, manual pairing tokens are eliminated because the webview and Rust core share a single local application trust boundary.
- **Diagnostics & Health**: Full internal status panel reporting runtime mode, bridge state, BRLTTY connectivity, and precached offline tables without leaking sensitive data or API keys.

## 6. Measured Evidence

Every claim in isVision belongs to an explicit evidence tier (see [`docs/release-evidence-v0.8.0.md`](docs/release-evidence-v0.8.0.md)):

| Verification Tier | Measured Metric | Result | Status |
|---|---|---|---|
| **AUTOMATED-TESTED** | Frontend Unit Tests (Vitest) | 431 passed (45 files) | Verified |
| **AUTOMATED-TESTED** | Automated Axe-Core A11y Checks (Playwright) | 112 tests passed; 0 detected violations in tested views | Verified |
| **AUTOMATED-TESTED** | Companion Protocol, Auth & Input Mapping (Python) | 75 passed, 1 skipped (Real BRLTTY) | Verified |
| **PACKAGED-TESTED** | Desktop Binary Size (`v0.8.0-rc`) | 19.35 MB (`20,288,000` bytes, `dist/isvision-desktop-0.8.0-windows-x64.exe`) | Verified |
| **PACKAGED-TESTED** | Companion Standalone Size | 13.92 MB (`isvision-companion-0.3.0-windows-x64.exe`) | Verified |
| **DEPLOYED-TESTED** | Local Bridge Roundtrip Latency | 0.469 ms p50 / 0.896 ms p95 (100 samples) | Verified |
| **DEVICE-TESTED** | Real Braille Display Validation | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | **BLOCKED** |
| **USER-VALIDATED** | Real Braille User Studies | **NOT PERFORMED (0 participants recruited)** | **UNVALIDATED** |

## 7. Desktop / Web Modes

| Feature | Web Mode (PWA) | Desktop Mode (Tauri Shell) |
|---|---|---|
| **Distribution** | Static HTTPS Web Application | Standalone Windows x64 Executable |
| **Runtime** | Browser Engine (Chromium, Firefox, Safari) | Native Rust Core + Microsoft Edge WebView2 |
| **Local Bridge Transport** | Authenticated Loopback WebSocket (`ws://127.0.0.1:8765`) | Direct Native IPC (`TauriBridgeTransport`) |
| **Browser Mixed-Content / PNA** | Subject to browser loopback policies | **Bypassed completely (Zero loopback)** |
| **Pairing Model** | Manual token entry required | **Automatic / zero-friction process boundary** |
| **Offline Support** | Workbox Precache Service Worker | Built-in offline bundle + local cache |

## 8. Architecture

```text
┌─────────────────────────────────────────────────────────────┐
│                      REACT / VITE PWA                       │
│    AccessibleDocument  •  Liblouis WASM  •  AriaLive / Audio│
└─────────────────────────────────────────────────────────────┘
                               │
                BridgeTransport Abstraction
               ┌───────────────┴───────────────┐
               ▼                               ▼
    [TauriBridgeTransport]          [WebSocketBridgeTransport]
               │                               │
       Tauri IPC Commands              ws://127.0.0.1:8765
               │                               │
               ▼                               ▼
     ┌───────────────────┐           ┌───────────────────┐
     │  TAURI RUST CORE  │           │ PYTHON COMPANION  │
     │  - Pinned sidecar │           │ - Token auth      │
     │  - Safe relay     │           │ - Frame queue     │
     └─────────┬─────────┘           └─────────┬─────────┘
               │                               │
               └───────────────┬───────────────┘
                               ▼
                        BRLTTY / BrlAPI
                               │
                               ▼
                   Physical Braille Display
```

## 9. Installation

### Desktop Release Candidate (Windows x64)
1. Download `isvision-desktop-0.8.0-windows-x64.exe` from the latest release.
2. Verify SHA-256 checksum:
   ```powershell
   Get-FileHash isvision-desktop-0.8.0-windows-x64.exe -Algorithm SHA256
   # Compare against dist/SHA256SUMS.txt
   ```
3. Run the executable. No Python installation or separate background server is required.

### Web PWA
Visit the deployed HTTPS origin on Chrome, Edge, or Safari, and select **Install isVision** from the browser menu.

## 10. Validated Hardware & User Validation

- **Physical Refreshable Braille Displays**: **No physical braille display has yet completed validation.** Hardware validation protocol, deterministic test fixtures (`tests/hardware-validation/`), and BRLTTY software relay are established; physical hardware pilot is pending real device access. See [`docs/validated-hardware.md`](docs/validated-hardware.md) and [`docs/pilot-validation-runbook.md`](docs/pilot-validation-runbook.md).
- **Simulation Mode / Mock Adapter**: **Validated** (100% automated software test coverage, virtual 40/80-cell display simulation).
- **Formal User Validation**: **Formal user validation is ongoing.** Usability protocol and internal smoke testing completed; multi-user pilot cohort pending private pilot rollout. See [`docs/user-validation/summary.md`](docs/user-validation/summary.md) and [`docs/pilot-validation-runbook.md`](docs/pilot-validation-runbook.md).

## 11. Known Limitations

Detailed operating boundaries are published in [`docs/limitations.md`](docs/limitations.md):
- **AI Vision Uncertainty**: Cloud AI descriptions are probabilistic hints and must never be used for primary physical navigation or safety hazard detection.
- **Math Braille**: Advanced multiline matrices and nested integrals are experimental.
- **Unsigned Binaries**: Release candidate executables are currently unsigned; checksum verification is provided.

## 12. Development

### Prerequisites
- Node.js 20+
- Rust 1.77+ with MSVC C++ Build Tools (for desktop shell compilation)
- Python 3.10+ (for backend companion development)

### Running the Frontend
```bash
cd pwa
npm install
npm test          # Run Vitest suite (431 tests)
npm run test:a11y # Run Playwright accessibility tests (112 tests)
npm run dev       # Start local Vite dev server
```

### Compiling Desktop Shell
```bash
cd pwa && npm run build
cd ../pwa/src-tauri
cargo build --release --features custom-protocol
```

### Running Backend Tests
```bash
python -m unittest discover -s tests
```

## 13. Contributing

We welcome contributions adhering to the Production Engineering Master Instructions:
- Preserving automated axe-core checks with zero detected violations in tested views.
- Maintaining the least-privilege IPC security model.
- Strictly adhering to honest hardware claims (zero fabricated physical testing).

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`SECURITY.md`](SECURITY.md) for details.
