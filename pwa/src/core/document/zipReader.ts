/**
 * Minimal, zero-dependency, browser-safe PKZIP reader for local `.docx` and `.epub`
 * archives. Uses native `DecompressionStream("deflate-raw")` (supported in
 * Chromium/WebView2, Firefox, Safari, and Node.js 20+) with zero network calls.
 */

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const DEFAULT_MAX_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MB decompression safety limit

export class ZipReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipReadError";
  }
}

async function inflateRaw(
  compressed: Uint8Array,
  maxBytes?: number
): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new ZipReadError(
      "This browser does not support native ZIP decompression (DecompressionStream)."
    );
  }
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const writePromise = writer.write(copy).then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (maxBytes !== undefined && total > maxBytes) {
          throw new ZipReadError("Archive exceeds safe maximum uncompressed size.");
        }
        chunks.push(value);
      }
    }
    await writePromise;
  } catch (err) {
    if (err instanceof ZipReadError) throw err;
    throw new ZipReadError(
      `Failed to decompress archive entry: ${err instanceof Error ? err.message : "corrupt stream"}`
    );
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function validateAndNormalizeEntryPath(rawDecodedName: string): string {
  if (rawDecodedName.includes("\0")) {
    throw new ZipReadError("Unsafe ZIP entry name (null byte detected).");
  }
  const slashNormalized = rawDecodedName.replace(/\\/g, "/");
  if (slashNormalized.startsWith("/") || /^[a-zA-Z]:/.test(slashNormalized)) {
    throw new ZipReadError(`Unsafe ZIP entry path (absolute path rejected): ${rawDecodedName}`);
  }
  const segments = slashNormalized.split("/");
  if (segments.some((seg) => seg === "..")) {
    throw new ZipReadError(`Unsafe ZIP entry path (path traversal rejected): ${rawDecodedName}`);
  }
  return slashNormalized.replace(/^\.\//, "");
}

function findEocdOffset(view: DataView, byteLength: number): number {
  const minOffset = Math.max(0, byteLength - 65557);
  for (let i = byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

/**
 * Extract all file entries from a ZIP buffer into a `Map<entryPath, Uint8Array>`.
 * Paths are normalized to forward slashes without leading `./` or `/`.
 */
export async function extractZipEntries(
  data: Uint8Array,
  options?: { maxTotalBytes?: number }
): Promise<Map<string, Uint8Array>> {
  const maxTotalBytes = options?.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  if (data.byteLength < 22) {
    throw new ZipReadError("Archive is too small to be a valid ZIP file.");
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const eocdOffset = findEocdOffset(view, data.byteLength);
  if (eocdOffset < 0) {
    throw new ZipReadError("Invalid or corrupt ZIP archive (missing central directory).");
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  if (centralDirOffset + centralDirSize > data.byteLength) {
    throw new ZipReadError("Corrupt ZIP archive (central directory out of bounds).");
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const entries = new Map<string, Uint8Array>();
  let cursor = centralDirOffset;
  let totalDecompressed = 0;

  for (let i = 0; i < entryCount; i++) {
    if (cursor + 46 > data.byteLength) {
      throw new ZipReadError("Corrupt ZIP archive (truncated central directory entry).");
    }
    const sig = view.getUint32(cursor, true);
    if (sig !== CENTRAL_DIR_SIGNATURE) {
      throw new ZipReadError("Corrupt ZIP archive (invalid central directory signature).");
    }

    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameBytes = data.subarray(cursor + 46, cursor + 46 + nameLen);
    const decodedName = decoder.decode(nameBytes);
    const rawName = validateAndNormalizeEntryPath(decodedName);
    cursor += 46 + nameLen + extraLen + commentLen;

    // Skip directories
    if (!rawName || rawName.endsWith("/")) {
      continue;
    }

    if (localHeaderOffset + 30 > data.byteLength) {
      throw new ZipReadError(`Corrupt ZIP archive (local header out of bounds for ${rawName}).`);
    }
    if (view.getUint32(localHeaderOffset, true) !== LOCAL_HEADER_SIGNATURE) {
      throw new ZipReadError(`Corrupt ZIP archive (bad local header for ${rawName}).`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > data.byteLength) {
      throw new ZipReadError(`Corrupt ZIP archive (truncated data for ${rawName}).`);
    }

    totalDecompressed += uncompressedSize;
    if (totalDecompressed > maxTotalBytes) {
      throw new ZipReadError("Archive exceeds safe maximum uncompressed size.");
    }

    const payload = data.subarray(dataStart, dataEnd);
    let content: Uint8Array;
    if (compressionMethod === 0) {
      content = new Uint8Array(payload);
    } else if (compressionMethod === 8) {
      content = await inflateRaw(payload, maxTotalBytes);
    } else {
      throw new ZipReadError(
        `Unsupported ZIP compression method (${compressionMethod}) in ${rawName}.`
      );
    }

    entries.set(rawName, content);
  }

  return entries;
}
