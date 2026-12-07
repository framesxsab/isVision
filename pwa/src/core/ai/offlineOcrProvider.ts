/**
 * 100% Offline OCR Provider (Tesseract.js v7)
 *
 * Runs optical character recognition entirely on-device using local assets
 * served from `/ocr/` (worker, WASM cores, and `eng.traineddata.gz`) with
 * zero external CDN or network requests.
 */

export const OCR_ASSET_PATHS = {
  workerPath: "/ocr/worker.min.js",
  corePath: "/ocr",
  langPath: "/ocr",
} as const;

export const OFFLINE_OCR_TIMEOUT_MS = 30_000;

export interface OcrWorkerLike {
  recognize: (
    image: string | Blob | File
  ) => Promise<{ data: { text: string; confidence?: number } }>;
  terminate: () => Promise<unknown>;
}

export type OcrWorkerFactory = () => Promise<OcrWorkerLike>;

export interface OfflineOcrResult {
  text: string;
  confidence: number;
  provider: "offline_ocr";
}

let customWorkerFactory: OcrWorkerFactory | null = null;
let cachedWorkerPromise: Promise<OcrWorkerLike> | null = null;

/** Test-only hook for injecting a mocked Tesseract worker factory. */
export function setOcrWorkerFactoryForTest(factory: OcrWorkerFactory | null) {
  customWorkerFactory = factory;
  cachedWorkerPromise = null;
}

async function createLocalWorker(): Promise<OcrWorkerLike> {
  if (customWorkerFactory) {
    return customWorkerFactory();
  }
  const { createWorker } = await import("tesseract.js");
  // OEM 1 = LSTM_ONLY, strictly paired with local /ocr/ paths so zero CDN calls occur.
  const worker = await createWorker("eng", 1, {
    workerPath: OCR_ASSET_PATHS.workerPath,
    corePath: OCR_ASSET_PATHS.corePath,
    langPath: OCR_ASSET_PATHS.langPath,
  });
  return worker as unknown as OcrWorkerLike;
}

async function getReusableWorker(): Promise<OcrWorkerLike> {
  if (!cachedWorkerPromise) {
    cachedWorkerPromise = createLocalWorker().catch((err) => {
      cachedWorkerPromise = null;
      throw err;
    });
  }
  return cachedWorkerPromise;
}

export async function terminateOfflineOcrWorker(): Promise<void> {
  const pending = cachedWorkerPromise;
  cachedWorkerPromise = null;
  if (!pending) return;
  try {
    const worker = await pending;
    await worker.terminate();
  } catch {
    // Ignore errors during teardown
  }
}

function normalizeImageInput(imageInput: string | Blob | File): string | Blob | File {
  if (typeof imageInput !== "string") return imageInput;
  const trimmed = imageInput.trim();
  if (trimmed.startsWith("data:") || trimmed.startsWith("blob:") || trimmed.startsWith("/")) {
    return trimmed;
  }
  return `data:image/jpeg;base64,${trimmed}`;
}

export async function recognizeTextOffline(
  imageInput: string | Blob | File,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<OfflineOcrResult> {
  const timeoutMs = options?.timeoutMs ?? OFFLINE_OCR_TIMEOUT_MS;

  if (options?.signal?.aborted) {
    throw new DOMException("Offline OCR aborted.", "AbortError");
  }

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let abortListener: (() => void) | null = null;

  try {
    const worker = await getReusableWorker();
    const normalizedInput = normalizeImageInput(imageInput);

    const recognitionPromise = worker.recognize(normalizedInput);

    const racePromises: Array<Promise<{ data: { text: string; confidence?: number } }>> = [
      recognitionPromise,
      new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(() => {
          const err = new Error("Offline OCR timed out after 30 seconds.");
          err.name = "TimeoutError";
          reject(err);
        }, timeoutMs);
      }),
    ];

    if (options?.signal) {
      racePromises.push(
        new Promise<never>((_resolve, reject) => {
          abortListener = () => {
            reject(new DOMException("Offline OCR aborted.", "AbortError"));
          };
          options.signal!.addEventListener("abort", abortListener, { once: true });
        })
      );
    }

    const result = await Promise.race(racePromises);
    const cleaned = (result.data?.text ?? "").trim();
    const confidence =
      typeof result.data?.confidence === "number" ? result.data.confidence : 0;

    return {
      text: cleaned || "No readable text detected in the image.",
      confidence,
      provider: "offline_ocr",
    };
  } catch (err) {
    await terminateOfflineOcrWorker();
    throw err;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
    if (options?.signal && abortListener) {
      options.signal.removeEventListener("abort", abortListener);
    }
  }
}
