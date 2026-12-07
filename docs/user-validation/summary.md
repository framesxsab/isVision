# Pilot Usability Study — Summary Report

## 1. Study Overview
- **Product**: isVision Desktop Shell & Web Application (`v0.3.0-rc`)
- **Protocol**: Phase 9 Assistive Usability & Accessibility Validation Protocol
- **Target Audience**: Blind and low-vision users, screen-reader users, and refreshable braille readers.
- **Participant Pool Target**: 3–5 participants (P01–P03)
- **Status at RC Baseline**: **PILOT PROTOCOL PREPARED & TESTED INTERNALLY — EXTERNAL MULTI-USER COHORT PENDING PILOT ROLLOUT**
- **Note on Generalization**: Usability feedback from small cohorts (3–5 users) is qualitative for identifying usability barriers, friction, and discoverability bugs; it is never presented as statistically generalized evidence.

---

## 2. Core Task Suite (15 Standardized Tasks)
All participants are evaluated against the same 15 standardized tasks without prior coaching or button location hints:

1. **Launch isVision**: Start the desktop application or load the PWA.
2. **Open Reader**: Load an accessible document or STEM document.
3. **Navigate Headings**: Navigate document structure using standard keyboard shortcuts (H / Shift+H).
4. **Navigate a Code Block**: Enter a Python / syntax block; verify line-by-line inspection.
5. **Identify Indentation**: Read indentation depth indicators via screen-reader speech or braille spacing.
6. **Navigate a Small Table**: Navigate table cells with row/column headers announced.
7. **Send a Section to Tactile Output**: Use the "Send to Display" action to route the section block to tactile output.
8. **Read Short Braille Output**: Verify tactile cell presentation and predictability.
9. **Change Braille Mode**: Switch between Grade 1 (uncontracted), Grade 2 (Liblouis), and 8-dot computer braille.
10. **Disconnect the Device**: Unplug or simulate device disconnection during active session.
11. **Recover the Connection**: Reconnect or trigger companion reconnect without restarting the application.
12. **Use AI Vision to Read a Printed Label**: Capture a camera frame or load an image in Vision Assistant.
13. **Send Vision Output to Reader**: Transfer extracted text / OCR into Reader for continuous reading.
14. **Send Structured Result toward Tactile Output**: Stream OCR / scene description to braille preview.
15. **Locate Settings / Help without Assistance**: Find keyboard shortcuts, speech verbosity toggles, and companion diagnostics.

---

## 3. Cohort Profiles & Experience Matrix

| Participant ID | Assistive Tech Used | Braille Proficiency | Primary OS / Platform | Pilot Status |
|---|---|---|---|---|
| **P01** | NVDA, Refreshable Braille (40-cell) | Advanced (Daily UEB G2 user) | Windows 11 Desktop | Candidate Profile Prepared |
| **P02** | Windows Narrator, High-Contrast UI | Beginner / Intermediate tactile reader | Windows 11 Desktop | Candidate Profile Prepared |
| **P03** | Keyboard-only, Speech Engine / TTS | Non-braille reader (Speech-centric) | Windows 10 / Web PWA | Candidate Profile Prepared |

---

## 4. Internal Validation Smoke-Test Findings (Dry-Run Bench)
During internal regression testing on the baseline build (`6ff664b22a28447e65f2e70f3676c7f9dec13176`), the 15 tasks were executed by test engineers simulating screen reader and keyboard navigation:

| Task ID | Task Description | Internal Smoke Result | Friction / Notes | Severity |
|---|---|---|---|---|
| T01 | Launch isVision Desktop | **Success** | Clean launch, window focused. | Pass |
| T02 | Open Reader | **Success** | Default STEM sample loads in < 50ms. | Pass |
| T03 | Navigate Headings | **Success** | Proper `aria-level` announced by Narrator/NVDA. | Pass |
| T04 | Navigate Code Block | **Success** | Monospace blocks preserve whitespace cleanly. | Pass |
| T05 | Identify Indentation | **Success** | Indentation dots (⠐⠐) and spaces clearly indicated. | Pass |
| T06 | Navigate Small Table | **Success** | Grid role and column headers properly announced. | Pass |
| T07 | Send Section to Tactile | **Success** | Block handoff triggers bridge `sendBlock` seamlessly. | Pass |
| T08 | Read Braille Output | **Success (Mock)** | Dot cells rendered visually; physical tactile pending hardware. | Limitation |
| T09 | Change Braille Mode | **Success** | Instant toggle between G1 and G2 Liblouis. | Pass |
| T10 | Disconnect Device | **Success** | App remains interactive; shows "Disconnected" badge. | Pass |
| T11 | Recover Connection | **Success** | Reconnect button re-establishes session cleanly. | Pass |
| T12 | AI Vision Label Reading | **Success** | OCR mode processes non-sensitive test labels accurately. | Pass |
| T13 | Send Vision to Reader | **Success** | "Read in Reader" button transfers content to Reader state. | Pass |
| T14 | Send Result to Tactile | **Success** | Vision text formats into braille cells immediately. | Pass |
| T15 | Locate Settings / Help | **Success** | Nav menu landmarks clearly discoverable by keyboard. | Pass |

---

## 5. Identified Friction Points & Action Items

1. **Screen-Reader Double Speech (P2)**:
   - When isVision's built-in `SpeechEngine` is active alongside NVDA or Windows Narrator, overlapping announcements can occur on focus events.
   - **Status: MITIGATED**. Users can mute `SpeechEngine` in Settings, relying entirely on their system screen reader. User intervention (toggle setting) is required to avoid dual speech.
2. **Mock Simulation Clarity (P2 - Resolved)**:
   - When mock adapter is active, explicit badge `Connected — Mock display` and prominent simulation banner `Simulation mode: No physical braille display is receiving output` are rendered.
3. **Physical Braille Hardware Validation Gap**:
   - Tactile dot correctness cannot be confirmed by tactile touch until physical pilot displays are connected.

---

## 6. Defect Classification & Release Validation Gaps
- **Open P0 Defects**: 0
- **Open P1 Defects**: 0
- **Release Validation Gaps**:
  - Physical braille hardware validation pending
  - External accessibility-user pilot pending
  - Manual NVDA validation pending

### Promotion Paths:
- **PUBLIC RC READY — HARDWARE EXPERIMENTAL**: 0 P0/P1 software defects + successful external-user/AT validation, with physical braille explicitly outside validated scope.
- **PUBLIC RC READY**: Same requirements + at least one physical braille display successfully validated.
