# Accessibility Statement & Standards — isVision (`v1.0.0-rc`)

isVision is designed first for blind, deafblind, and low-vision users. Every core workflow is built around keyboard operability, semantic landmarks, screen-reader parity, tactile braille export, and non-punitive safety messaging.

---

## 1. Automated WCAG 2.1 AA & axe-core CI Gate

- **Automated Verification**: All 13 primary/secondary views and interactive feature flows are audited automatically against WCAG 2.0 A/AA and WCAG 2.1 A/AA rules using `@axe-core/playwright` against the production bundle (`vite preview` with production CSP applied).
- **`v1.0.0-rc` Measured Result**: **126 / 126 Playwright E2E + accessibility tests passing** with **0 detected axe-core violations** across tested views.
- **Important Honesty Note**: Automated axe-core checks catch structural, contrast, labeling, and ARIA defects, but they **do not** replace real assistive technology testing with blind and low-vision participants.

---

## 2. Screen Reader Mode (`Alt+Shift+S`) & Zero Speech Overlap

- **Global Shortcut**: Press `Alt+Shift+S` from anywhere in the app (or toggle **Screen Reader Mode** in Onboarding Step 1 or Settings).
- **Behavior**: Immediately cancels and suppresses isVision's built-in Web Speech API synthesis so your external screen reader (**NVDA**, **JAWS**, **Windows Narrator**, **VoiceOver**, or **TalkBack**) speaks alone without double-talking.
- **Preserved Signals**: `aria-live="polite"` / `aria-live="assertive"` status regions, Web Audio earcons, spatial stereo cues, haptic patterns, and refreshable Braille output remain active (with earcons/haptics/stereo further tunable via SDK `SpatialCueProfile`s in Settings).

---

## 3. Keyboard-First Navigation & Global Shortcuts

### Global Web & Desktop Shortcuts

| Shortcut | Scope | Action |
|---|---|---|
| `Alt+Shift+S` | Global (Web + Desktop) | Toggle Screen Reader Mode on or off |
| `Alt+Shift+W` | Global (Web + Desktop) | End Shared / Clinic Kiosk session and wipe all volatile data |
| `F6` | Global (Web + Desktop) | Activate Voice Navigation command listener |
| `Ctrl+Alt+R` (`Cmd+Option+R`) | Desktop Shell (Tauri) | Focus isVision and import clipboard text into Structured Reader |
| `Ctrl+Alt+B` (`Cmd+Option+B`) | Desktop Shell (Tauri) | Send clipboard text directly to Tactile Output / Braille |
| `Ctrl+Alt+I` (`Cmd+Option+I`) | Desktop Shell (Windows) | Toggle OS-Wide Windows UI Automation Cursor Explorer |

### Structured Reader & Touch-to-Explore Shortcuts

- **Reader Block Navigation**: `Space` (play/pause), `ArrowLeft` / `ArrowRight` (previous/next block), `Alt+ArrowLeft` / `Alt+ArrowRight` (sentence navigation), `H` / `Shift+H` (next/previous heading), `L` / `Shift+L` (code lines with indentation), `C` / `Shift+C` (table cells with row/column headers), `R` (repeat current block), `ArrowUp` / `ArrowDown` or `T` / `S` (speech rate).
- **Structural Math AST Zoom**: Focus a math block and press `Enter` to zoom into sub-expressions, `ArrowLeft` / `ArrowRight` to step across sibling nodes, and `Backspace` / `Escape` to step out.
- **OCR Spatial Touch-to-Explore (`OcrDocumentSurface`)**: Focus the captured document surface and press `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Home`, `End`, or `Enter`/`Space` for full non-pointer parity.

---

## 4. Clinic Kiosk Privacy & Safe Clinical Assistance

- **Shared / Clinic Kiosk Mode (`kioskMode`)**: Enforces Screen Reader Mode and Private Offline OCR Only, blocks persistent IndexedDB, `sessionStorage`, vault, and model-weight writes, and clears all volatile captures, Reader documents, tactile handoffs, OS inspector trails, and Visual Q&A turns via `Alt+Shift+W` or **End Session & Wipe Data**.
- **Anti-Hallucination & Verification Banners**: High-stakes medication labels, clinical lab tables, and Follow-Up Visual Q&A never fabricate missing values; absent fields return `"Not found in the captured text; verify with a caregiver or pharmacist."`, and low-confidence OCR (< 80%) triggers explicit verification warnings.

---

## 5. Honest Hardware & User Validation Status

| Validation Gate | Current Status | Details |
|---|---|---|
| **DEVICE-TESTED** (Real Refreshable Braille Display) | **BLOCKED — NOT PERFORMED (DEVICE NOT AVAILABLE)** | Software relay (`brlttyRelay`, BrlAPI frame dispatch, `.brf` export, and `MockAdapter` / Hardware Emulator) is verified in software; physical USB/Bluetooth braille hardware testing awaits device access. |
| **USER-VALIDATED** (Blind / Low-Vision Cohort Studies) | **UNVALIDATED — NOT PERFORMED (0 participants recruited)** | 15-task evaluation protocol, consent checklist, and telemetry templates are published in [`docs/pilot-validation-runbook.md`](docs/pilot-validation-runbook.md). |

---

## 6. Reporting Accessibility Barriers

If you encounter a keyboard trap, unlabeled control, missing live-region announcement, speech-overlap bug, or screen-reader compatibility issue:

1. Open an issue in the repository issue tracker with the `[Accessibility]` tag (see [`CONTRIBUTING.md`](CONTRIBUTING.md)).
2. Include the route or workflow (e.g., `/reader`, `/ai-vision`, `/tactile-output`, `/vault`, `/settings`), your OS/browser or Desktop Shell version, and your assistive technology (e.g., NVDA, JAWS, Narrator, VoiceOver, or braille display model).
3. High-severity accessibility regressions (keyboard traps, missing focus, double-talking in Screen Reader Mode, or axe-core failures) are treated as release-blocking P0/P1 defects.
