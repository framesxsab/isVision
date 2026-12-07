import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OCR_ASSET_PATHS,
  recognizeTextOffline,
  setOcrWorkerFactoryForTest,
  terminateOfflineOcrWorker,
  type OcrWorkerLike,
} from "./offlineOcrProvider";
import { describeVisualSceneWithFallback } from "./visionProvider";

afterEach(async () => {
  await terminateOfflineOcrWorker();
  setOcrWorkerFactoryForTest(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("offlineOcrProvider", () => {
  it("points strictly to local /ocr/ paths with zero external CDN URLs", () => {
    expect(OCR_ASSET_PATHS.workerPath).toBe("/ocr/worker.min.js");
    expect(OCR_ASSET_PATHS.corePath).toBe("/ocr");
    expect(OCR_ASSET_PATHS.langPath).toBe("/ocr");
    expect(OCR_ASSET_PATHS.workerPath.startsWith("http")).toBe(false);
    expect(OCR_ASSET_PATHS.corePath.startsWith("http")).toBe(false);
    expect(OCR_ASSET_PATHS.langPath.startsWith("http")).toBe(false);
  });

  it("reuses a single initialized worker across multiple captures", async () => {
    const recognize = vi.fn().mockResolvedValue({
      data: { text: "Rx Aspirin 100mg", confidence: 92 },
    });
    const terminate = vi.fn().mockResolvedValue(undefined);
    const factory = vi.fn<() => Promise<OcrWorkerLike>>().mockResolvedValue({
      recognize,
      terminate,
    });

    setOcrWorkerFactoryForTest(factory);

    const first = await recognizeTextOffline("AAAA");
    const second = await recognizeTextOffline("data:image/png;base64,BBBB");

    expect(factory).toHaveBeenCalledTimes(1);
    expect(recognize).toHaveBeenNthCalledWith(1, "data:image/jpeg;base64,AAAA");
    expect(recognize).toHaveBeenNthCalledWith(2, "data:image/png;base64,BBBB");
    expect(first).toEqual({
      text: "Rx Aspirin 100mg",
      confidence: 92,
      provider: "offline_ocr",
    });
    expect(second.text).toBe("Rx Aspirin 100mg");

    await terminateOfflineOcrWorker();
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it("terminates the worker cleanly when recognition throws", async () => {
    const recognize = vi.fn().mockRejectedValue(new Error("WASM crash"));
    const terminate = vi.fn().mockResolvedValue(undefined);
    const factory = vi.fn<() => Promise<OcrWorkerLike>>().mockResolvedValue({
      recognize,
      terminate,
    });

    setOcrWorkerFactoryForTest(factory);

    await expect(recognizeTextOffline("AAAA")).rejects.toThrow("WASM crash");
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it("enforces timeout and terminates the worker", async () => {
    const recognize = vi.fn().mockImplementation(
      () => new Promise(() => {
        // Never resolves
      })
    );
    const terminate = vi.fn().mockResolvedValue(undefined);
    const factory = vi.fn<() => Promise<OcrWorkerLike>>().mockResolvedValue({
      recognize,
      terminate,
    });

    setOcrWorkerFactoryForTest(factory);

    await expect(
      recognizeTextOffline("AAAA", { timeoutMs: 25 })
    ).rejects.toMatchObject({ name: "TimeoutError" });
    expect(terminate).toHaveBeenCalledTimes(1);
  });
});

describe("visionProvider — Offline OCR fallback routing", () => {
  it("routes straight to Offline OCR when offlineOcrOnly is true without calling fetch", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    setOcrWorkerFactoryForTest(async () => ({
      recognize: vi.fn().mockResolvedValue({
        data: { text: "Private prescription label", confidence: 88 },
      }),
      terminate: vi.fn().mockResolvedValue(undefined),
    }));

    const result = await describeVisualSceneWithFallback({
      base64Image: "AAAA",
      mode: "describe_scene",
      offlineOcrOnly: true,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toEqual({
      description: "Private prescription label",
      provider: "offline_ocr",
      providerLabel: "Offline OCR (On-Device)",
    });
  });

  it("automatically uses Offline OCR when navigator is offline for read_text / understand_document", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    setOcrWorkerFactoryForTest(async () => ({
      recognize: vi.fn().mockResolvedValue({
        data: { text: "Chapter 1: Getting Started", confidence: 90 },
      }),
      terminate: vi.fn().mockResolvedValue(undefined),
    }));

    const result = await describeVisualSceneWithFallback({
      base64Image: "AAAA",
      mode: "understand_document",
      isOnline: false,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.provider).toBe("offline_ocr");
    expect(result.providerLabel).toBe("Offline OCR (On-Device)");
  });

  it("falls back to Offline OCR when Cloud AI is unconfigured or unavailable in read_text mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: () => Promise.resolve({ error: "Vision API key not configured." }),
      })
    );
    setOcrWorkerFactoryForTest(async () => ({
      recognize: vi.fn().mockResolvedValue({
        data: { text: "Exit Door B", confidence: 85 },
      }),
      terminate: vi.fn().mockResolvedValue(undefined),
    }));

    const result = await describeVisualSceneWithFallback({
      base64Image: "AAAA",
      mode: "read_text",
      isOnline: true,
    });

    expect(result.description).toBe("Exit Door B");
    expect(result.provider).toBe("offline_ocr");
    expect(result.providerLabel).toBe("Offline OCR (On-Device)");
  });

  it("uses Cloud AI and labels source as Cloud AI when online request succeeds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ description: "A red mug on a wooden desk." }),
      })
    );
    const ocrFactory = vi.fn();
    setOcrWorkerFactoryForTest(ocrFactory);

    const result = await describeVisualSceneWithFallback({
      base64Image: "AAAA",
      mode: "read_text",
      isOnline: true,
    });

    expect(ocrFactory).not.toHaveBeenCalled();
    expect(result).toEqual({
      description: "A red mug on a wooden desk.",
      provider: "cloud_ai",
      providerLabel: "Cloud AI",
    });
  });
});
