# isVision — Offline Capability Matrix

Document Version: 1.0 (Phase 7 Distribution)
Last Updated: 2026-09-22

---

## 1. Feature Offline Classification

isVision avoids generic "offline-ready" claims. The table below provides a factual, granular breakdown of every system capability and its network dependency.

| Feature / Subsystem | Capability Status | Prerequisite / Details |
|---|---|---|
| **Reader — Local/Pasted Text** | **Fully Offline** | Parses directly in-browser using local JavaScript parser. |
| **Reader — Previously Loaded Documents** | **Offline After First Use** | Retained in session memory during active tab session. |
| **Reader — Markdown & Heading Structure** | **Fully Offline** | Headings, math blocks, tables parsed via pure client logic. |
| **Reader — Remote URL Fetch** | **Online Required** | Requires network connectivity to fetch external web content. |
| **Braille Translation (Computer Braille)** | **Fully Offline** | ASCII/Unicode 6-dot braille table bundled in JS runtime. |
| **Braille Translation (Liblouis Grade 1/2)** | **Offline After First Use** | WASM binary and table assets cached via Service Worker on initial load. |
| **Tactile Drill & Practice Mode** | **Fully Offline** | Quiz logic, pin generation, and score calculation run locally. |
| **Hardware Emulator (WebHID / Serial)** | **Fully Offline** | Direct USB/Serial port communication via browser hardware APIs. |
| **Local Companion Bridge (Loopback)** | **Fully Offline** | Connects to `127.0.0.1:8765` over local OS loopback (no external internet). |
| **BRLTTY Application Relay** | **Fully Offline** | Relays blocks from companion to local BRLTTY daemon over IPC. |
| **Speech Synthesis (TTS)** | **Depends on Browser/OS** | Native `window.speechSynthesis` voices are offline; remote network voices degrade. |
| **Voice Navigation (Speech Recognition)** | **Depends on Browser/OS** | Chrome uses cloud recognition; Edge/Safari support varies; degrades gracefully to manual/keyboard. |
| **Voice Navigation (Deterministic Parsing)** | **Fully Offline** | Built-in regex and token matching for navigation commands runs locally. |
| **AI Vision — Scene Description** | **Online Required** | Requires Cloudflare Worker and NVIDIA Vision cloud models. |
| **TypeSafe System One (Jev Triage)** | **Online Required** | Cloud-based structured decision model; falls back to deterministic local heuristic if offline. |

---

## 2. Failure Handling & Degradation Guarantees

1. **Clear Error Attribution**: The application never groups cloud unavailability and local companion disconnect into a single "Network error". Each shows distinct diagnostic guidance.
2. **Deterministic Fallbacks**:
   - If AI Vision is triggered while offline, the system immediately announces "AI Vision requires an internet connection" without attempting hanging retries.
   - If a selected Liblouis braille table is not cached, the system alerts the user explicitly rather than silently substituting an incorrect braille standard.
   - If Voice Recognition is unsupported or disconnected, keyboard navigation (F6 hotkey, number keys, arrow keys) remains fully operational.
