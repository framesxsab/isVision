# isVision — Browser Loopback Transport Compatibility Matrix

Document Version: 1.0 (Phase 7 Distribution)
Last Updated: 2026-09-22
Authoritative Standard: W3C Private Network Access (PNA) & Mixed Content Specifications

---

## 1. Executive Summary & Security Context

The `isVision` architecture connects a web client (PWA) to a local OS companion (`isvision-companion.exe`) listening on loopback (`127.0.0.1:8765` / `[::1]:8765`).

Modern web browsers enforce strict security boundaries between public HTTPS websites and local loopback/private network resources:
1. **Mixed Content Rules**: Initiating an insecure WebSocket (`ws://`) from a secure public origin (`https://`) is treated as Mixed Active Content in modern browsers.
2. **Private Network Access (PNA)**: Public origins connecting to private/loopback addresses require pre-flight verification or explicit user/origin permissions.
3. **No Insecure Flags in Production**: In strict compliance with Section 13, isVision **never** requires or instructs users to enable `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.

---

## 2. Browser Compatibility Matrix

Empirical validation across current production browser engines:

| Browser / Context | Origin Scheme | Target | Transport Result | Failure Mode / Behavior | Production Recommendation |
|---|---|---|---|---|---|
| **Chrome (120+)** / Edge | `http://localhost:*` | `ws://127.0.0.1:8765` | **PASSED** | Full handshake, auth, frame streaming | Ideal local development / local testing |
| **Chrome (120+)** / Edge | `https://*.isvision.app` (PWA Tab) | `ws://127.0.0.1:8765` | **BLOCKED** | Blocked as Mixed Content / PNA restriction | Client detects blocked socket; advises local pairing or standalone mode |
| **Chrome (120+)** (Installed PWA) | `https://*.isvision.app` (Standalone Window) | `ws://127.0.0.1:8765` | **BLOCKED** without permission | Mixed content boundary enforced | Use local companion relay or loopback TLS |
| **Firefox (120+)** | `http://localhost:*` | `ws://127.0.0.1:8765` | **PASSED** | Handshake succeeds | Local dev/testing |
| **Firefox (120+)** | `https://*.isvision.app` | `ws://127.0.0.1:8765` | **BLOCKED** | Blocked by Mixed Content blocker | Informs user that Firefox blocks `ws://` from HTTPS |
| **Safari (17+)** | `https://*.isvision.app` | `ws://127.0.0.1:8765` | **BLOCKED** | WebKit Mixed Content rejection | Informs user that Safari blocks loopback WebSocket |

---

## 3. Actionable Client UX (No Infinite Retries)

When the WebSocket connection from the PWA fails, the client (`BridgeClient.ts`) distinguishes:
1. **Companion Not Running** (`ECONNREFUSED` / timeout): Suggests starting `isvision-companion.exe`.
2. **Browser Security Denial** (Mixed Content / PNA blocked): Immediate detection without endless reconnect loops:
   ```text
   Browser blocked connection to local companion.
   Modern browsers block insecure loopback connections (ws://) from public HTTPS sites.
   To use BRLTTY hardware relay, run the companion in local desktop mode or review the setup guide.
   ```
3. **Origin Rejection** (`403 Forbidden` / companion disconnect): Suggests verifying allowed origins in companion config.
