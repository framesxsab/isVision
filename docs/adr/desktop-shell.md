# Architecture Decision Record (ADR): Desktop Shell Selection for isVision

- **Status**: Accepted
- **Date**: 2026-09-22
- **Author**: isVision Desktop Architecture Team
- **Phase**: Phase 8 Desktop Release Candidate

---

## 1. Context

In Phase 7, isVision achieved successful standalone packaging of the local companion daemon (`isvision-companion-0.3.0-windows-x64.exe`). However, browser architectural constraints remain:
1. When the PWA is hosted on public HTTPS (`https://*.isvision.app`), modern browsers (Chromium, Firefox, Safari) enforce W3C Private Network Access (PNA) and Mixed Content blocks against insecure loopback WebSockets (`ws://127.0.0.1:8765`).
2. Requiring users to toggle insecure browser flags (`chrome://flags/#unsafely-treat-insecure-origin-as-secure`) is unacceptable for production and violates the Master Instructions.
3. Requiring blind users to open a terminal, run an executable, and manually copy a pairing token creates friction and defeats the vision of an accessible, consumer-grade assistive tool.

isVision requires a desktop shell that wraps the existing React/Vite frontend and communicates with local assistive technology (BRLTTY) over a secure, native IPC channel.

---

## 2. Alternatives Evaluated

| Evaluation Pillar | Tauri 2 (Preferred) | Electron | Browser + Loopback Only |
|---|---|---|---|
| **Binary / Distribution Size** | **~10–15 MB** (Uses OS WebView2) | ~90–130 MB (Bundles Chromium + Node) | 13.92 MB companion only |
| **Memory Footprint** | **Low (~40–70 MB)** | High (~180–350 MB) | Normal browser tab |
| **Security Boundary** | **Explicit capability-based IPC**; no Node access in webview | Node integration hazards; complex context isolation | Blocked by browser PNA / Mixed Content |
| **Sidecar Process Support** | **Built-in managed sidecar lifecycle** | Manual `child_process.spawn` | Manual user terminal execution |
| **Accessibility (Windows)** | **Native UIA via WebView2** (NVDA, Narrator, JAWS supported) | Good Chromium a11y engine | Standard browser a11y |
| **Windows Packaging** | **MSI / NSIS / WiX bundled via CLI** | `electron-builder` / NSIS | Unpackaged raw executable |
| **Frontend Compatibility** | **100% compatible with existing React/Vite `dist/`** | 100% compatible | Native web PWA |
| **Toolchain Requirement** | Requires Rust (`cargo`/`rustc`) + MSVC C++ | Requires Node.js + Python/build tools | Python + PyInstaller |

---

## 3. Decision

We adopt **Tauri 2** as the target desktop runtime architecture for isVision desktop mode:

1. **Dual Product Surfaces**:
   - **Web Mode (PWA)**: Remains active for browser users, mobile devices, and cloud AI features.
   - **Desktop Mode (Tauri Shell)**: Provides a single-click desktop installation for Windows x64.
2. **Native IPC Transport**:
   - Replaces the loopback WebSocket (`ws://127.0.0.1`) on the desktop critical path with a native Tauri command transport (`invoke('send_document_block')`, `invoke('send_braille_frame')`, etc.).
   - Eliminates browser mixed-content blocks entirely from desktop usage.
3. **Managed Companion Sidecar**:
   - The packaged companion (`isvision-companion-0.3.0-windows-x64.exe`) is bundled as an embedded sidecar managed by the desktop shell.
   - Lifecycle (start, monitor, health check, restart, graceful termination) is managed automatically by the application.
   - No terminal or manual pairing token entry is required in desktop mode.
4. **Toolchain Prerequisites**:
   - In environments where the native Rust compiler toolchain is temporarily absent, the frontend cleanly abstracts the transport layer (`BridgeTransport`), allowing automated testing of both `TauriBridgeTransport` and `WebSocketBridgeTransport` via mock native backends.

---

## 4. Security & Privacy Consequences

- **Least Privilege**: The webview is strictly forbidden from executing arbitrary shell commands, accessing raw files outside user-chosen dialogs, or spawning arbitrary processes.
- **Sidecar Integrity**: The bundled sidecar is pinned at build time and verified via SHA-256 hash.
- **Zero Content Telemetry**: Native IPC messages containing braille cells or document blocks remain local and are never logged or transmitted.
