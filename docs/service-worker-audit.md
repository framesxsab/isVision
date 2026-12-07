# isVision — Service Worker & Cache Partitioning Audit

Document Version: 1.0 (Phase 7 Distribution)
Last Updated: 2026-09-22

---

## 1. Workbox & Service Worker Architecture

isVision uses `@vite-plugin-pwa` with Workbox to configure an offline-resilient Progressive Web App with zero-friction updates.

### Precache Strategy (`app-shell` & `static-assets`)
- **Precached Assets**: Compiled JavaScript chunks, CSS stylesheets, HTML navigation root (`index.html`), SVG icons (`/icons/*.svg`), and audio earcon sound effects (`/sounds/*.mp3`).
- **Precache Size**: ~664 kB total across ~36 files.
- **WASM Exclusion**: The Liblouis WebAssembly binary and Braille tables (~1.6 MB) are explicitly excluded from the install-time precache (`globIgnores: ["**/liblouis/**"]`) to keep initial install footprint small and snappy on mobile/cellular networks.

---

## 2. Intentional Cache Partitioning

Cache partitions are strictly segregated to avoid cross-contamination and unbounded disk growth:

| Cache Name | Strategy | Contents | Max Entries | TTL / Invalidation |
|---|---|---|---|---|---|
| `workbox-precache-v2-{hash}` | CacheFirst (Precache) | HTML, core JS bundles, CSS, UI icons, audio earcons | Exact build manifest | Invalidated automatically on new build hash |
| `liblouis-assets-v1` | CacheFirst | Liblouis WASM module, table files (`/liblouis/*`, `/tables/*`) | 64 entries | 30 days |
| `reader-assets-v1` | StaleWhileRevalidate | Static sample reading materials / templates | 20 entries | 14 days |

---

## 3. Strict Non-Caching of API & Sensitive Data

Under no circumstances are the following cached by the Service Worker or CacheStorage:
1. `/api/vision/triage` and `/api/vision/describe`: Real-time camera frames and cloud AI scene descriptions.
2. `/api/voice/intent`: User speech transcripts and cloud intent resolution.
3. Companion Bridge Traffic (`ws://127.0.0.1:8765`): WebSocket connections bypass HTTP service workers completely.
4. User Document Bodies: In-memory only; no raw text saved to service worker caches.

---

## 4. Service Worker Update Lifecycle & Safe Reload

- **Registration Type**: `registerType: "prompt"` (User-mediated update).
- **Update Notification**: The application detects `onNeedRefresh` and presents an accessible, non-modal status indicator: "An update to isVision is ready. [Reload Now]".
- **Session Preservation**: Updates are never forced silently in the middle of active braille reading or camera inspection, preventing sudden DOM destruction or navigation loss.
- **Cache Invalidation & Cleanup**: Outdated precache buckets are pruned automatically by Workbox during the `activate` event lifecycle.
