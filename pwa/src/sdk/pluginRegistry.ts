/**
 * Fault-Isolated isVision Plugin Registry (`sdkVersion: "1.0.0"`).
 *
 * Dogfoods the SDK by pre-registering built-in adapters wrapping:
 * - Built-in Offline OCR (`offlineOcrProvider.ts`)
 * - Built-in High-Stakes Clinical / Prescription / Receipt Parser (`structuredExtractors.ts`)
 * - Built-in Spatial Cue Profiles (`Default`, `Clinical Calm`, `High-Definition Stereo`)
 * - Example Clinic Discharge Summary Parser (`clinicDischargeSummaryPlugin.ts`)
 */

import type { AccessibleDocument } from "../core/document/AccessibleDocument";
import { applySpatialCueRuntimeProfile } from "../core/audio/spatialCueRuntime";
import { clinicDischargeSummaryPlugin } from "./examples/clinicDischargeSummaryPlugin";
import {
  ISVISION_SDK_VERSION,
  type AnySdkPlugin,
  type AssistiveTransportPlugin,
  type DocumentParserInput,
  type DocumentParserPlugin,
  type PluginExecutionResult,
  type PluginKind,
  type SpatialCueProfile,
  type VisionRecognitionInput,
  type VisionRecognitionOutput,
  type VisionRecognitionPlugin,
} from "./types";

export const BUILTIN_SPATIAL_PROFILES: SpatialCueProfile[] = [
  {
    id: "builtin.spatial-default",
    name: "Balanced Standard",
    version: "1.0.0",
    sdkVersion: ISVISION_SDK_VERSION,
    kind: "spatial_cue",
    description: "Default stereo spatial pitch range (200–800 Hz) with boundary earcons and light haptics.",
    author: "isVision Core",
    builtin: true,
    pitchRangeHz: [200, 800],
    stereoSpread: 1.0,
    boundaryEarconEnabled: true,
    hapticBoundaryPattern: [12, 18, 12],
    hapticMovePattern: [8],
    maxAnnouncementRateMs: 180,
    earconGainScale: 1.0,
    earconPitchScale: 1.0,
    hapticDurationScale: 1.0,
  },
  {
    id: "builtin.spatial-clinical-calm",
    name: "Clinical Calm (Low-Sensory)",
    version: "1.0.0",
    sdkVersion: ISVISION_SDK_VERSION,
    kind: "spatial_cue",
    description: "Softer pitch band (220–520 Hz), reduced stereo spread, and gentle single-pulse haptics for fatigue sensitivity.",
    author: "isVision Core",
    builtin: true,
    pitchRangeHz: [220, 520],
    stereoSpread: 0.65,
    boundaryEarconEnabled: true,
    hapticBoundaryPattern: [8],
    hapticMovePattern: [],
    maxAnnouncementRateMs: 320,
    earconGainScale: 0.55,
    earconPitchScale: 0.85,
    hapticDurationScale: 0.75,
  },
  {
    id: "builtin.spatial-quiet-haptic",
    name: "Quiet Clinic (Haptic-First)",
    version: "1.0.0",
    sdkVersion: ISVISION_SDK_VERSION,
    kind: "spatial_cue",
    description: "Disables boundary earcons and lowers audio gain while boosting tactile vibration pulses for quiet clinical waiting rooms.",
    author: "isVision Core",
    builtin: true,
    pitchRangeHz: [220, 480],
    stereoSpread: 0.5,
    boundaryEarconEnabled: false,
    hapticBoundaryPattern: [24, 30, 24],
    hapticMovePattern: [16],
    maxAnnouncementRateMs: 260,
    earconGainScale: 0.35,
    earconPitchScale: 0.85,
    hapticDurationScale: 1.35,
  },
  {
    id: "builtin.spatial-high-definition",
    name: "High-Definition Dense Layout",
    version: "1.0.0",
    sdkVersion: ISVISION_SDK_VERSION,
    kind: "spatial_cue",
    description: "Wide pitch contrast (180–960 Hz) and rapid cue pacing for dense receipts, lab tables, and OS control trees.",
    author: "isVision Core",
    builtin: true,
    pitchRangeHz: [180, 960],
    stereoSpread: 1.0,
    boundaryEarconEnabled: true,
    hapticBoundaryPattern: [15, 20, 15],
    hapticMovePattern: [10],
    maxAnnouncementRateMs: 120,
    earconGainScale: 1.25,
    earconPitchScale: 1.15,
    hapticDurationScale: 1.15,
  },
];

export function createBuiltinOfflineOcrPlugin(): VisionRecognitionPlugin {
  return {
    id: "builtin.offline-ocr",
    name: "Built-in Offline OCR (Tesseract.js WASM)",
    version: "1.0.0",
    sdkVersion: ISVISION_SDK_VERSION,
    kind: "vision_recognition",
    description:
      "100% on-device text & bounding-box extraction using local /ocr/ WASM assets (zero network calls).",
    author: "isVision Core",
    builtin: true,
    isOfflineCapable: true,
    requiresWebGpu: false,
    isAvailable: () => true,
    async recognize(input: VisionRecognitionInput): Promise<VisionRecognitionOutput> {
      const { recognizeTextOffline } = await import("../core/ai/offlineOcrProvider");
      const ocr = await recognizeTextOffline(input.image, {
        signal: input.signal,
        imageDimensions: input.imageDimensions,
      });
      return {
        text: ocr.text,
        confidence: ocr.confidence,
        boxes: ocr.lines.map((line) => ({
          x0: line.x0,
          y0: line.y0,
          x1: line.x1,
          y1: line.y1,
          text: line.text,
          confidence: line.confidence,
        })),
        imageDimensions: ocr.imageDimensions,
        providerLabel: "Private Offline OCR (Tesseract WASM)",
      };
    },
  };
}

export function createBuiltinLocalVlmBridgePlugin(): VisionRecognitionPlugin {
  return {
    id: "builtin.local-vlm-bridge",
    name: "Local VLM Bridge (Loopback Only)",
    version: "1.0.0",
    sdkVersion: ISVISION_SDK_VERSION,
    kind: "vision_recognition",
    description:
      "Connects strictly to a user-hosted loopback server (http://127.0.0.1:* or http://localhost:*) serving SmolVLM, Florence-2, Qwen2.5-VL, or LLaVA.",
    author: "isVision Core",
    builtin: true,
    isOfflineCapable: true,
    requiresWebGpu: false,
    async isAvailable(): Promise<boolean> {
      const { createLocalVlmVisionPlugin } = await import("../core/ai/localVlmPlugin");
      const plugin = createLocalVlmVisionPlugin();
      return Boolean(await plugin.isAvailable?.());
    },
    async recognize(input: VisionRecognitionInput): Promise<VisionRecognitionOutput> {
      const { createLocalVlmVisionPlugin } = await import("../core/ai/localVlmPlugin");
      const plugin = createLocalVlmVisionPlugin();
      return plugin.recognize(input);
    },
  };
}

export function createBuiltinClinicalLabelParserPlugin(): DocumentParserPlugin {
  return {
    id: "builtin.high-stakes-clinical-parser",
    name: "Built-in High-Stakes Medication / Lab / Receipt Parser",
    version: "1.0.0",
    sdkVersion: ISVISION_SDK_VERSION,
    kind: "document_parser",
    description:
      "Detects prescriptions, clinical lab tables, and receipts cleanly into Key Highlights + safety verification banners.",
    author: "isVision Core",
    builtin: true,
    supportedExtensions: [".txt", ".md"],
    canParse(input: DocumentParserInput): boolean {
      return Boolean(input.text && input.text.trim().length > 0);
    },
    async parse(input: DocumentParserInput): Promise<AccessibleDocument> {
      const [{ createDocumentFromText }, { extractHighStakesSummary, prependKeyHighlightsToDocument }] =
        await Promise.all([
          import("../core/document/AccessibleDocument"),
          import("../core/document/structuredExtractors"),
        ]);

      const base = createDocumentFromText(input.text, {
        title: input.title || input.fileName || "Parsed Document",
        sourceType: input.fileName ? "file" : "manual",
        source: input.fileName,
      });
      const extraction = extractHighStakesSummary(input.text, {
        ocrConfidence: input.ocrConfidence,
      });
      if (extraction.kind === "none") {
        return base;
      }
      return prependKeyHighlightsToDocument(base, extraction);
    },
  };
}

export class PluginRegistry {
  private documentParsers = new Map<string, DocumentParserPlugin>();
  private visionPlugins = new Map<string, VisionRecognitionPlugin>();
  private spatialProfiles = new Map<string, SpatialCueProfile>();
  private transportPlugins = new Map<string, AssistiveTransportPlugin>();

  private activeVisionPluginId: string | null = null;
  private activeSpatialProfileId: string | null = null;

  constructor(options?: { registerBuiltins?: boolean }) {
    if (options?.registerBuiltins !== false) {
      this.registerVisionPlugin(createBuiltinOfflineOcrPlugin());
      this.registerVisionPlugin(createBuiltinLocalVlmBridgePlugin());
      this.registerDocumentParser(createBuiltinClinicalLabelParserPlugin());
      this.registerDocumentParser(clinicDischargeSummaryPlugin);
      for (const profile of BUILTIN_SPATIAL_PROFILES) {
        this.registerSpatialCueProfile(profile);
      }
    }
  }

  private assertPluginMetadata(plugin: AnySdkPlugin, expectedKind: PluginKind): void {
    if (!plugin || typeof plugin !== "object") {
      throw new Error("Plugin must be a valid object.");
    }
    if (!plugin.id || !plugin.id.trim()) {
      throw new Error("Plugin id is required.");
    }
    if (!plugin.name || !plugin.name.trim()) {
      throw new Error("Plugin name is required.");
    }
    if (plugin.kind !== expectedKind) {
      throw new Error(`Invalid plugin kind "${plugin.kind}" for "${expectedKind}" slot.`);
    }
    if (plugin.sdkVersion !== ISVISION_SDK_VERSION) {
      throw new Error(
        `Incompatible SDK version "${plugin.sdkVersion}" for "${plugin.id}". Expected "${ISVISION_SDK_VERSION}".`
      );
    }
  }

  registerDocumentParser(plugin: DocumentParserPlugin): void {
    this.assertPluginMetadata(plugin, "document_parser");
    this.documentParsers.set(plugin.id, plugin);
  }

  registerVisionPlugin(plugin: VisionRecognitionPlugin): void {
    this.assertPluginMetadata(plugin, "vision_recognition");
    this.visionPlugins.set(plugin.id, plugin);
    if (!this.activeVisionPluginId) {
      this.activeVisionPluginId = plugin.id;
    }
  }

  registerSpatialCueProfile(profile: SpatialCueProfile): void {
    this.assertPluginMetadata(profile, "spatial_cue");
    this.spatialProfiles.set(profile.id, profile);
    if (!this.activeSpatialProfileId) {
      this.activeSpatialProfileId = profile.id;
    }
  }

  registerAssistiveTransport(plugin: AssistiveTransportPlugin): void {
    this.assertPluginMetadata(plugin, "assistive_transport");
    this.transportPlugins.set(plugin.id, plugin);
  }

  unregister(pluginId: string): boolean {
    const removedDoc = this.documentParsers.delete(pluginId);
    const removedVision = this.visionPlugins.delete(pluginId);
    const removedSpatial = this.spatialProfiles.delete(pluginId);
    const removedTransport = this.transportPlugins.delete(pluginId);

    if (this.activeVisionPluginId === pluginId) {
      this.activeVisionPluginId = this.visionPlugins.keys().next().value ?? null;
    }
    if (this.activeSpatialProfileId === pluginId) {
      this.activeSpatialProfileId = this.spatialProfiles.keys().next().value ?? null;
    }

    return removedDoc || removedVision || removedSpatial || removedTransport;
  }

  listPlugins(kind?: PluginKind): AnySdkPlugin[] {
    if (kind === "document_parser") return Array.from(this.documentParsers.values());
    if (kind === "vision_recognition") return Array.from(this.visionPlugins.values());
    if (kind === "spatial_cue") return Array.from(this.spatialProfiles.values());
    if (kind === "assistive_transport") return Array.from(this.transportPlugins.values());

    return [
      ...this.documentParsers.values(),
      ...this.visionPlugins.values(),
      ...this.spatialProfiles.values(),
      ...this.transportPlugins.values(),
    ];
  }

  getActiveSpatialCueProfile(): SpatialCueProfile | null {
    if (this.activeSpatialProfileId && this.spatialProfiles.has(this.activeSpatialProfileId)) {
      return this.spatialProfiles.get(this.activeSpatialProfileId) ?? null;
    }
    return this.spatialProfiles.values().next().value ?? null;
  }

  setActiveSpatialCueProfile(id: string): SpatialCueProfile | null {
    const found = this.spatialProfiles.get(id);
    if (!found) return null;
    this.activeSpatialProfileId = id;
    applySpatialCueRuntimeProfile(found);
    return found;
  }

  getActiveVisionPlugin(): VisionRecognitionPlugin | null {
    if (this.activeVisionPluginId && this.visionPlugins.has(this.activeVisionPluginId)) {
      return this.visionPlugins.get(this.activeVisionPluginId) ?? null;
    }
    return this.visionPlugins.values().next().value ?? null;
  }

  setActiveVisionPlugin(id: string): VisionRecognitionPlugin | null {
    const found = this.visionPlugins.get(id);
    if (!found) return null;
    this.activeVisionPluginId = id;
    return found;
  }

  async runDocumentParser(
    pluginId: string,
    input: DocumentParserInput
  ): Promise<PluginExecutionResult<AccessibleDocument>> {
    const started = performance.now();
    const plugin = this.documentParsers.get(pluginId);
    if (!plugin) {
      return {
        ok: false,
        pluginId,
        error: `DocumentParserPlugin "${pluginId}" is not registered.`,
        durationMs: 0,
      };
    }

    try {
      const data = await plugin.parse(input);
      return {
        ok: true,
        pluginId,
        data,
        durationMs: Number((performance.now() - started).toFixed(2)),
      };
    } catch (err) {
      return {
        ok: false,
        pluginId,
        error: err instanceof Error ? err.message : "Plugin threw an unexpected error.",
        durationMs: Number((performance.now() - started).toFixed(2)),
      };
    }
  }

  async runVisionRecognition(
    pluginId: string,
    input: VisionRecognitionInput
  ): Promise<PluginExecutionResult<VisionRecognitionOutput>> {
    const started = performance.now();
    const plugin = this.visionPlugins.get(pluginId);
    if (!plugin) {
      return {
        ok: false,
        pluginId,
        error: `VisionRecognitionPlugin "${pluginId}" is not registered.`,
        durationMs: 0,
      };
    }

    try {
      const data = await plugin.recognize(input);
      return {
        ok: true,
        pluginId,
        data,
        durationMs: Number((performance.now() - started).toFixed(2)),
      };
    } catch (err) {
      return {
        ok: false,
        pluginId,
        error: err instanceof Error ? err.message : "Vision plugin failed safely.",
        durationMs: Number((performance.now() - started).toFixed(2)),
      };
    }
  }

  async runAssistiveTransportSend(
    pluginId: string,
    text: string
  ): Promise<PluginExecutionResult<void>> {
    const started = performance.now();
    const plugin = this.transportPlugins.get(pluginId);
    if (!plugin) {
      return {
        ok: false,
        pluginId,
        error: `AssistiveTransportPlugin "${pluginId}" is not registered.`,
        durationMs: 0,
      };
    }

    try {
      await plugin.sendText(text);
      return {
        ok: true,
        pluginId,
        durationMs: Number((performance.now() - started).toFixed(2)),
      };
    } catch (err) {
      return {
        ok: false,
        pluginId,
        error: err instanceof Error ? err.message : "Assistive transport send failed.",
        durationMs: Number((performance.now() - started).toFixed(2)),
      };
    }
  }
}

export function createPluginRegistry(options?: {
  registerBuiltins?: boolean;
}): PluginRegistry {
  return new PluginRegistry(options);
}

export const pluginRegistry = new PluginRegistry({ registerBuiltins: true });
