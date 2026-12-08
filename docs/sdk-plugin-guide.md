# isVision Open-Source Plugin SDK Guide (`sdkVersion: "1.0.0"`)

The **isVision Plugin SDK** provides stable, versioned (`1.0.0`), fault-isolated extension seams so hospitals, universities, NGOs, and assistive technology developers can extend document parsing, on-device/loopback vision models, sensory cue profiles, and braille/tactile hardware transports without forking core UI modules or widening Tauri IPC permissions (`["core:default"]`).

---

## 1. The Four Extension Contracts (`pwa/src/sdk/types.ts`)

| Interface | `kind` | Purpose |
|---|---|---|
| `DocumentParserPlugin` | `"document_parser"` | Transforms custom plain-text, Markdown, clinical, or domain formats into canonical `AccessibleDocument` blocks with headings, lists, warnings, tables, or math. |
| `VisionRecognitionPlugin` | `"vision_recognition"` | Runs local/on-device or loopback image recognition or OCR and returns `text`, `confidence`, optional normalized `[0..1]` `boxes`, and an explicit `safetyDisclaimer`. |
| `SpatialCueProfile` | `"spatial_cue"` | Configures frequency pitch range, stereo spread, boundary earcons, haptic pulse patterns, announcement pacing, and optional gain/pitch/duration scales (`earconGainScale`, `earconPitchScale`, `hapticDurationScale`). |
| `AssistiveTransportPlugin` | `"assistive_transport"` | Wraps custom braille displays, haptic arrays, or tactile relays with explicit `validationTier` honesty metadata (`MOCK_ONLY` vs `HARDWARE_VERIFIED`). |

---

## 2. Fault Isolation & Dogfooded Registry (`pwa/src/sdk/pluginRegistry.ts`)

All plugins are registered in `pluginRegistry` (or an isolated `createPluginRegistry()` instance):

- **Semver Gate**: Plugins must declare `sdkVersion: "1.0.0"`; incompatible plugins are rejected cleanly during registration.
- **Fault Isolation**: Executing a parser, vision recognizer, or transport send via `runDocumentParser()`, `runVisionRecognition()`, or `runAssistiveTransportSend()` returns a typed `PluginExecutionResult<T>` (`{ ok, pluginId, data, error, durationMs }`). A failing third-party plugin never crashes React error boundaries or blocks core workflows.
- **Built-In Adapters**: isVision dogfoods its own contracts by wrapping:
  - `builtin.offline-ocr` (`VisionRecognitionPlugin`, lazy-importing `offlineOcrProvider.ts`)
  - `builtin.local-vlm-bridge` (`VisionRecognitionPlugin`, lazy-importing `localVlmPlugin.ts`)
  - `builtin.high-stakes-clinical-parser` (`DocumentParserPlugin`, lazy-importing `structuredExtractors.ts`)
  - `example.clinic-discharge-summary` (`DocumentParserPlugin`)
  - `builtin.spatial-default`, `builtin.spatial-clinical-calm`, `builtin.spatial-quiet-haptic`, and `builtin.spatial-high-definition` (`SpatialCueProfile`)

---

## 3. Live `DocumentParserPlugin` Wiring in Structured Reader

In Phase D.4b, [`pwa/src/core/document/fileImporter.ts`](../pwa/src/core/document/fileImporter.ts) and [`pwa/src/modules/reader/ReaderPage.tsx`](../pwa/src/modules/reader/ReaderPage.tsx) wire registered `DocumentParserPlugin`s directly into local file import:

1. **Lazy Registry Lookup**: When importing `.txt`, `.md`, or `.markdown` files, `parseFileBuffer()` dynamically `import()`s `pluginRegistry` before falling back to built-in Markdown or plain-text parsers (keeping the main PWA entry bundle lean).
2. **Deterministic Priority Order**:
   - Third-party/custom `DocumentParserPlugin`s whose `supportedExtensions` match run first.
   - Specialized built-ins (such as `example.clinic-discharge-summary`) run next.
   - `builtin.high-stakes-clinical-parser` runs last on `.txt` files only when it produces high-stakes highlights, so ordinary `.md` and `.txt` files retain native parsing.
3. **Fault-Isolated Fallback & Provenance**: Both `canParse()` and `runDocumentParser()` are error-isolated. If a plugin throws or returns empty blocks, `fileImporter` falls back cleanly to the built-in parser with zero crash. Successful plugin parses attach `metadata.parserPluginId` and `metadata.parserPluginName` (`AccessibleDocumentMetadata`), which `ReaderPage` announces via `aria-live="polite"` (*"Structured with Clinic Discharge Summary Parser"*) and displays as a badge.

```ts
import {
  ISVISION_SDK_VERSION,
  pluginRegistry,
  type DocumentParserPlugin,
} from "@/sdk";
import { createAccessibleDocument, generateBlockId } from "@/core/document/AccessibleDocument";

const customLabPlugin: DocumentParserPlugin = {
  id: "org.example.custom-lab-parser",
  name: "Custom Clinic Lab Report Parser",
  version: "1.0.0",
  sdkVersion: ISVISION_SDK_VERSION,
  kind: "document_parser",
  description: "Structures clinic lab exports into AccessibleDocument blocks.",
  supportedExtensions: [".txt"],
  canParse: (input) => input.text.includes("CUSTOM LAB REPORT"),
  parse: (input) =>
    createAccessibleDocument(
      { title: input.title ?? "Lab Report", sourceType: "manual" },
      [
        {
          id: generateBlockId("heading"),
          type: "heading",
          text: input.title ?? "Lab Report",
          structure: { level: 1 },
        },
        {
          id: generateBlockId("paragraph"),
          type: "paragraph",
          text: input.text,
        },
      ]
    ),
};

pluginRegistry.registerDocumentParser(customLabPlugin);
```

---

## 4. Persistent & Live `SpatialCueProfile` Execution

`SpatialCueProfile` selections are persisted in `settingsStore.ts` (`spatialCueProfileId`, schema `v11`) and applied live at runtime through a zero-dependency pub/sub bridge (`pwa/src/core/audio/spatialCueRuntime.ts`) into `Earcons.ts`, `HapticEngine.ts`, and `SpatialAudio.ts` without pulling audio/haptic modules into the main entry chunk:

| Profile ID | Name | Pitch Band | Stereo Spread | Boundary Earcons | Earcon Gain / Haptic Scale |
|---|---|---|---|---|---|
| `builtin.spatial-default` | Balanced Standard | `200–800 Hz` | `1.0` | On (`[12, 18, 12]` ms) | `1.0x` / `1.0x` |
| `builtin.spatial-clinical-calm` | Clinical Calm (Low-Sensory) | `220–520 Hz` | `0.65` | On (`[8]` ms) | `0.55x` / `0.75x` |
| `builtin.spatial-quiet-haptic` | Quiet Clinic (Haptic-First) | `220–480 Hz` | `0.50` | Off (`[24, 30, 24]` ms) | `0.35x` / `1.35x` |
| `builtin.spatial-high-definition` | High-Definition Dense Layout | `180–960 Hz` | `1.0` | On (`[15, 20, 15]` ms) | `1.25x` / `1.15x` |

All runtime cues continue to honor `hapticEnabled`, `hapticIntensity`, `spatialAudioEnabled`, `speechVolume === 0` muting, and `kioskMode` / `screenReaderMode`.

---

## 5. Loopback-Only Local VLM Bridge & Follow-Up Visual Q&A

### Loopback-Only Local VLM (`builtin.local-vlm-bridge`)

[`pwa/src/core/ai/localVlmPlugin.ts`](../pwa/src/core/ai/localVlmPlugin.ts) implements `VisionRecognitionPlugin` for user-hosted local vision-language servers (Ollama `/api/generate` or `/api/chat`, or OpenAI-compatible `/v1/chat/completions` serving SmolVLM, Florence-2, Qwen2.5-VL, or LLaVA):

- **Strict SSRF & Privacy Guard**: `validateLoopbackEndpoint()` / `assertLoopbackEndpoint()` strictly permits **only** `http://127.0.0.1:*` or `http://localhost:*` without embedded URL credentials, rejecting HTTPS/remote hosts, LAN/cloud-metadata IPs, and spoofed hostnames (`LocalVlmSecurityError`) before `fetch()` is ever called. `pwa/index.html` limits CSP `connect-src` to `'self' http://127.0.0.1:* http://localhost:*`.
- **Timeout & Fault-Isolated Fallback**: Requests use an `AbortController` timeout (`15,000 ms` default). In `useVisionAssistant.ts`, if `localVlmEnabled` is active (always disabled in `kioskMode`) and the local server is unreachable or times out, isVision automatically falls back to `builtin.offline-ocr` and announces `"Local VLM unavailable. Switched automatically to Offline OCR."` via `aria-live="polite"`.

### Follow-Up Visual Q&A (`pwa/src/core/ai/visionFollowUpQa.ts`)

Once an image or document is captured on `VisionAssistantPage`, users can ask custom follow-up questions or tap quick-question chips (*"What is the expiry date?"*, *"What is the dosage?"*, *"What is the total amount?"*, *"Any warnings?"*):

- Routes to `askLocalVlmFollowUp()` when Local VLM is enabled and reachable, or falls back deterministically (`answerQuestionOfflineFromText()`) using captured OCR text and `structuredExtractors`.
- **Zero-Fabrication Guarantee**: When requested fields are absent from the captured text, answers explicitly return `"Not found in the captured text; verify with a caregiver or pharmacist."`
- **Kiosk Zero-Persistence**: Q&A turns live strictly in volatile memory and are wiped by `clearVisionQaHistory()` inside `endKioskSessionAndWipe()` (`Alt+Shift+W`).

---

## 6. Opt-In Local Vision Model Probe & `AssistiveTransportPlugin`

Local model integrators should first probe `probeLocalVisionCapabilities()` and check `canCacheLocalModel()` in `pwa/src/core/ai/localModelManager.ts`:

- Never auto-download weights on startup, and block persistent model caching when `kioskMode` is enabled.
- Verify fetched artifacts with `verifyModelBlobSha256(bytes, expectedSha256)` via Web Crypto `crypto.subtle.digest("SHA-256", ...)`.
- Future braille or haptic hardware adapters implementing `AssistiveTransportPlugin` must report accurate `validationTier` honesty metadata (`"MOCK_ONLY"` vs `"HARDWARE_VERIFIED"`).

---

## 7. Running the Synthetic Clinical Benchmark Suite

Zero-PHI synthetic fixtures live in [`pwa/src/sdk/benchmarks/clinicalFixtures.ts`](../pwa/src/sdk/benchmarks/clinicalFixtures.ts), evaluating prescription labels, low-confidence safety triggers, clinical lab tables, receipts, malformed OCR noise, and `clinicDischargeSummaryPlugin`:

```powershell
cd pwa
node node_modules\vitest\vitest.mjs run src/sdk/benchmarks/clinicalEvaluation.test.ts --pool=forks --poolOptions.forks.maxForks=2
```
