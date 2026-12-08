/**
 * 100% Offline OCR Provider (Tesseract.js v7)
 *
 * Runs optical character recognition entirely on-device using local assets
 * served from `/ocr/` (worker, WASM cores, and `eng.traineddata.gz`) with
 * zero external CDN or network requests.
 */

import { resolvePublicAssetUrl } from "../platform/assetUrl";

export const OCR_ASSET_PATHS = {
  workerPath: resolvePublicAssetUrl("ocr/worker.min.js"),
  corePath: resolvePublicAssetUrl("ocr"),
  langPath: resolvePublicAssetUrl("ocr"),
} as const;

export const OFFLINE_OCR_TIMEOUT_MS = 30_000;

export interface OcrImageDimensions {
  width: number;
  height: number;
}

export interface OcrRawBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrRawWord {
  text?: string;
  confidence?: number;
  bbox?: OcrRawBbox;
}

export interface OcrRawLine {
  text?: string;
  confidence?: number;
  bbox?: OcrRawBbox;
  words?: OcrRawWord[];
}

export interface OcrRawParagraph {
  lines?: OcrRawLine[];
}

export interface OcrRawBlock {
  paragraphs?: OcrRawParagraph[];
  lines?: OcrRawLine[];
}

export interface OcrRawPageData {
  text: string;
  confidence?: number;
  blocks?: OcrRawBlock[] | null;
  lines?: OcrRawLine[] | null;
  words?: OcrRawWord[] | null;
}

export interface OcrWorkerLike {
  recognize: (
    image: string | Blob | File,
    options?: Record<string, unknown>,
    output?: { blocks?: boolean; text?: boolean }
  ) => Promise<{ data: OcrRawPageData }>;
  terminate: () => Promise<unknown>;
}

export type OcrWorkerFactory = () => Promise<OcrWorkerLike>;

export interface OcrNormalizedBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  text: string;
  confidence: number;
}

export interface OcrLineBox extends OcrNormalizedBox {
  id: string;
  blockIndex: number;
  lineIndex: number;
  words: OcrNormalizedBox[];
}

export interface OfflineOcrResult {
  text: string;
  confidence: number;
  provider: "offline_ocr";
  lines: OcrLineBox[];
  words: OcrNormalizedBox[];
  imageDimensions: OcrImageDimensions | null;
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

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function isValidDims(dims?: OcrImageDimensions | null): dims is OcrImageDimensions {
  return Boolean(
    dims &&
      Number.isFinite(dims.width) &&
      Number.isFinite(dims.height) &&
      dims.width > 0 &&
      dims.height > 0
  );
}

async function resolveImageDimensions(
  input: string | Blob | File,
  explicit?: OcrImageDimensions | null
): Promise<OcrImageDimensions | null> {
  if (isValidDims(explicit)) {
    return { width: explicit.width, height: explicit.height };
  }
  if (typeof window === "undefined") {
    return null;
  }
  if (typeof Blob !== "undefined" && input instanceof Blob && typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(input);
      const dims = { width: bitmap.width, height: bitmap.height };
      bitmap.close?.();
      if (isValidDims(dims)) return dims;
    } catch {
      return null;
    }
  }
  if (typeof input === "string" && typeof Image !== "undefined") {
    return new Promise<OcrImageDimensions | null>((resolve) => {
      const img = new Image();
      let settled = false;
      const finish = (dims: OcrImageDimensions | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        resolve(dims);
      };
      const timer = setTimeout(() => finish(null), 500);
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        finish(w > 0 && h > 0 ? { width: w, height: h } : null);
      };
      img.onerror = () => finish(null);
      img.src = input;
    });
  }
  return null;
}

function collectRawLines(data: OcrRawPageData): Array<{ blockIndex: number; line: OcrRawLine }> {
  const collected: Array<{ blockIndex: number; line: OcrRawLine }> = [];
  if (Array.isArray(data.blocks) && data.blocks.length > 0) {
    data.blocks.forEach((block, blockIndex) => {
      if (Array.isArray(block.paragraphs) && block.paragraphs.length > 0) {
        block.paragraphs.forEach((para) => {
          para.lines?.forEach((line) => {
            collected.push({ blockIndex, line });
          });
        });
      } else if (Array.isArray(block.lines)) {
        block.lines.forEach((line) => {
          collected.push({ blockIndex, line });
        });
      }
    });
  } else if (Array.isArray(data.lines) && data.lines.length > 0) {
    data.lines.forEach((line) => {
      collected.push({ blockIndex: 0, line });
    });
  }
  return collected;
}

function normalizeBox(
  bbox: OcrRawBbox,
  text: string,
  confidence: number,
  dims: OcrImageDimensions
): OcrNormalizedBox {
  const x0 = clampUnit(bbox.x0 / dims.width);
  const y0 = clampUnit(bbox.y0 / dims.height);
  const x1 = Math.max(x0, clampUnit(bbox.x1 / dims.width));
  const y1 = Math.max(y0, clampUnit(bbox.y1 / dims.height));
  return {
    x0,
    y0,
    x1,
    y1,
    text,
    confidence: Number.isFinite(confidence) ? confidence : 0,
  };
}

/**
 * Extract normalized [0..1] line and word bounding boxes from Tesseract `blocks: true` output.
 * Falls back to inferred max-coordinate bounds when explicit image dimensions are unavailable.
 */
export function extractNormalizedOcrLayout(
  data: OcrRawPageData,
  imageDimensions?: OcrImageDimensions | null
): {
  lines: OcrLineBox[];
  words: OcrNormalizedBox[];
  imageDimensions: OcrImageDimensions | null;
} {
  const rawLines = collectRawLines(data).filter(
    (item) => Boolean(item.line?.text?.trim()) && Boolean(item.line?.bbox)
  );
  const rawTopWords = (Array.isArray(data.words) ? data.words : []).filter(
    (w) => Boolean(w?.text?.trim()) && Boolean(w?.bbox)
  );

  let effectiveDims: OcrImageDimensions | null = isValidDims(imageDimensions)
    ? { width: imageDimensions.width, height: imageDimensions.height }
    : null;

  if (!effectiveDims) {
    let maxX = 0;
    let maxY = 0;
    for (const { line } of rawLines) {
      if (line.bbox) {
        maxX = Math.max(maxX, line.bbox.x1);
        maxY = Math.max(maxY, line.bbox.y1);
      }
      line.words?.forEach((w) => {
        if (w.bbox) {
          maxX = Math.max(maxX, w.bbox.x1);
          maxY = Math.max(maxY, w.bbox.y1);
        }
      });
    }
    for (const w of rawTopWords) {
      if (w.bbox) {
        maxX = Math.max(maxX, w.bbox.x1);
        maxY = Math.max(maxY, w.bbox.y1);
      }
    }
    if (maxX > 0 && maxY > 0) {
      effectiveDims = { width: maxX, height: maxY };
    }
  }

  if (!effectiveDims) {
    return { lines: [], words: [], imageDimensions: null };
  }

  const allWords: OcrNormalizedBox[] = [];
  const prelimLines: Array<{
    blockIndex: number;
    norm: OcrNormalizedBox;
    words: OcrNormalizedBox[];
  }> = [];

  for (const { blockIndex, line } of rawLines) {
    const text = (line.text ?? "").trim();
    if (!text || !line.bbox) continue;
    const lineConf = typeof line.confidence === "number" ? line.confidence : 0;
    const norm = normalizeBox(line.bbox, text, lineConf, effectiveDims);
    const lineWords: OcrNormalizedBox[] = [];
    if (Array.isArray(line.words)) {
      for (const word of line.words) {
        const wText = (word.text ?? "").trim();
        if (!wText || !word.bbox) continue;
        const wConf = typeof word.confidence === "number" ? word.confidence : lineConf;
        const normWord = normalizeBox(word.bbox, wText, wConf, effectiveDims);
        lineWords.push(normWord);
        allWords.push(normWord);
      }
    }
    prelimLines.push({ blockIndex, norm, words: lineWords });
  }

  if (allWords.length === 0 && rawTopWords.length > 0) {
    for (const word of rawTopWords) {
      const wText = (word.text ?? "").trim();
      if (!wText || !word.bbox) continue;
      const wConf = typeof word.confidence === "number" ? word.confidence : 0;
      allWords.push(normalizeBox(word.bbox, wText, wConf, effectiveDims));
    }
  }

  prelimLines.sort((a, b) => {
    const yDiff = a.norm.y0 - b.norm.y0;
    if (Math.abs(yDiff) > 0.015) return yDiff;
    return a.norm.x0 - b.norm.x0;
  });

  const lines: OcrLineBox[] = prelimLines.map((item, idx) => ({
    id: `ocr-line-${idx}`,
    blockIndex: item.blockIndex,
    lineIndex: idx,
    ...item.norm,
    words: item.words,
  }));

  return {
    lines,
    words: allWords,
    imageDimensions: effectiveDims,
  };
}

export async function recognizeTextOffline(
  imageInput: string | Blob | File,
  options?: {
    signal?: AbortSignal;
    timeoutMs?: number;
    imageDimensions?: OcrImageDimensions;
  }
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
    const resolvedDimsPromise = resolveImageDimensions(
      normalizedInput,
      options?.imageDimensions
    );

    const recognitionPromise = worker.recognize(normalizedInput, {}, { blocks: true });

    const racePromises: Array<Promise<{ data: OcrRawPageData }>> = [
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
    const resolvedDims = await resolvedDimsPromise;
    const cleaned = (result.data?.text ?? "").trim();
    const confidence =
      typeof result.data?.confidence === "number" ? result.data.confidence : 0;
    const layout = extractNormalizedOcrLayout(result.data, resolvedDims);

    return {
      text: cleaned || "No readable text detected in the image.",
      confidence,
      provider: "offline_ocr",
      lines: layout.lines,
      words: layout.words,
      imageDimensions: layout.imageDimensions,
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
