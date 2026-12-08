/**
 * isVision Open-Source Plugin SDK (`sdkVersion: "1.0.0"`).
 *
 * Defines stable, semver-versioned contracts so external contributors,
 * hospitals, and assistive technology researchers can add:
 * - DocumentParserPlugin (custom clinical/educational/formatted parsers -> AccessibleDocument)
 * - VisionRecognitionPlugin (on-device WebGPU/WASM or custom local vision models)
 * - SpatialCueProfile (earcon/haptic/stereo feedback profiles for sensory needs)
 * - AssistiveTransportPlugin (refreshable braille/tactile/haptic transport adapters)
 */

import type { AccessibleDocument } from "../core/document/AccessibleDocument";
import type { BridgeCapabilities } from "../core/bridge/bridgeTypes";

export const ISVISION_SDK_VERSION = "1.0.0" as const;

export type PluginKind =
  | "document_parser"
  | "vision_recognition"
  | "spatial_cue"
  | "assistive_transport";

export interface PluginMetadata {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly sdkVersion: string;
  readonly kind: PluginKind;
  readonly description: string;
  readonly author?: string;
  readonly builtin?: boolean;
}

export interface DocumentParserInput {
  text: string;
  fileName?: string;
  extension?: string;
  mimeType?: string;
  title?: string;
  ocrConfidence?: number;
}

export interface DocumentParserPlugin extends PluginMetadata {
  readonly kind: "document_parser";
  readonly supportedExtensions: readonly string[];
  canParse: (input: DocumentParserInput) => boolean;
  parse: (input: DocumentParserInput) => Promise<AccessibleDocument> | AccessibleDocument;
}

export interface VisionSpatialBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  text: string;
  confidence: number;
}

export interface VisionRecognitionInput {
  image: string | Blob | File;
  promptMode?:
    | "describe_scene"
    | "read_text"
    | "understand_document"
    | "explain_layout"
    | "find_object";
  targetObject?: string;
  signal?: AbortSignal;
  imageDimensions?: { width: number; height: number };
}

export interface VisionRecognitionOutput {
  text: string;
  confidence: number;
  boxes?: VisionSpatialBox[];
  imageDimensions?: { width: number; height: number } | null;
  safetyDisclaimer?: string;
  providerLabel: string;
}

export interface VisionRecognitionPlugin extends PluginMetadata {
  readonly kind: "vision_recognition";
  readonly isOfflineCapable: boolean;
  readonly requiresWebGpu: boolean;
  isAvailable?: () => Promise<boolean> | boolean;
  recognize: (input: VisionRecognitionInput) => Promise<VisionRecognitionOutput>;
}

export interface SpatialCueProfile extends PluginMetadata {
  readonly kind: "spatial_cue";
  readonly pitchRangeHz: readonly [number, number];
  readonly stereoSpread: number;
  readonly boundaryEarconEnabled: boolean;
  readonly hapticBoundaryPattern: readonly number[];
  readonly hapticMovePattern: readonly number[];
  readonly maxAnnouncementRateMs: number;
  readonly earconGainScale?: number;
  readonly earconPitchScale?: number;
  readonly hapticDurationScale?: number;
}

export interface AssistiveTransportStatus {
  connected: boolean;
  deviceName?: string;
  cellCount?: number;
  dotCount?: number;
  validationTier?: "MOCK_ONLY" | "HARDWARE_VERIFIED";
}

export interface AssistiveTransportPlugin extends PluginMetadata {
  readonly kind: "assistive_transport";
  readonly capabilities: Pick<
    BridgeCapabilities,
    "braille" | "tactileFrames" | "supportsText" | "supportsFrames"
  >;
  getStatus: () => Promise<AssistiveTransportStatus> | AssistiveTransportStatus;
  connect?: () => Promise<AssistiveTransportStatus>;
  disconnect?: () => Promise<void>;
  sendText: (text: string) => Promise<void>;
  sendDots?: (cells: Uint8Array) => Promise<void>;
}

export type AnySdkPlugin =
  | DocumentParserPlugin
  | VisionRecognitionPlugin
  | SpatialCueProfile
  | AssistiveTransportPlugin;

export interface PluginExecutionResult<T> {
  ok: boolean;
  pluginId: string;
  data?: T;
  error?: string;
  durationMs: number;
}
