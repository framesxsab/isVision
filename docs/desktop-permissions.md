# isVision Desktop — Capabilities & Permissions Specification

Document Version: 1.0 (Phase 8 Release Candidate)
Target Platform: Windows x64 (Tauri 2 Core)
Last Updated: 2026-09-22

---

## 1. Principle of Least Privilege

In strict adherence to Section 8 and Section 9 of the Phase 8 Master Instructions, the desktop application operates on a zero-wildcard, least-privilege IPC model.

The frontend webview is strictly prohibited from:
- Spawning arbitrary operating system processes.
- Traversing arbitrary filesystem paths.
- Executing arbitrary shell scripts.
- Opening raw network sockets outside configured loopback/cloud endpoints.

---

## 2. Granular IPC Command Whitelist

The desktop bridge permits only the following explicit commands crossing the Webview $\leftrightarrow$ Rust Core boundary:

| Command Name | Justification | Invoking Module | Payload / Data Across Boundary | Behavior If Denied |
|---|---|---|---|---|
| `get_capabilities` | Discovers device capabilities (cells, 6/8-dot, BRLTTY status) | `TactileOutputPage.tsx` | Input: none. Output: `BridgeCapabilities` | Degrades to Mode A (on-screen only) |
| `send_document_block` | Relays structured reading block (headings, code, tables) to tactile display | `ReaderPage.tsx` | Input: `BridgeDocumentBlock` (type, text, tactileText). Output: `block_ack` | Document displayed on screen only |
| `send_braille_frame` | Streams braille dot masks to hardware display cells | `TactileLab.tsx` | Input: `BridgeBrailleFrame` (index, cellStart, masks array). Output: `frame_ack` | Frame rendered visually on screen |
| `clear_display` | Wipes braille pins on disconnect or navigation away | `PageShell.tsx`, `TactileOutputPage.tsx` | Input: none. Output: `clear_ack` | Pins remain until device power cycle |
| `get_device_status` | Factual diagnostics for Troubleshoot page | `TroubleshootPage.tsx` | Input: none. Output: `DeviceStatusReport` | Diagnostic row shows "Unknown" |
| `isvision_sidecar_restart` | User-initiated companion sidecar recovery | `TroubleshootPage.tsx` | Input: none. Output: status boolean | Displays manual restart instructions |

---

## 3. Data Boundary & Privacy Enforcement

- **Zero Content Leakage**: Native IPC commands transmit only the active text block or braille pin mask needed for immediate physical display.
- **No Disk Buffering**: Neither the Rust core nor the webview writes transient braille frames to disk.
- **No Token In Desktop IPC**: Because the Tauri webview and native core run within the same local process boundary, manual pairing tokens are omitted from desktop IPC, eliminating friction while preserving security.
