/**
 * Provider-Agnostic On-Device Vision Model Manager Seam (`Phase D.4a`).
 *
 * Responsibilities:
 * - Safely probes WebGPU (`navigator.gpu` + `requestAdapter()`) and WASM SIMD
 *   without ever throwing in headless Chromium, WebView2, Firefox, or Node.
 * - Publishes an opt-in local model catalog (`LOCAL_VISION_MODELS`) with
 *   size, hardware requirements, and SHA-256 integrity verification via Web Crypto.
 * - Reports honest runtime status: models are `not_installed` / opt-in only by
 *   default (zero automatic downloads, zero bundled weights in this build).
 * - Disables persistent model caching whenever Shared / Clinic Kiosk Mode
 *   (`kioskMode`) is active.
 */

import { useSettingsStore } from "../store/settingsStore";

export type LocalModelRuntimeStatus = "not_installed" | "cached" | "unsupported";

export interface LocalVisionModelDescriptor {
  readonly id: string;
  readonly name: string;
  readonly family: string;
  readonly approximateSizeMb: number;
  readonly requiresWebGpu: boolean;
  readonly supportsWasmFallback: boolean;
  readonly license: string;
  readonly intendedUse: string;
  readonly runtimeStatus: LocalModelRuntimeStatus;
}

export interface LocalVisionCapabilityReport {
  webGpuApiPresent: boolean;
  webGpuAdapterAvailable: boolean;
  adapterSummary: string | null;
  wasmSimdSupported: boolean;
  deviceMemoryGb: number | null;
  storageQuotaMb: number | null;
  storageUsageMb: number | null;
  persistentCacheAllowed: boolean;
  recommendedTier: "webgpu" | "wasm_ocr_only";
}

export const LOCAL_VISION_MODELS: readonly LocalVisionModelDescriptor[] = [
  {
    id: "onnx-community/Florence-2-base-ft",
    name: "Florence-2 Base (Opt-In Vision + OCR)",
    family: "Florence-2",
    approximateSizeMb: 460,
    requiresWebGpu: true,
    supportsWasmFallback: false,
    license: "MIT",
    intendedUse:
      "Rich scene descriptions, region captions, and dense document layout understanding via WebGPU.",
    runtimeStatus: "not_installed",
  },
  {
    id: "HuggingFaceTB/SmolVLM-256M-Instruct",
    name: "SmolVLM 256M (Compact Multimodal)",
    family: "SmolVLM",
    approximateSizeMb: 280,
    requiresWebGpu: false,
    supportsWasmFallback: true,
    license: "Apache-2.0",
    intendedUse:
      "Compact question-answering and everyday object labeling on CPU WASM SIMD or WebGPU.",
    runtimeStatus: "not_installed",
  },
] as const;

// Minimal valid 12-byte WASM module header + custom/simd probe? Actually standard valid minimal module + v128 const function:
// magic(4) version(4) type(1+...) func + code with i32x4.splat / v128.const
const WASM_SIMD_PROBE_BYTES = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, // WASM magic
  0x01, 0x00, 0x00, 0x00, // version 1
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b, // type section: () -> v128 (0x7b)
  0x03, 0x02, 0x01, 0x00, // function section: 1 func of type 0
  0x0a, 0x16, 0x01, 0x14, 0x00, // code section: 1 body, 0 locals
  0xfd, 0x0c, // v128.const
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0x0b, // end
]);

export function detectWasmSimdSupport(): boolean {
  try {
    if (typeof WebAssembly === "undefined" || typeof WebAssembly.validate !== "function") {
      return false;
    }
    return WebAssembly.validate(WASM_SIMD_PROBE_BYTES);
  } catch {
    return false;
  }
}

export function canCacheLocalModel(kioskModeOverride?: boolean): {
  allowed: boolean;
  reason: string;
} {
  const isKiosk =
    typeof kioskModeOverride === "boolean"
      ? kioskModeOverride
      : Boolean(useSettingsStore.getState().kioskMode);

  if (isKiosk) {
    return {
      allowed: false,
      reason:
        "Persistent model weight caching is blocked while Shared / Clinic Kiosk Mode is active.",
    };
  }

  return {
    allowed: true,
    reason: "Opt-in local caching permitted in user-owned browser storage.",
  };
}

interface NavigatorGpuLike {
  requestAdapter?: () => Promise<{ info?: { description?: string; vendor?: string }; name?: string } | null>;
}

interface NavigatorExtendedLike {
  gpu?: NavigatorGpuLike;
  deviceMemory?: number;
  storage?: {
    estimate?: () => Promise<{ quota?: number; usage?: number }>;
  };
}

export async function probeLocalVisionCapabilities(options?: {
  kioskMode?: boolean;
}): Promise<LocalVisionCapabilityReport> {
  const wasmSimdSupported = detectWasmSimdSupport();
  const cachePolicy = canCacheLocalModel(options?.kioskMode);

  if (typeof navigator === "undefined") {
    return {
      webGpuApiPresent: false,
      webGpuAdapterAvailable: false,
      adapterSummary: null,
      wasmSimdSupported,
      deviceMemoryGb: null,
      storageQuotaMb: null,
      storageUsageMb: null,
      persistentCacheAllowed: cachePolicy.allowed,
      recommendedTier: "wasm_ocr_only",
    };
  }

  const nav = navigator as unknown as NavigatorExtendedLike;
  const webGpuApiPresent =
    "gpu" in navigator &&
    nav.gpu !== null &&
    nav.gpu !== undefined &&
    typeof nav.gpu.requestAdapter === "function";

  let webGpuAdapterAvailable = false;
  let adapterSummary: string | null = null;

  if (webGpuApiPresent && nav.gpu?.requestAdapter) {
    try {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        webGpuAdapterAvailable = true;
        const desc = adapter.info?.description || adapter.info?.vendor || adapter.name;
        adapterSummary = desc ? String(desc) : "WebGPU Adapter Ready";
      }
    } catch {
      webGpuAdapterAvailable = false;
      adapterSummary = null;
    }
  }

  const deviceMemoryGb =
    typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory)
      ? nav.deviceMemory
      : null;

  let storageQuotaMb: number | null = null;
  let storageUsageMb: number | null = null;
  if (nav.storage?.estimate) {
    try {
      const est = await nav.storage.estimate();
      if (typeof est.quota === "number" && Number.isFinite(est.quota)) {
        storageQuotaMb = Math.round(est.quota / (1024 * 1024));
      }
      if (typeof est.usage === "number" && Number.isFinite(est.usage)) {
        storageUsageMb = Math.round(est.usage / (1024 * 1024));
      }
    } catch {
      // Ignore restricted storage estimate errors in private contexts
    }
  }

  return {
    webGpuApiPresent,
    webGpuAdapterAvailable,
    adapterSummary,
    wasmSimdSupported,
    deviceMemoryGb,
    storageQuotaMb,
    storageUsageMb,
    persistentCacheAllowed: cachePolicy.allowed,
    recommendedTier: webGpuAdapterAvailable ? "webgpu" : "wasm_ocr_only",
  };
}

export function getLocalVisionCatalogSnapshot(options?: {
  capabilities?: LocalVisionCapabilityReport | null;
}): Array<
  LocalVisionModelDescriptor & {
    compatibleWithHost: boolean;
    statusLabel: string;
  }
> {
  const caps = options?.capabilities ?? null;
  return LOCAL_VISION_MODELS.map((model) => {
    const hasGpu = Boolean(caps?.webGpuAdapterAvailable);
    const compatibleWithHost = !model.requiresWebGpu || hasGpu || model.supportsWasmFallback;

    let statusLabel = "Not Installed (Opt-In Only)";
    if (!compatibleWithHost && caps) {
      statusLabel = "Not Installed (WebGPU adapter unavailable on host)";
    }

    return {
      ...model,
      compatibleWithHost,
      statusLabel,
    };
  });
}

export async function computeBlobSha256Hex(
  data: Uint8Array | ArrayBuffer
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto subtle.digest is unavailable.");
  }
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const owned = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  owned.set(bytes);
  const hashBuf = await subtle.digest("SHA-256", owned);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyModelBlobSha256(
  data: Uint8Array | ArrayBuffer,
  expectedHex: string
): Promise<{ valid: boolean; actualSha256: string; expectedSha256: string }> {
  const expectedSha256 = expectedHex.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
    throw new Error("Expected SHA-256 checksum must be a 64-character hex string.");
  }
  const actualSha256 = await computeBlobSha256Hex(data);
  return {
    valid: actualSha256 === expectedSha256,
    actualSha256,
    expectedSha256,
  };
}
