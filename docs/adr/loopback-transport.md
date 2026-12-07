# Architecture Decision Record (ADR): Browser ↔ Companion Loopback Transport

- **Status**: Accepted
- **Date**: 2026-09-22
- **Author**: isVision Architecture Team
- **Phase**: Phase 7 Distribution & Offline Resilience

---

## 1. Context

isVision is an accessible web application / PWA designed for blind and visually impaired users. To connect the web reader and tactile lab with local OS screen readers and refreshable braille displays via BRLTTY, it requires a communication channel to a native local process (`isvision-companion`).

Modern web browsers enforce strict security boundaries (Mixed Content restrictions and W3C Private Network Access / PNA) that prevent public HTTPS origins (e.g. `https://isvision.app`) from opening unencrypted WebSocket (`ws://`) connections to private loopback addresses (`127.0.0.1`).

Instructing users to bypass this via insecure browser flags (`chrome://flags/#unsafely-treat-insecure-origin-as-secure`) is unacceptable for a production product and violates Section 13 of the Master Instructions.

---

## 2. Options Considered

### Option 1: Direct Loopback WebSocket (`ws://127.0.0.1:8765`)
- **Pros**: Zero-configuration, standard RFC 6455 transport, no certificate management overhead.
- **Cons**: Blocked when loaded from public HTTPS origins in Chrome, Edge, Firefox, and Safari due to Mixed Content policies.
- **Compatibility**: Works reliably on `localhost` origins, local development, and when served from local HTTP servers.

### Option 2: Self-Signed Loopback TLS (`wss://127.0.0.1:8765` or `wss://localhost:8765`)
- **Pros**: Upgrades transport to secure WebSocket, satisfying Mixed Content checkers.
- **Cons**: Modern browsers reject self-signed certificates for WebSockets without interactive prompt. Asking blind users to navigate certificate warning pages or manually install Root Certificate Authorities into the Windows Trust Store is high-friction, error-prone, and a severe security risk.
- **Verdict**: In accordance with Section 15 ("Do not invent certificate UX"), rejected.

### Option 3: Loopback Transport Strategy with Two-Tier Deployment (Chosen)
- **Primary Web Mode (Mode A)**: Public HTTPS PWA provides standalone accessible reading, audio earcons, and on-screen braille drill without requiring any companion or native software.
- **Native OS Bridge Mode (Mode B & C)**: When assistive hardware relay (BRLTTY) is required, the user launches `isvision-companion.exe`.
  - For local desktop use, isVision serves the client locally or pairs via local loopback.
  - The client UI implements explicit transport detection: when blocked by browser security policies, it displays factual diagnostics instead of endless retries or unsafe flag instructions.
  - Future roadmap path: Native messaging host or packaged lightweight desktop shell (Tauri/Electron) if web-to-loopback restrictions become universally non-traversable.

---

## 3. Decision

We adopt **Option 3**:
1. Keep the companion protocol strictly on loopback (`127.0.0.1:8765`), authenticated by a session pairing token and origin check.
2. In the web client, detect browser security blocks immediately and announce clear, non-retrying status ("Browser security blocked connection to local companion").
3. Strictly prohibit instructions to toggle insecure browser flags in production documentation.
4. Keep physical display claims honest: BRLTTY relay is an optional capability in Mode C.

---

## 4. Security & Compatibility Impact

- **Security**: No insecure flags. No untrusted root certificates injected into the OS store. Loopback address is strictly bounded to `127.0.0.1`.
- **Compatibility**: Evergreen Chromium, Firefox, Edge, Safari operate safely. Mode A works 100% across all browsers. Mode B & C operate in local environments.

---

## 5. Rejected Alternatives

1. **Self-signed TLS Certificate Injection**: Rejected because managing local PKI lifecycle and certificate revocation is beyond the scope of a software bridge and introduces OS-wide vulnerability.
2. **Dynamic Port Discovery / mDNS**: Rejected as unnecessary complexity for a single-seat local assistive companion.

---

## 6. Remaining Risks

Browser vendors continue tightening Private Network Access policies. Should local-to-loopback connections from localhost be restricted in future browser versions, a packaged desktop shell (Tauri/Electron wrapper) or WebHID direct driver will serve as the dedicated transport.
