# isVision — Client State Schema & Persistence Inventory

Document Version: 1.0 (Phase 7 Distribution)
Last Updated: 2026-09-22

---

## 1. Storage Inventory & Schema Specifications

isVision maintains a strict boundary between permanent user preferences, ephemeral session state, and strictly non-persisted content.

### Permanent Storage (`localStorage`)

| Key | Storage Engine | Owner | Current Version | Sensitivity | Retention | Migration Policy |
|---|---|---|---|---|---|---|
| `isvisible-settings` | Zustand `persist` | `src/core/store/settingsStore.ts` | `7` | Low | Permanent | Managed via `stateMigration.ts` (v1–v7) |
| `isvisible-tactile` | Zustand `persist` | `src/modules/tactile-output/tactileStore.ts` | `1` | Low | Permanent | Schema validated on load; corrupt fallback to defaults |
| `isvisible-touch-explorer-tutorial` | Raw `localStorage` | `src/modules/touch-explorer/TutorialPanel.tsx` | N/A (boolean) | Low | Permanent | Unset on site data clear |
| `isvisible-repro-*` | Raw `localStorage` | `src/pages/ResearchPlaygroundPage.tsx` | N/A (JSON) | Low | Ephemeral/Dev | Manual cleanup; playground diagnostics |

### Ephemeral Storage (`sessionStorage`)

| Key | Owner | Sensitivity | Purpose & Retention Lifecycle |
|---|---|---|---|
| `isvisible-tactile-handoff` | `inputAdapters.ts` | Medium | Carries text snippet from Reader/Vision to Tactile Lab. Destroyed immediately after consumption or tab close. |
| `isvisible-voice-pending-action` | `voiceActions.ts` | Low | Queues voice command across internal client navigation. Cleared immediately upon execution. |
| `isvisible-reader-pos:{url}` | `useReader.ts` | Low | Reading progression & scroll offset for active document. Cleared when session ends. |
| `isvisible.lastOnlineAt` | `useConnectivityMonitor.ts` | Low | Millisecond timestamp of last network activity. Used for offline diagnostics. |
| `isvisible_install_prompt_dismissed` | `useInstallPrompt.ts` | Low | Session suppression flag for PWA install banner. Reset on new browser session. |

---

## 2. Strict Non-Persistence Guarantees

In accordance with Section 31 of the Master Instructions, the following data items are **NEVER** persisted to `localStorage`, `IndexedDB`, `CacheStorage`, or filesystem:

1. **AI Vision Captures & Camera Frames**: Raw images, video buffers, and intermediate canvas blobs remain strictly in memory and are discarded when navigating away or unmounting the camera component.
2. **Raw OCR & Remote Document Bodies**: Fetched web documents and OCR text are held in the React component tree and garbage collected on navigation.
3. **Local Companion Pairing Tokens**: Pairing tokens provided by `isvision-companion` are kept strictly in transient memory (`BridgeClient.ts`) during the active WebSocket session and are never written to permanent storage.
4. **Active Braille Pin & Cell State**: Hardware actuation frames are streamed dynamically and discarded after transmission.

---

## 3. Migration & Safe Failure Policy

1. **Idempotence**: Every migration function in `stateMigration.ts` is pure and idempotent. Executing migration $N \to N+1$ multiple times produces identical state without field duplication or corruption.
2. **Pre-Migration Snapshot**: Before applying migrations, the existing state payload is backed up to an in-memory snapshot.
3. **Safe Failure & Isolation**: If state parsing or validation fails, only the affected store is reset to safe defaults. Unrelated stores are untouched.
4. **No Stack Traces**: Migration errors are categorized cleanly via `MigrationResult` without dumping internal error stacks to UI screens.
