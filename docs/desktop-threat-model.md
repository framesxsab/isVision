# isVision Desktop — Security Threat Model

Document Version: 1.0 (Phase 8 Release Candidate)
Target Platform: Windows x64 (Tauri 2 Core)
Last Updated: 2026-09-22

---

## 1. Threat Landscape & Architecture Shift

Moving from a browser-only PWA to a native desktop shell fundamentally alters the application trust boundary. In desktop mode, isVision executes native machine code and communicates with local OS services and assistive daemons (BRLTTY).

```text
┌─────────────────────────────────────────────────────────────┐
│                    UNTRUSTED BOUNDARY                       │
│  Remote Content, Uploaded Files, Third-Party Braille Tables │
└─────────────────────────────────────────────────────────────┘
                               │
                               ▼ Sanitization (DOMPurify, Schema Validator)
┌─────────────────────────────────────────────────────────────┐
│                   TAURI WEBVIEW BOUNDARY                    │
│  React/Vite Frontend (PWA Core)                             │
│  - No Node.js integration                                   │
│  - Restricted CSP                                           │
│  - Transport Abstraction (TauriBridgeTransport)             │
└─────────────────────────────────────────────────────────────┘
                               │
                               ▼ Explicit IPC Whitelist (invoke())
┌─────────────────────────────────────────────────────────────┐
│                     NATIVE RUST CORE                        │
│  - Least-Privilege Capabilities                             │
│  - Zero Arbitrary Shell Execution                           │
│  - Pinned Sidecar Process Manager                           │
└─────────────────────────────────────────────────────────────┘
                               │
                               ▼ Local IPC (BrlAPI Socket 127.0.0.1)
┌─────────────────────────────────────────────────────────────┐
│                  LOCAL ASSISTIVE HARDWARE                   │
│  BRLTTY Daemon & Refreshable Braille Displays               │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Threat Analysis & Countermeasure Matrix

### 2.1 Malicious Webview Content & Remote Code Execution (RCE)
- **Threat**: Malicious HTML/SVG in an imported document attempts to execute arbitrary code or exploit webview vulnerabilities.
- **Countermeasure**:
  1. Content is strictly sanitized via `DOMPurify` before DOM insertion.
  2. The webview has zero Node.js bindings; `window.require` and `process` do not exist.
  3. Strict Content Security Policy (CSP) forbids inline scripts (`'unsafe-inline'` disabled in production) and remote script injection.

### 2.2 IPC Command Abuse & Privilege Escalation
- **Threat**: Injected JavaScript invokes arbitrary native functions or operating system shell commands.
- **Countermeasure**:
  1. Tauri capabilities file explicitly defines permitted command endpoints (`get_capabilities`, `send_document_block`, `send_braille_frame`, `clear_display`).
  2. No generic `execute_command` or raw process spawning commands exist.
  3. Command arguments are strictly typed and parsed in native code.

### 2.3 Sidecar Hijacking & Path Replacement
- **Threat**: A local attacker replaces the companion executable with a malicious binary.
- **Countermeasure**:
  1. The sidecar executable path is resolved strictly from the protected application installation folder (`%ProgramFiles%\isVision\` or app bundle).
  2. The application will not load arbitrary sidecars from user-writable temporary directories or user input paths.
  3. Binary hash verification validates the bundled executable against the known build hash.

### 2.4 Argument Injection
- **Threat**: Malicious arguments passed to the companion sidecar alter its binding address from `127.0.0.1` to `0.0.0.0`.
- **Countermeasure**:
  1. The native core spawns the sidecar with hardcoded, immutable arguments (`--host 127.0.0.1 --port 8765 --adapter ...`).
  2. User-controlled strings are never concatenated into CLI arguments.

### 2.5 Sensitive Tactile Content Exposure
- **Threat**: Personal reading text, passwords, or medical documents translated into braille are persisted or leaked through logs.
- **Countermeasure**:
  1. Neither the webview nor the native bridge persists braille frame text to disk.
  2. Crash dumps and logger filters redact message payloads; only frame counts and status codes are recorded.

### 2.6 Update Tampering & Unsigned Binary Status
- **Threat**: An attacker distributes a modified binary masquerading as an isVision release.
- **Countermeasure**:
  1. All official release artifacts publish cryptographic SHA-256 hashes in `SHA256SUMS.txt` and `release-manifest.json`.
  2. Unsigned status is declared openly: users are instructed to verify checksums.
  3. Automatic background updater is disabled until digital EV code signing certificates are secured.
