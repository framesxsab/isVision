# isVision — Production Security & Privacy Review

Document Version: 1.0 (Phase 7 Distribution)
Last Updated: 2026-09-22

---

## 1. Local Companion Standalone Executable Security

Packaging the Python bridge server into a standalone executable (`isvision-companion-0.3.0-windows-x64.exe`) introduces distinct security boundaries evaluated below:

### Binary Extraction Paths & Temporary Directories
- **Mechanism**: PyInstaller `--onefile` extracts runtime binaries and standard library DLLs to Windows user temporary storage (`%LOCALAPPDATA%\Temp\_MEIxxxxxx`).
- **Permissions**: This directory inherits standard user-level ACLs (`CREATOR OWNER` and current user full control). Non-elevated accounts cannot modify or inspect contents across user boundaries.
- **Cleanup**: Upon clean process exit or signal termination, the temporary bootloader directory is removed.

### Local Loopback Binding & Network Isolation
- **Binding Interface**: The server binds strictly to `127.0.0.1` (IPv4) or `::1` (IPv6).
- **No Wildcard Interface**: The server never binds `0.0.0.0` or public network cards.
- **Firewall Behavior**: Because only loopback is bound, Windows Defender Firewall does not prompt for inbound LAN/public port allowances, preventing accidental exposure on shared LANs or coffee shop Wi-Fi.

### Session Authentication & Pairing Token Lifecycle
- **Token Generation**: A cryptographically random UUID v4 token is generated in memory on process startup.
- **Zero Disk Persistence**: The pairing token is **never** written to configuration files, disk logs, browser localStorage, or crash reports.
- **Per-Session Revocation**: When the companion exits or disconnects, all active sessions and display states are purged.
- **No Hardcoded Tokens**: Default credentials do not exist in the codebase.

### Origin Validation
- **Policy**: In production, the WebSocket handshake verifies the HTTP `Origin` header. Requests from unauthorized domains (e.g. `malicious-site.com`) are immediately rejected with status code `1008 Policy Violation`.
- **Configurable Origins**: Permitted origins (`http://localhost:*`, `http://127.0.0.1:*`, `https://*.isvision.app`) can be restricted via configuration file.

### Content-Safe Logging
- **No Document or Camera Leaks**: Transmitted text blocks, braille dot frames, camera descriptions, and token secrets are excluded from logs.
- **Sanitized Events**: Only lifecycle transitions (`CONNECTED`, `AUTHENTICATED`, `FRAME_ACK`, `CLEARED`) and byte counts are logged.

---

## 2. PWA Browser Client Privacy & Storage Boundaries

- **No Permanent Storage of Vision Frames**: Camera streams and OCR data are processed purely in ephemeral memory and discarded immediately.
- **Cache Segregation**: Service Worker caches exclude all `/api/*` endpoints. Document text and AI responses are never cached on disk.
- **Idempotent Migration Safety**: Zustand store migrations run in isolated memory wrappers. If corrupt data is encountered, only the affected store resets to safe defaults.

---

## 3. Release Artifact Integrity & Signing Status

- **Integrity**: Every official binary artifact is accompanied by a cryptographic SHA-256 hash published in `SHA256SUMS.txt` and `release-manifest.json`.
- **Code Signing**: Current binaries are unsigned community build artifacts (`SigningStatus: Unsigned`). Users are instructed to verify the SHA-256 hash. Windows SmartScreen may present a first-run informational prompt, which is documented honestly without instructing users to bypass security safeguards.
