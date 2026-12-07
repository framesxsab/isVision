# isVision Local OS Companion Bridge — Threat Model & Security Analysis

> **Specification Version:** 1.0  
> **Status:** Authoritative  
> **Date:** September 21, 2026  
> **Constitutional Reference:** Production Engineering Master Instructions — Phase 6, Section 33  

---

## 1. Executive Security Boundary

The isVision Companion is a privileged local loopback daemon (`127.0.0.1` / `::1`) that relays tactile braille frames and structured technical blocks from the browser PWA directly into assistive hardware or daemon services (such as BRLTTY / BrlAPI).

Because the companion executes outside the browser sandbox with direct hardware access, **it must never treat localhost traffic as inherently trusted.**

---

## 2. Threat Analysis & Risk Mitigations

### 2.1 Malicious Website Controlling Localhost
- **Risk:** An untrusted website visited in the user's browser opens a WebSocket to `ws://127.0.0.1:8765` and attempts to send braille frames, clear the display, or manipulate device states.
- **Impact:** Unauthorized device hijacking, denial of service, harassment via phantom tactile actuation.
- **Mitigation:**
  1. **Strict Origin Validation:** The companion validates the HTTP `Origin` header during the WebSocket handshake against an explicit whitelist (`isvision.app`, `framesxsab.github.io`, and local development origins `127.0.0.1:5173`, `localhost:5173`). Untrusted origins are rejected with WebSocket policy closure (code 1008).
  2. **Pairing Token Requirement:** Control messages are strictly gated by an ephemeral cryptographic session token. Even if an origin bypass occurred, the connection cannot emit tactile output without user approval.
- **Remaining Limitation:** Browsers that permit extensions or non-standard tools modifying HTTP headers could spoof the `Origin` header; pairing token enforcement mitigates this layer.

### 2.2 Cross-Origin WebSocket Hijacking (CSWSH)
- **Risk:** A third-party web page executes JavaScript that establishes a background WebSocket connection to the companion while the user is actively paired.
- **Impact:** Re-use of existing connection or stealing active session state.
- **Mitigation:**
  - WebSocket connections do not use shared cookies or ambient credentials. Every distinct socket connection requires an explicit `hello` handshake and an independent `authenticate` challenge matching the pairing token.
- **Remaining Limitation:** If malware has local user-level execution privilege on the host OS, it can read memory or loopback sockets directly.

### 2.3 Stolen or Replayed Session Token
- **Risk:** An attacker obtains a previously used pairing token from logs, shoulder-surfing, or network inspection.
- **Impact:** Unauthorized authentication to the companion until restart.
- **Mitigation:**
  - Tokens are generated using high-entropy CSPRNG (`secrets.token_urlsafe(24)`).
  - Tokens are ephemeral and never persisted to public disk or telemetry.
  - Timing-safe constant-time comparisons (`hmac.compare_digest`) prevent timing attack extraction.
- **Remaining Limitation:** If a companion is left running indefinitely without restarting, an exposed pairing token remains valid until the companion process terminates.

### 2.4 Oversized Message Payload (DoS / Memory Exhaustion)
- **Risk:** A client sends a 500 MB JSON payload over the loopback socket.
- **Impact:** Python companion process OOM crash, service denial.
- **Mitigation:**
  - Hard transport ceiling: `max_size=65536` (64 KB) enforced at the WebSocket protocol layer. Payloads exceeding 64 KB trigger immediate connection termination.
  - Maximum cell count is strictly capped at 160 cells per frame.
- **Remaining Limitation:** High-frequency small packets can still consume CPU cycles, addressed via backpressure and rate limiting.

### 2.5 Frame Flooding & Device Backpressure
- **Risk:** A script spams 10,000 tactile frames per second, overwhelming physical pins or microcontroller serial buffers.
- **Impact:** Mechanical pin damage, solenoid overheating, buffer overflow in firmware.
- **Mitigation:**
  - Bounded queue / latest-frame-wins strategy: tactile displays have physical actuation lag (typically 20ms–100ms per cell). Older frames in the buffer are superseded by the newest sequence number.
  - Monotonic sequence tracking drops stale frames.
- **Remaining Limitation:** Physical actuators must still implement hardware thermal cutoff fuses.

### 2.6 Malformed Dot Frames & Buffer Overflows
- **Risk:** Out-of-bounds cell indices (`cellStart = -1` or `cellStart = 10000`) or non-byte dot masks (`masks = [999999]`).
- **Impact:** Array indexing crash in Python or buffer overrun in native C libraries (BrlAPI / serial).
- **Mitigation:**
  - `validate_frame` strictly checks `0 <= cellStart <= 160` and forces each mask to `0 <= mask <= 255`.
- **Remaining Limitation:** None; malformed frames are rejected with `INVALID_FRAME` errors before reaching the adapter.

### 2.7 Exposure to Local Area Network (LAN / WAN)
- **Risk:** Companion accidentally binds to `0.0.0.0`, exposing physical braille hardware to other devices on the same Wi-Fi network.
- **Impact:** Remote attackers on the local network can observe and control the braille display.
- **Mitigation:**
  - The companion strictly binds to `127.0.0.1` by default. Binding to non-loopback interfaces requires explicit command-line override and triggers a prominent warning.
- **Remaining Limitation:** Host OS routing misconfigurations that route external packets to `127.0.0.1`.

### 2.8 Sensitive Braille Content Leakage in Logs / Telemetry
- **Risk:** User reads confidential code, medical documents, or passwords; companion logs print full text or dot patterns to stdout/files.
- **Impact:** Confidential data disclosure to system logs or analytics.
- **Mitigation:**
  - Companion logging is strictly content-safe: logs only report event types, block IDs, and cell counts (`"Wrote frame 0 (40 masks)"`), never printing decoded braille text or raw text payloads in standard production mode.
  - Telemetry never records document strings, tokens, or device serials.
- **Remaining Limitation:** Enabling debug log verbosity manually in development will output detailed trace information.

### 2.9 Zombie Sessions & Stale Display Retention
- **Risk:** User closes browser tab; sensitive personal information remains raised on the physical braille pins indefinitely.
- **Impact:** Visual or tactile eavesdropping by bystanders.
- **Mitigation:**
  - Disconnect cleanup hook: when the WebSocket connection terminates, the companion immediately invokes `adapter.clear()`, resetting all dots to neutral.
- **Remaining Limitation:** Sudden companion process crash (e.g. `kill -9`) cannot execute cleanup handlers.

---

## 3. Security Conclusion

The isVision companion establishes a defense-in-depth security perimeter:
1. Loopback-only binding
2. Origin whitelist enforcement
3. Cryptographic token gating
4. Frame and message size validation
5. Bounded backpressure queue
6. Zero-content logging
7. Automatic disconnect clearing
