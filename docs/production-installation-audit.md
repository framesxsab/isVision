# isVision — Production Installation & Dependency Audit

Document Version: 1.0 (Phase 7 Distribution)
Target Platform: Windows x64 (Primary), Cross-Platform PWA
Last Updated: 2026-09-22

---

## 1. Supported Deployment Modes

isVision supports three distinct, fully classified deployment modes:

### Mode A — PWA Only (Web / Browser Standalone)
- **Target Audience**: Users reading documents, practicing tactile braille on screen/audio, or using AI visual assistance without native OS assistive technology drivers.
- **Runtime Requirements**: Modern evergreen web browser (Chromium, Firefox, Safari) with Service Worker and Cache API support.
- **Hardware Needed**: None (uses screen, speakers, microphone, webcam, keyboard).
- **Offline Capability**: Reader local/cached documents, Tactile Lab on-screen braille display & drill, Audio earcons, Settings persistence.
- **Unavailable**: Native BRLTTY hardware display relay, local companion bridge.
- **Installation**: One-click PWA installation via browser install prompt ("Add to Home Screen" / "Install isVision").

### Mode B — PWA + Local Companion (Mock Adapter)
- **Target Audience**: Developers, educators, and testers validating the companion protocol, loopback communication, or end-to-end accessible document streaming without physical braille hardware.
- **Runtime Requirements**: PWA (browser) + standalone `isvision-companion.exe` running on loopback (`127.0.0.1:8765`).
- **Hardware Needed**: Standard PC running Windows x64.
- **Offline Capability**: All Mode A features + full local companion bridge frame transport, cell simulation, and disconnect/reconnect resilience.
- **Unavailable**: Physical braille pin actuation (simulated in software log/mock memory).
- **Installation**: PWA installed or opened in browser; `isvision-companion.exe` executed locally (no Python or admin privileges required).

### Mode C — PWA + Local Companion + BRLTTY
- **Target Audience**: Users with supported refreshable braille displays running via the local BRLTTY daemon.
- **Runtime Requirements**: PWA + `isvision-companion.exe` + active BRLTTY daemon with BrlAPI enabled (`127.0.0.1`).
- **Hardware Needed**: Compatible refreshable braille display connected via USB or Bluetooth.
- **Software Dependencies**: BRLTTY for Windows (installed separately from `brltty.app`) with `python3-brlapi` or BrlAPI client library.
- **Note on Hardware Honesty**: Phase 7 validates the software packaging, connection negotiation, protocol contract, and daemon communication. **REAL PHYSICAL BRAILLE DISPLAY VALIDATION: NOT PERFORMED** in this phase without verified physical hardware.

---

## 2. PWA (Client) Dependency Inventory

### Production Dependencies (`pwa/package.json`)
| Package | Version | Purpose | Bundle Impact | License |
|---|---|---|---|---|
| `dompurify` | ^3.4.5 | HTML sanitization for imported Reader content and SVG math | ~17 kB (gzipped) | Apache-2.0 / MPL-2.0 |
| `liblouis` | ^0.4.0 | WASM-based Braille translation engine (Grade 1, Grade 2) | Loaded dynamically (~1.2 MB WASM) | LGPL-3.0 |
| `react` | ^19.1.0 | Core UI rendering framework | Core runtime | MIT |
| `react-dom` | ^19.1.0 | DOM bindings for React | Core runtime | MIT |
| `react-router-dom` | 6.30.3 | Client-side routing and deep-linking | Core navigation | MIT |
| `zustand` | ^5.0.5 | Lightweight client state management with persistence | ~3 kB (gzipped) | MIT |

### Development & Build Dependencies (`pwa/package.json`)
| Package | Version | Purpose |
|---|---|---|
| `@axe-core/playwright` | ^4.11.3 | Automated WCAG 2.1 AA accessibility auditing in E2E tests |
| `@playwright/test` | ^1.60.0 | End-to-end browser testing and accessibility test suite |
| `@types/*` | Various | TypeScript type definitions |
| `@vitejs/plugin-react` | ^4.5.2 | Fast Refresh and JSX transformation |
| `autoprefixer` | ^10.4.21 | CSS vendor prefixing |
| `postcss` | ^8.5.4 | CSS post-processing pipeline |
| `tailwindcss` | ^3.4.17 | Utility-first styling framework |
| `typescript` | ^6.0.3 | Static type checking |
| `vite` | ^6.3.5 | Modern frontend build tool and dev server |
| `vite-plugin-pwa` | ^0.21.1 | PWA manifest generation and Workbox service worker bundling |
| `vitest` | ^3.2.4 | Unit and integration test runner |

---

## 3. Local Companion Runtime & Packaging Inventory

### Runtime Dependencies (Standalone Binary)
When packaged with PyInstaller into `isvision-companion.exe`, the executable bundles:
1. **Python Embedded Runtime**: Python 3.14 (amd64) isolated interpreter.
2. **Standard Library Modules**:
   - `asyncio`: Event loop and asynchronous task scheduling.
   - `json`: Protocol message serialization and schema validation.
   - `logging`: Structured, content-safe application logging.
   - `argparse`: CLI arguments parsing (`--version`, `doctor`, `--port`, etc.).
   - `uuid`: Secure session ID and token generation.
   - `hashlib`: Token hashing and integrity verification.
   - `socket`: Port availability checks and loopback interface binding.
   - `typing`: Type annotations.
   - `dataclasses`: Protocol data structures.
3. **Third-Party Package**:
   - `websockets` (15.0.1): High-performance, RFC 6455 compliant WebSocket server implementation.
4. **Optional Dynamic Dependency**:
   - `brlapi`: BrlAPI Python bindings for connecting to a local BRLTTY daemon. If absent, the companion degrades gracefully to Mock mode and reports BrlAPI as "not installed" in `doctor`.

### Packaging Tools
- `pyinstaller` (6.22.3): Standalone single-file binary generator for Windows x64.
- `tools/build_companion.py`: Clean build script with checksum generation and smoke validation.

---

## 4. Hardware and Platform Honesty Declaration

- **Validated Hardware Platforms**: Windows 11 x64 (OS Build 26100.x), Intel/AMD64.
- **Validated Browsers**: Google Chrome (Chromium), Microsoft Edge.
- **Physical Braille Hardware**: **NOT PERFORMED**. Software protocol, mock adapter, and BrlAPI contracts are verified via automated mocks and daemon interfaces. Real hardware requires vendor-specific testing.
