# isVision Pilot & Physical Braille Hardware Validation Runbook

Document Version: 1.0 (Phase C.3)  
Target Release Baseline: `v0.8.0-rc`  
Related Evidence Ledgers: [`docs/release-evidence-v0.8.0.md`](release-evidence-v0.8.0.md), [`docs/validated-hardware.md`](validated-hardware.md), [`docs/user-validation/summary.md`](user-validation/summary.md)

> **Honesty Gate (Mandatory Rule)**  
> Automated unit, build, and axe-core tests qualify **software behavior only**.  
> `DEVICE-TESTED` (Real Braille Display) **MUST remain `BLOCKED`** and `USER-VALIDATED` (External Blind User Studies) **MUST remain `UNVALIDATED`** across `README.md`, `ROADMAP.md`, and release evidence until real physical device runs and external blind user sessions have been executed, verified, and recorded with exact dates, hardware/AT setups, and observed outcomes. Never extrapolate mock or emulator passes into physical or user validation claims.

---

## 1. Automated Release & Environment Preflight

Before starting any external screen-reader session or physical braille bench test, run the read-only preflight verifier from the repository root (zero network calls required):

```powershell
python scripts/verify_release_preflight.py
```

Verify that:
1. Every staged binary in `dist/` (including `isvision-desktop-0.8.0-windows-x64.exe`) reports `[PASS]` against `dist/SHA256SUMS.txt`.
2. All three offline runtime asset groups report `[PASS]`:
   - `pwa/public/tables/`: Liblouis translation tables (`en-ueb-g2.ctb`, `en-ueb-g1.ctb`, `en-us-comp8.ctb`, `fr-bfu-g2.ctb`, `de-de-g2.ctb`, `es-g1.ctb`, `hi-in-g1.utb`, `nemeth.ctb`, `unicode.dis`, `text_nabcc.dis`).
   - `pwa/public/ocr/`: Tesseract.js v7 local worker, WASM cores, and `eng.traineddata.gz`.
   - `pwa/public/pdf/`: `pdf.worker.min.mjs`.

If any asset group fails after a clean checkout, run `npm run copy-liblouis`, `npm run copy-ocr`, and `npm run copy-pdf` in `pwa/` and re-run `python scripts/verify_release_preflight.py`.

---

## 2. Screen-Reader Pilot Sessions (NVDA, JAWS, Windows Narrator, VoiceOver)

### 2.1 Pre-Session Setup & Conduct Rules
- Record exact **Date (YYYY-MM-DD)**, **Participant ID** (`P01`, `P02`, ... — anonymized), **OS + Version**, **Browser or Desktop Shell (`v0.8.0-rc`)**, and **Screen Reader + Version** (e.g., NVDA 2025.x, JAWS 2025, Windows Narrator, macOS/iOS VoiceOver).
- **Zero coaching**: Do not tell participants where buttons are located or which shortcut to press unless testing explicit discoverability failure recovery.
- **Observe verbatim**: Record exact task outcome (`Pass`, `Pass with Friction`, `Blocked / Fail`), elapsed time (optional), verbatim participant quotes, and any speech overlap, focus trap, or missing announcement.

### 2.2 Step-by-Step Pilot Protocol

1. **Launch & Screen Reader Mode (`Alt+Shift+S`)**:
   - Launch `dist/isvision-desktop-0.8.0-windows-x64.exe` (or the installed PWA) with the participant's screen reader active.
   - Verify Onboarding Step 1 exposes the **Screen Reader Mode** switch (`role="switch"`), or press `Alt+Shift+S` globally on any route.
   - Confirm:
     - `aria-live="polite"` announces `Screen Reader Mode enabled`.
     - Built-in Web Speech TTS (`SpeechEngine`) is immediately muted so NVDA/JAWS/Narrator/VoiceOver never double-talks.
     - Earcons, haptics, and `aria-live` status updates remain non-overlapping.

2. **4-Item Primary Navigation & Advanced Disclosure**:
   - Have the participant navigate the primary navigation bar using `Tab` / arrow keys / screen-reader landmark navigation.
   - Confirm only the 4 daily items appear at top level (**Reader**, **AI Vision**, **Tactile Output**, **Settings**) and secondary tools (**Touch Explorer**, **Voice Navigation**, **Tactile Drill**, **Tactile Graphics**, **Hardware Emulator**, **Shortcuts**, **Device Diagnostics**) sit inside the collapsed-by-default **Advanced / Developer** disclosure.

3. **Offline Local File & 3-Tier PDF Import (`ReaderPage`)**:
   - Disconnect Wi-Fi / disable network adapter (or toggle browser Offline mode).
   - Import a local `.md` or `.txt` file and a local `.pdf` file (tagged and/or untagged/scanned).
   - Verify:
     - Heading navigation (`H` / `Shift+H`), code line indentation announcements, table cell row/column header announcements, and interactive math sub-expression zoom (`Enter` / `Escape` / `Backspace` / `ArrowLeft` / `ArrowRight`) announce cleanly through the active screen reader without built-in TTS overlap.
     - Reloading or reopening restores the document from IndexedDB and preserves reading position.

4. **Desktop Global Shortcuts & Safe Clipboard Handoff (Desktop Shell Only)**:
   - Copy plain text to the OS clipboard in an external window (e.g., Notepad), then minimize or unfocus isVision.
   - Press `Ctrl+Alt+R` (`Cmd+Option+R` on macOS): verify isVision restores/focuses cleanly and loads the clipboard text into Structured Reader with a single polite announcement.
   - Copy a short code snippet (`const x = 1;`) and press `Ctrl+Alt+B` (`Cmd+Option+B`): verify Tactile Output opens with Grade 1 / 8-Dot recommendation.
   - Clear clipboard (or copy an image) and press `Ctrl+Alt+R`: verify a polite empty-clipboard message without crashing or stealing focus destructively.
   - Check `/device-diagnostics` (`desktop-shortcuts-status`) to verify shortcut registration/conflict reporting is accurate.

5. **Offline OCR & Voice Command Fallback (`VisionAssistantPage` & `VoiceNavPage`)**:
   - In **AI Vision**, enable **Private / Offline OCR Only** (`offlineOcrOnly`), upload a test label image while offline, and confirm local `tesseract.js` OCR completes without network calls and offers **Read in Reader** / **Send to Tactile** handoffs.
   - Open **Voice Navigation** (`/voice-nav`) while offline (or in a browser without `SpeechRecognition`).
   - Confirm the **Local / Manual Command Input** section is keyboard-reachable, labeled (`Type a command`), has working quick command buttons (`Open Reader`, `Open Settings`, `Keyboard Shortcuts`, `Stop Speech`, `Help`), updates `aria-live="polite"` feedback cleanly, and produces **zero** Web Speech TTS overlap when `screenReaderMode` is enabled.

### 2.3 Screen-Reader Session Log Template

Record each completed session in `docs/user-validation/` using the fields below:

```markdown
### Session Log — <Participant ID> (<YYYY-MM-DD>)
- **Runtime**: Desktop Shell v0.8.0-rc / Web PWA (Browser + Version)
- **OS & Assistive Tech**: Windows 11 24H2 + NVDA 2025.1 (or JAWS / Narrator / VoiceOver)
- **Screen Reader Mode Used**: Yes (`Alt+Shift+S` / Onboarding Step 1)

| Step | Outcome (`Pass` / `Pass with Friction` / `Fail`) | Observed Friction / AT Behaviour | Severity (`P0`–`P3`) |
|---|---|---|---|
| 1. Launch & Screen Reader Mode | | | |
| 2. 4-Item Nav & Advanced Disclosure | | | |
| 3. Offline File & PDF Import + STEM Nav | | | |
| 4. Desktop Global Shortcuts (`Ctrl+Alt+R/B`) | | | |
| 5. Offline OCR & Voice Local Fallback | | | |
```

---

## 3. Physical Braille Display & BRLTTY Coexistence

### 3.1 Bench Prerequisites
- Physical refreshable braille display attached via USB or Bluetooth (e.g., Freedom Scientific Focus 40 Blue / 14 Blue, HumanWare Brailliant BI 40X / 20X, Orbit Reader 20 / 40, APH Chameleon 20 / Mantis Q40, HIMS Braille Sense / Polaris).
- BRLTTY installed and running with BrlAPI enabled (`127.0.0.1:4101`), plus deterministic test fixtures from `tests/hardware-validation/`.
- For Web PWA mode, start the local Companion (`isvision-companion-0.3.0-windows-x64.exe` or `python -m tools.bridge.server --adapter brltty`); for Desktop Shell mode, let Tauri IPC manage the connection.

### 3.2 Output, Input & `.brf` Verification Steps
1. **Capability Detection & 40/80-Cell Output**:
   - Connect to BRLTTY from isVision and verify reported cell count (e.g., 40 or 80) and dot count (6 or 8) in Diagnostics.
   - Send deterministic fixtures from `tests/hardware-validation/` and verify tactile pin output by touch:
     - Grade 1 (`ueb-grade1.txt`), Grade 2 (`ueb-grade2.txt`), 8-Dot Computer Braille (`code-python.txt`), Nemeth math, `all-dots.json` (all pins 1–8 raised), `alternating-dots.json`, and `Clear Display` (all pins retracted).
   - Send multi-line content > 40 cells and verify clean 40-cell and 80-cell windowing/wrapping.
2. **Bidirectional Panning & Routing Keys**:
   - Press physical display panning and navigation keys and verify `BrailleInputEvent` roundtrip (`pan_left`, `pan_right`, `prev_block`, `next_block`, `route_cursor`) updates the active Reader/Tactile block on the screen and display.
3. **Offline `.brf` Export**:
   - In Tactile Lab, export `.brf` in both 40-cell and 80-cell widths.
   - Confirm valid NABCC ASCII characters, 25-line `\f` form-feed pagination, and clean import/embossing or viewing on the target hardware/braille reader.

### 3.3 Screen-Reader + BRLTTY Focus-Release Coexistence
Verify that isVision does not permanently lock BrlAPI or fight NVDA/JAWS/Narrator for the braille display:
1. Run NVDA (or JAWS) with BRLTTY/BrlAPI braille output active alongside isVision.
2. Focus isVision and send a tactile block; verify isVision owns the BrlAPI TTY output while focused.
3. Press `Alt+Tab` to switch focus to Notepad or Windows Explorer:
   - Confirm NVDA/JAWS immediately regains the physical braille display without requiring a BRLTTY restart.
4. `Alt+Tab` back to isVision:
   - Confirm isVision re-acquires tactile output cleanly and resumes panning/routing.
5. **Resilience Checks**:
   - Physically unplug USB (or toggle Bluetooth off) mid-session -> confirm isVision surfaces disconnected status cleanly without crashing.
   - Replug device, restart BRLTTY daemon, and relaunch `isvision-desktop-0.8.0-windows-x64.exe` -> confirm clean reconnection.

### 3.4 Recording Physical Hardware Outcomes
Record each physical device run in `tests/hardware-results/<YYYY-MM-DD>-<device-slug>.json` and update [`docs/validated-hardware.md`](validated-hardware.md) using only verified categories (`VALIDATED`, `VALIDATED WITH LIMITATIONS`, `FAILED VALIDATION`, `NOT TESTED`).

---

## 4. Promotion Criteria (Honest Status Ledger)

| Validation Tier | Current Status | Required Evidence to Transition Status |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **BLOCKED** (`NOT PERFORMED (DEVICE NOT AVAILABLE)`) | Completed 18-step hardware protocol + BRLTTY coexistence check on at least one physical braille display, saved in `tests/hardware-results/<date>-<device>.json` with exact device model, firmware/driver, date, and pass/limitation outcome. |
| **USER-VALIDATED** (External Blind User Studies) | **UNVALIDATED** (`NOT PERFORMED (0 participants recruited)`) | Completed external pilot sessions (target 3–5 blind/low-vision participants using NVDA, JAWS, Narrator, or VoiceOver) logged in `docs/user-validation/` with dates, AT versions, task outcomes, and honest defect/friction triage (`0` unresolved P0/P1 blockers). |
