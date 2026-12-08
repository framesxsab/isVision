import { beforeEach, describe, expect, it } from "vitest";
import {
  canCacheLocalModel,
  computeBlobSha256Hex,
  getLocalVisionCatalogSnapshot,
  LOCAL_VISION_MODELS,
  probeLocalVisionCapabilities,
  verifyModelBlobSha256,
} from "./localModelManager";
import { useSettingsStore } from "../store/settingsStore";

describe("localModelManager seam & Kiosk privacy guard", () => {
  beforeEach(() => {
    useSettingsStore.setState({ kioskMode: false });
  });

  it("reports all catalog models honestly as not_installed by default", () => {
    expect(LOCAL_VISION_MODELS.length).toBeGreaterThanOrEqual(2);
    expect(LOCAL_VISION_MODELS.every((m) => m.runtimeStatus === "not_installed")).toBe(true);

    const catalog = getLocalVisionCatalogSnapshot();
    expect(catalog.every((entry) => entry.statusLabel.includes("Not Installed"))).toBe(true);
  });

  it("probes WebGPU and WASM SIMD safely without throwing when navigator.gpu is absent", async () => {
    const report = await probeLocalVisionCapabilities({ kioskMode: false });
    expect(typeof report.wasmSimdSupported).toBe("boolean");
    expect(report.persistentCacheAllowed).toBe(true);
    if (!report.webGpuAdapterAvailable) {
      expect(report.recommendedTier).toBe("wasm_ocr_only");
    }
  });

  it("blocks persistent model weight caching when Clinic Kiosk Mode is enabled", async () => {
    useSettingsStore.getState().setKioskMode(true);
    const guard = canCacheLocalModel();
    expect(guard.allowed).toBe(false);
    expect(guard.reason).toContain("Clinic Kiosk Mode");

    const report = await probeLocalVisionCapabilities();
    expect(report.persistentCacheAllowed).toBe(false);
  });

  it("verifies model blob SHA-256 digests cleanly and rejects mismatches", async () => {
    const bytes = new TextEncoder().encode("synthetic-model-weights-v1");
    const expectedHex = await computeBlobSha256Hex(bytes);
    expect(expectedHex).toMatch(/^[a-f0-9]{64}$/);

    const ok = await verifyModelBlobSha256(bytes, expectedHex);
    expect(ok.valid).toBe(true);
    expect(ok.actualSha256).toBe(expectedHex);

    const wrongHex = "0".repeat(64);
    const mismatch = await verifyModelBlobSha256(bytes, wrongHex);
    expect(mismatch.valid).toBe(false);

    await expect(verifyModelBlobSha256(bytes, "short")).rejects.toThrow(
      /64-character hex/
    );
  });
});
