# isVision Local OS Companion Bridge — Protocol Specification v1.0

> **Protocol Name:** `isvision-bridge`  
> **Protocol Version:** `1.0`  
> **Status:** Authoritative  
> **Constitutional Reference:** Phase 6, Section 32  

---

## 1. Architectural Overview

The isVision Local OS Companion Bridge allows the browser-based PWA to stream tactile frames and structured technical blocks to native assistive technologies (such as BRLTTY or serial tactile strips) without pretending the web app itself is a kernel driver.

```text
Browser / PWA
      ↓
AccessibleDocument (Canonical Model)
      ↓
BridgeClient (Browser)
      ↓ WebSocket (Loopback ws://127.0.0.1:8765)
isVision Companion (Local Python Service)
      ↓
Output Adapter
      ├── Mock Adapter (Unit tests & CI)
      └── BRLTTY / BrlAPI (Real displays)
             ↓
Refreshable Braille Display / Tactile Device
```

---

## 2. Transport & Security Assumptions

- **Interface:** Binds exclusively to `127.0.0.1` (IPv4) or `::1` (IPv6). Never binds to `0.0.0.0`.
- **Default Port:** `8765` (configurable via `--port`).
- **Transport:** WebSocket text frames carrying JSON payloads.
- **Max Message Size:** `65536` bytes (64 KB).
- **HTTPS PWA Deployment Model & Mixed Content:**
  - Modern browsers treat `http://127.0.0.1` and `ws://127.0.0.1` as loopback / potentially trustworthy origins under W3C Secure Context specifications.
  - When accessing the production PWA over `https://isvision.app`, browsers connect to `ws://127.0.0.1:8765`. For browsers enforcing Private Network Access (PNA) checks, the companion responds with standard PNA headers where applicable.
  - If a production environment blocks plain `ws://`, the companion can be launched with local TLS certificates or via an explicit localhost forwarder.

---

## 3. Lifecycle & Connection State Machine

A client session progresses through explicit deterministic states:

```text
               [disabled]
                   ↓
              [connecting]
                   ↓
       (hello → hello_ack)
                   ↓
               [pairing]
                   ↓
   (authenticate → auth_ack)
                   ↓
                [ready]
           ↙             ↘
   (frame/block streams)  (network drop)
         ↓                     ↓
     [ready]             [reconnecting]
                               ↓
                         [disconnected]
```

---

## 4. Message Schema & Types

Every message adheres to the base envelope:

```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "<message_type>",
  "id": "optional-request-id"
}
```

### 4.1 Handshake (`hello` / `hello_ack`)
**Client -> Companion:**
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "hello",
  "client": "isvision-pwa",
  "id": "req-1"
}
```
**Companion -> Client:**
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "hello_ack",
  "sessionId": "sess_89f1a23b",
  "authRequired": true,
  "capabilities": {
    "braille": true,
    "tactileFrames": true,
    "brltty": false,
    "serial": false,
    "mock": true,
    "cellCount": 40,
    "dotCount": 8,
    "deviceName": "Mock Braille Display (40 cells)",
    "supportsText": true,
    "supportsFrames": true
  },
  "id": "req-1"
}
```

### 4.2 Authentication (`authenticate` / `auth_ack`)
**Client -> Companion:**
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "authenticate",
  "sessionId": "sess_89f1a23b",
  "token": "j9F7d_kL2x0-9sZ...",
  "id": "req-2"
}
```
**Companion -> Client:**
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "auth_ack",
  "status": "authenticated",
  "capabilities": { ... },
  "id": "req-2"
}
```

### 4.3 Tactile Braille Frame (`send_braille_frame`)
**Client -> Companion:**
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "send_braille_frame",
  "sequence": 42,
  "frame": {
    "index": 0,
    "cellStart": 0,
    "masks": [1, 3, 9, 27, 37]
  },
  "id": "req-3"
}
```
**Companion -> Client:**
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "frame_ack",
  "index": 0,
  "sequence": 42,
  "id": "req-3"
}
```

### 4.4 Structured Document Block (`send_document_block`)
Transfers an individual `AccessibleDocument` block (e.g. from Reader or AI Vision):
**Client -> Companion:**
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "send_document_block",
  "block": {
    "id": "block-code-1",
    "type": "code",
    "text": "def calculate_score(n):\n    return n * 2",
    "sourceType": "reader",
    "recommendedBrailleMode": "g1",
    "tactileText": "def calculate_score(n):\n    return n * 2"
  },
  "id": "req-4"
}
```
**Companion -> Client:**
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "block_ack",
  "blockId": "block-code-1",
  "id": "req-4"
}
```

### 4.5 Clear Display (`clear_display`)
Forces all physical pins or cells to neutral (blank):
```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "clear_display",
  "id": "req-5"
}
```

---

## 5. Normalized Error Codes

When an operation fails, the companion returns an `error` message:

```json
{
  "protocol": "isvision-bridge",
  "version": "1.0",
  "type": "error",
  "code": "AUTH_FAILED",
  "message": "Invalid pairing token.",
  "id": "req-2"
}
```

| Error Code | Meaning | User Recovery Action |
|---|---|---|
| `COMPANION_NOT_FOUND` | WebSocket connection failed to connect to localhost | Start companion via `python tools/bridge/server.py` |
| `PAIRING_REQUIRED` | Attempted control message before authentication | Enter pairing token displayed in companion console |
| `AUTH_FAILED` | Token verification failed | Re-enter pairing token carefully |
| `PROTOCOL_MISMATCH` | Incompatible protocol name or version | Update isVision PWA or companion |
| `BRLTTY_UNAVAILABLE` | BrlAPI daemon not running or bindings missing | Verify BRLTTY daemon status |
| `DEVICE_DISCONNECTED` | Physical display unplugged | Reconnect hardware |
| `INVALID_FRAME` | Frame masks or cell count out of range | PWA bug: check frame generator |
| `PAYLOAD_TOO_LARGE` | Message exceeds 64 KB limit | Break document into smaller blocks |
| `TIMEOUT` | Request failed to receive ack in time | Check companion responsiveness |
| `INTERNAL_ERROR` | Companion internal exception | Inspect companion logs |
