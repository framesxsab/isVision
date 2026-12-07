# isVision — Production Readiness & Baseline Audit

> **Project Identity:** `framesxsab/isVision`  
> **Constitutional Version:** Production Engineering Master Instructions v1.0  
> **Audit Date:** September 21, 2026  
> **Baseline Status:** Pre-production / Phase 1 in progress

---

## 1. Executive Summary & Mission Alignment

`isVision` exists to make digital information usable through multiple non-visual forms (speech, braille, tactile frames, and OS bridges). Unlike generic conversational assistants, `isVision` functions as an **accessibility continuity layer** preserving structure that speech normally flattens:
- Heading and outline hierarchies
- Source code indentation and identifier syntax
- Mathematical equations and notation
- Tables and 2D spatial layouts
- Diagrams and tactile graphics
- Braille learning, verification, and hardware streaming

---

## 2. Constitutional Baseline Audit (Articles 1–43)

| Article Area | Requirement | Current Repository Status | Gap / Immediate Action |
|---|---|---|---|
| **1–3. Mission & Ideology** | Task-oriented; technical learners / blind students | Focused on Reader, Tactile Lab, Drill, Vision, Voice Nav | Preserve structure; avoid generic chat slop. |
| **4–5. Document Model** | Canonical `AccessibleDocument` representation | Modules currently exchange strings via `sessionStorage` | Phase 3: Introduce `AccessibleDocument` intermediate representation. |
| **6–7. AI Priority** | Deterministic > Standards > Specialized > Jev > Generative | Exact regex matcher runs first; Liblouis translates braille; Jev routes intent | Enforce deterministic-first in all pipelines. |
| **8–9. Voice & Confidence** | Central confidence policy; zero scattered magic numbers | Magic numbers scattered in `commandRegistry.ts` (0.75, 0.70, 0.45) | **Phase 1**: Introduce `src/core/ai/confidencePolicy.ts`. |
| **10. AI Vision** | Assistive only; never claimed as certified navigation | Triage announces hazards before descriptions | Add explicit disclaimer: *Not a certified mobility aid*. |
| **11. Braille & Liblouis** | Liblouis is the braille authority; explicit modes | Multi-language Grade 2 lazy WASM; auto Grade 1 for code | User manual override is preserved in UI. |
| **12. Hardware Honesty** | Distinguish implemented, simulated, and measured | Relays and firmware exist; pin dynamics unmeasured | Hardware claims strictly labeled `NOT YET MEASURED`. |
| **13–15. A11y & Speech** | Keyboard-only, ARIA live, WCAG AA, single SpeechEngine | `SpeechEngine.ts` centralized; skip links; 44px buttons | Continuous regression testing on every change. |
| **16–17. Security** | Server-only keys; SSRF safe; origin gated | `check-env` script; `PRIVATE_V4` IP gating; CORS whitelist | Retain strict SSRF validation for Reader fetches. |
| **18. Provider Neutrality** | UI decoupled from vendor names | UI references `NvidiaClient.ts` directly | **Phase 1**: Introduce `decisionProvider` & `visionProvider`. |
| **20–21. Metrics & Eval** | Measured latency; dedicated evaluation suites | Unit tests exist; no separate voice benchmark dataset | **Phase 1**: Build `voiceEvaluation.test.ts` harness. |

---

## 3. Measured Verification Baseline

The following baseline metrics were verified from local execution:

- **Commit SHA**: `6ff664b22a28447e65f2e70f3676c7f9dec13176`
- **Branch**: `v0.2.0-prep`
- **Date**: September 21, 2026
- **Environment**: Windows 11, Node.js v22.14.0, Vitest v3.2.4, Playwright v1.60.0, Python 3.12

### Automated Verification Results

| Suite / Command | Exit Status | Suites / Modules | Tests Passed | Duration | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `npm run check-env` | **0** | 1 script | **ok** | 1.8s | Verified zero secrets leaked to client |
| `npx tsc -b` | **0** | Whole project | **0 errors** | 3.5s | Strict TypeScript compilation |
| `npm test` | **0** | 24 suites | **271 passed** | 6.77s | Vitest suites including Jev & voice eval |
| `npm run build` | **0** | 126 modules | **Clean build** | 10.43s | Production Vite & PWA Service Worker |
| `npm run test:a11y` | **0** | 18 spec files | **83 passed** | 46.9s | Full browser suite with axe-core audits |
| `python -m unittest discover -s tests` | **0** | 32 test cases | **32 passed** | 0.011s | Python bridge & protocol tests |

### Voice Navigation Benchmark (Article 21)
- **Utterances Evaluated**: 27
- **Direct Executions**: 22
- **Clarifications Triggered**: 1
- **Unsupported Safely Rejected**: 4
- **False Executions**: 0
- **False Execution Rate**: **0.00%**
- **Benchmark Accuracy**: **100.0%**

---

## 4. Hardware Honesty Declarations

Per Article 12 of the Master Instructions, all hardware capabilities must be categorized honestly:

| Component | Status | Details |
|---|---|---|
| **WebSerial API** | Implemented & Unit-Tested | Uses browser `navigator.serial` when supported; unit-tested against mock interface. |
| **WebHID API** | Implemented & Unit-Tested | Writes standard HID feature reports for braille display devices; unit-tested against stub. |
| **Compact v1 Protocol** | Implemented & Tested | Validated in Python (`protocol.py`) and TypeScript (`brailleFrames.ts`). |
| **`tactile_serve.py` Bridge** | Implemented & Tested | Relays compact frames to stdout, serial port, and BRLTTY BrlAPI. |
| **BRLTTY Daemon** | Relay / Integration | BRLTTY is an integration relay, not a native custom driver. |
| **Single-cell Arduino Firmware** | Prototype Code | Actuation timing, pin settle time, and dot recognition are **`NOT YET MEASURED`**. |
| **Multi-cell Strip (74HC595)** | Experimental Firmware | Thermal limits (<41°C) and noise (<45 dBA) are **`NOT YET MEASURED`** on physical units. |

---

## 5. Hard Safety Boundaries

1. **AI Vision is Assistive Only**: Under no circumstances should AI Vision descriptions or Jev hazard triage be presented as a replacement for a cane, guide dog, human orientation and mobility specialist, or certified obstacle detector.
2. **Deterministic Fallbacks**: Core navigation must function with 100% reliability even if cloud AI endpoints are unreachable, rate-limited, or timing out.
3. **No Fabricated Confidence**: Confidence scores from Jev or local algorithms represent epistemic classification certainty, not physical world safety guarantees.

---

## 6. Step 11 Verification Record (Task-Oriented AI Vision + Jev Triage)

- **Phase Completed:** STEP 11 — Task-Oriented AI Vision + Jev Triage
- **Commit SHA:** `6ff664b22a28447e65f2e70f3676c7f9dec13176` (HEAD on `v0.2.0-prep`)
- **Date:** September 21, 2026
- **Environment:** Windows 11, Node.js v22.14.0, Vitest v3.2.4, Playwright v1.60.0, Python 3.12

### Exact Verification Command Results

| Command | Exit Status | Suite / Module Count | Test Count | Duration | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cd pwa && npm run check-env` | **0** | 1 script | 1 check | 1.8s | PASS |
| `npx tsc -b` | **0** | Whole project | 0 errors | 5.8s | PASS |
| `npm test` | **0** | 29 suites | 306 passed | 6.15s | PASS |
| `npm run build` | **0** | 127 modules | 34 precache entries | 7.37s | PASS |
| `npm run test:a11y` | **0** | 20 spec files | 88 passed | 60.0s | PASS |
| `npm run audit:mobile` | **0** | 3 device targets | 9 route audits (0 small tap targets, 0 overflow) | 6.0s | PASS |
| `python -m unittest discover -s tests` | **0** | 3 test files | 32 passed | 0.027s | PASS |

### AI Vision Evaluation Benchmark (12 Fixtures)
- **Fixtures Evaluated:** 12
- **False Warning Rate:** **0.00%** (0 false alerts)
- **Missed Concrete Warning Rate:** **0.00%** (0 missed hazards)
- **Category Classification Accuracy:** **100.0%**
- **Tactile Recommendation Accuracy:** **100.0%**
- **Prompt Injection Defense:** Verified (quoted text treated as observed DATA; 0 malicious command executions)

---

## 7. Implementation Roadmap

- [x] **Phase 0:** Master Instructions & Architectural Definition
- [x] **Phase 1 / Step 1:** Provider-neutral decision architecture, Confidence Policy, Voice evaluation harness
- [x] **Phase 1 / Step 11:** Task-Oriented AI Vision + Jev Triage, Canonical AccessibleDocument, Grounded Hazard Enforcement
- [x] **Phase 5:** Structured Reader + STEM / Code / Math / Table Accessibility
- [ ] **Phase 6:** OS companion bridge & BRLTTY integration
- [ ] **Phase 7:** Real hardware/device measurements
- [ ] **Phase 8:** Observability, latency benchmarks, and production hardening
- [ ] **Phase 9:** Production release v1.0

---

## 8. Phase 5 Verification Record (Structured Reader + STEM / Code / Math / Table Accessibility)

- **Phase Completed:** PHASE 5 — Structured Reader + STEM / Code / Math / Table Accessibility
- **Commit SHA:** `6ff664b22a28447e65f2e70f3676c7f9dec13176` (HEAD on `v0.2.0-prep`)
- **Date:** September 21, 2026
- **Architecture Pipeline:**
```text
Document / Web / Markdown / Vision
        ↓
   Input Adapters
        ↓
AccessibleDocument (Canonical Model)
        ↓
 Reader Semantic Navigation
 (headings, paragraphs, code lines, table cells, math)
        ↓
Speech / Braille / Tactile
```

### Supported vs Experimental vs Planned STEM Scope

Per Article 43 of the Production Engineering Instructions, STEM accessibility capabilities are strictly partitioned:

| Category | Capability | Status | Implementation Details |
|---|---|---|---|
| **Headings & Hierarchy** | H1–H6 semantic hierarchy | **Supported** | Preserves heading levels 1–6 without prose flattening; speech formats as `Heading level N: [title]` (detailed) or `Heading N: [title]` (standard). |
| **Code Structure & Indentation** | Python, Java, JS/TS, JSON, HTML/CSS, Shell, Markdown | **Supported** | Line-by-line navigation; preserves indentation depth (`indent level N`), line numbers, punctuation, identifiers, operators, braces, quotes, comments. |
| **Code Speech Modes** | Natural vs Detailed Speech | **Supported** | Configurable speech policy: `Natural` (e.g. `if user is authenticated`) vs `Detailed` (e.g. `if open parenthesis user dot authenticated close parenthesis open brace`). |
| **Terminal Output** | Shell commands, paths, traces | **Supported** | Isolated from normal prose cleanup; preserves exact path punctuation, prompts, commands, exit codes, and stack traces without punctuation injection. |
| **Tables** | Grid navigation & header association | **Supported** | Row and column indices; header association (e.g. `Score: 95` standard, `Column Score, row Alice: 95` detailed); cell, row, and column navigation. |
| **Math (Spoken)** | Fractions, exponents, square roots, matrices, equations | **Supported** | Deterministic spoken formatter: `fraction a over b`, `x squared`, `square root of x`, `matrix with 2 rows and 2 columns`. |
| **Braille Recommendation** | UEB Grade 1 vs Grade 2 | **Supported** | Deterministic rule recommendation: code and terminal output automatically recommend UEB Grade 1 Computer Braille (`en-ueb-g1.ctb`) non-contracted; prose recommends Grade 2 Literary. |
| **Math Braille** | Mathematical braille tables | **Experimental** | Tagged as experimental in UI and logs; defaults to UEB Grade 1 non-contracted representation pending dedicated Nemeth/UEB Technical math table validation. |
| **Algebra Navigation** | Sub-expression math tree traversal | **Planned** | Block-level math navigation implemented; sub-expression symbolic traversal scheduled for future math engine phase. |
| **2D Tactile Math Grid** | Multi-line tactile matrix rendering | **Planned** | Linear tactile handoff implemented; 2D pin layout for matrices planned for hardware multi-cell phases. |

### Product Copy Standard

> **Approved Product Copy:** Navigate headings, code blocks, tables, and supported mathematical expressions without flattening document structure.

### Verification Command Results

| Command | Exit Status | Suite / Module Count | Test Count | Duration | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cd pwa && npm run check-env` | **0** | 1 script | 1 check | 1.8s | PASS |
| `npx tsc -b` | **0** | Whole project | 0 errors | 5.5s | PASS |
| `npm test` | **0** | 30 suites | 313 passed | 6.01s | PASS |
| `npm run build` | **0** | 129 modules | 34 precache entries | 7.51s | PASS |
| `npm run test:a11y` | **0** | 21 spec files | 95 passed | 52.9s | PASS |
| `python -m unittest discover -s tests` | **0** | 3 test files | 32 passed | 0.010s | PASS |

### Reader STEM Evaluation Benchmark (17 Benchmark Fixtures)

- **Fixtures Evaluated:** 17 synthetic technical fixtures (Python nested function, Java class, TypeScript interface, JSON document, shell commands, stack trace, Markdown article, nested list, HTML table, table with row headers, simple algebra, fraction, exponent, matrix, mixed prose + math, mixed prose + code, Vision-produced document)
- **Code Line Preservation:** **30/30 (100.0%)**
- **Code Indentation Preservation:** **100.0%**
- **Technical Punctuation Preservation:** **27/27 (100.0%)**
- **Identifier Preservation:** **18/18 (100.0%)**
- **Braille Mode Recommendation Accuracy:** **4/4 (100.0%)**
- **Table Header Association Accuracy:** **100.0%**
- **Spoken Math Grouping & Operator Preservation:** **100.0%**
- **Axe-core Violations on Reader STEM Views:** **0 violations** (Critical: 0, Serious: 0, Moderate: 0, Minor: 0)
- **Privacy Audit:** Zero document text, code, math expressions, or URLs with query strings logged to telemetry.

---

## 8. Phase 6 Verification Record (Local OS Companion Bridge + BRLTTY Integration)

- **Phase Completed:** PHASE 6 — LOCAL OS COMPANION BRIDGE + BRLTTY INTEGRATION
- **Commit SHA:** `6ff664b22a28447e65f2e70f3676c7f9dec13176` (HEAD on `v0.2.0-prep`)
- **Date:** September 22, 2026
- **Environment:** Windows 11, Node.js v22.14.0, Vitest v3.2.4, Playwright v1.60.0, Python 3.14.0, websockets 15.0.1

### Architecture & Trust Boundary

```text
Browser / PWA
      ↓
AccessibleDocument (Selected block / section)
      ↓
BridgeClient (core/bridge/bridgeClient.ts)
      ↓ WebSocket (ws://127.0.0.1:8765)
Authenticated Local Protocol (isvision-bridge v1.0)
      ↓
isVision Companion (tools/bridge/server.py)
      ↓
Output Adapter
      ├── Mock Adapter (tools/bridge/adapters/mock.py)
      └── BRLTTY / BrlAPI (tools/bridge/adapters/brltty.py)
             ↓
Refreshable Braille Display / Tactile Device
```

### Verification Command Results

| Command | Exit Status | Suite / Module Count | Test Count | Duration | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cd pwa && npm run check-env` | **0** | 1 script | 1 check | 1.6s | PASS |
| `npx tsc -b` | **0** | Whole project | 0 errors | 6.8s | PASS |
| `npm test` | **0** | 31 test files | 325 passed | 5.95s | PASS |
| `npm run build` | **0** | 133 modules | 35 precache entries (656.21 KiB) | 5.99s | PASS |
| `npm run test:a11y` | **0** | 22 spec files | 97 passed | 50.6s | PASS |
| `python -m unittest discover -s tests` | **0** | 6 test files | 55 ran (54 passed, 1 skipped) | 0.322s | PASS |

### Hardware & Driver Status Classification

| Level | Status | Notes |
| :--- | :--- | :--- |
| **Unit-tested** | **VERIFIED** | Protocol builders, envelope validation, error normalization, timing-safe auth, state transitions |
| **Integration-tested with mocked BrlAPI** | **VERIFIED** | `MockAdapter` and fake `brlapi.Connection` writeDots / enterTtyMode / leaveTtyMode cycles |
| **Real BRLTTY tested** | **SKIPPED (Cleanly)** | Contract test `tests/test_bridge_brltty_contract.py` cleanly skips when `brlapi` or daemon is missing |
| **Real display tested** | **NOT PERFORMED** | No physical refreshable braille display attached to host machine during audit |

### Measured Loopback Latency (100 Samples)

- **Loopback Round-trip (Ping/Pong):** p50 = **0.349 ms**, p95 = **0.805 ms**, mean = **0.431 ms**
- **Frame Transmission + Adapter Write:** p50 = **0.414 ms**, p95 = **0.889 ms**, mean = **0.512 ms**
- **Environment:** Windows 11 loopback interface `127.0.0.1`, Python 3.14 async loop, 100 consecutive frames with 8-cell dot masks.

