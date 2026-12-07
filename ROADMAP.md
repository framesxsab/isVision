# Roadmap — isVisible

> This file badges the original `docs/roadmap.md` phases 0–5 with `Status` so newcomers are not misled. Original phrasing preserved; see `docs/roadmap.md` for the verbatim plan.

| Phase | Goal | Status | Shipped in | Next PR (P0→P1) |
|---|---|---|---|---|
| **0 — Community & validation** | Interviews (12), workflows, 2 recurring problems, safety constraints | 🟡 Research | brief `docs/user-problem-brief.md:62-68` is hypothesis | `docs/research/field-notes.md` protocol (Phase 4) — no fabricated data |
| **1 — Software tactile renderer** | Liblouis frames + sim display + serial + keyboard/SR UI | 🟢 Done | `v0.1.0` (`brailleFrames`, `liblouisAdapter`, `HardwareEmulatorPage`, `tactile_serve`) | — |
| **2 — One-cell hardware** | 6/8-dot cell, MCU, latency/noise/heat/durability | 🟠 Prototype | `firmware/single-cell-arduino/` | `firmware/measurements.md` table for 51-57 constraints |
| **3 — 4–8-cell strip** | Multiple cells, nav buttons, braille keyboard, USB HID explore | 🟠 Prototype | `firmware/cell-strip-arduino/` (74HC595, `IN` lines) | parser fuzzer + 10 wpm sustained proof |
| **4 — Spatial tactile output** | SVG/bitmap → lines/regions, charts/grids/maps/math | 🟡 Research + prototype | `TactileGraphicsPage` + `graphicsConverter.ts` | scale legend + N=5 pilot (P2-4) |
| **5 — Integration** | NVDA/BRLTTY/Narrator/TalkBack/VoiceOver, doc formats, kit packaging | 🟠 Prototype (relay only) | `tactile_serve --out brltty` relays via `writeDots` | NVDA add-on spike *or* HID descriptor — keep relay honesty |

## Milestones (semver)

- **v0.1.0** `2026-08-24` — MIT LICENSE, governance, P0 a11y (Touch Explorer role + reduced-motion), hardware honesty, CI 83/83 — https://github.com/framesxsab/isVision/releases/tag/v0.1.0 — commit `e786794`
- **v0.2.0** (this branch `v0.2.0-prep`) — handoff + polish: `ACCESSIBILITY.md`, `ARCHITECTURE.md`, `DESIGN_SYSTEM.md`, `API.md`, `HARDWARE.md`, `FIELD_STUDY_PROTOCOL.md`, UX refinements, leaderboard hooks, `GOOD_FIRST_ISSUES.md` + 20 issues, full verify pipeline
- **v0.3.0** — field study: N=5–12 Task timing + SUS + anonymized `field-notes.md` (no fabricated participants), P2 tactile improvements (mistakes queue, extra Liblouis tables)
- **v0.4.0-rc** — daily-usability release candidate: Screen Reader Mode (`Alt+Shift+S`, Onboarding Step 1, Settings), simplified 4-item Primary Navigation + collapsible Advanced/Developer disclosure, 100% offline local file import (`.md`, `.txt`, `.html`, `.docx`, `.epub`, source code) + IndexedDB Library & Bookmarks (382 Vitest + 103 Playwright a11y + 73/74 Python + Tauri release build)
- **v0.5.0-rc** — Phase B.1 + B.2 release candidate: Real-Time Camera Framing Guidance (`frameAnalyzer.ts`) + 100% Offline OCR Fallback (`tesseract.js` v7, local `/ocr/` assets), Standard `.brf` Braille File Export (40/80-cell NABCC), and Bidirectional Braille Display Input across WebSocket, Tauri typed event relay (`isvision_bridge_input`), Python BrlAPI mapping, and Hardware Emulator (403 Vitest + 106 Playwright a11y + 75/76 Python + Tauri release build)
- **v0.6.0-rc** — Phase B complete release candidate (B.1–B.4): Three-tier 100% local PDF import via `pdfjs-dist` + `/pdf/pdf.worker.min.mjs` (Tagged `getStructTree()`, Untagged reading-order fallback, Scanned/Image-Only offline OCR handoff), expanded offline Liblouis tables (`en-comp8` 8-Dot Computer Braille, `es-g1`, `hi-g1`, `nemeth`), and zero-dependency recursive-descent Structural Math AST (`mathAst.ts`) sub-expression zoom navigation in Structured Reader (415 Vitest + 108 Playwright a11y with 0 axe-core violations + 75/76 Python + 18.64 MB standalone Tauri release build)
- **v0.7.0-rc** — Phase C.1 release candidate: System-wide Tauri global shortcuts (`CommandOrControl+Alt+R` Clipboard → Reader with window focus, `CommandOrControl+Alt+B` Clipboard → Braille/Tactile Output) via `tauri-plugin-global-shortcut v2.4.1` and `arboard v3.7.0`, conflict-resilient registration + diagnostics status (`get_shortcut_status`), and safe Web/PWA no-op fallback (421 Vitest + 110 Playwright a11y with 0 axe-core violations + 75/76 Python + 19.34 MB standalone Tauri release build)
- **v0.8.0-rc** — Phase C.1 + C.2 release candidate: Entry bundle hygiene trimming main PWA chunk from `338.49 kB` to `288.54 kB` via dynamic `import()` inside desktop shortcut handlers, pure deterministic `voiceCommandParser.ts` + offline-resilient command routing, and accessible Local / Manual Command Input fallback on `VoiceNavPage` preserving `screenReaderMode` (431 Vitest + 112 Playwright a11y with 0 axe-core violations + 75/76 Python + 19.35 MB standalone Tauri release build). Automated release preflight (`scripts/verify_release_preflight.py`) and pilot/hardware runbook published in [`docs/pilot-validation-runbook.md`](docs/pilot-validation-runbook.md) (Phase C.3); `DEVICE-TESTED` remains `BLOCKED` and `USER-VALIDATED` remains `UNVALIDATED`.

## Version strategy

Semver, conventional commits. Tags `v*` trigger `.github/workflows/release.yml` (build + generate-notes + attach `pwa/dist`). See `CHANGELOG.md` (Keep a Changelog).

## How this doc relates to `docs/roadmap.md`

`docs/roadmap.md` is the frozen Phase 0–5 charter (79 lines). This file is the live badge board that tracks it — edit this file when a phase moves, not the charter.
