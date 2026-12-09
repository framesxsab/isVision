/**
 * Persistent Reader Library backed by IndexedDB (100% local, zero network).
 *
 * Stores:
 * - Document metadata + serialized `AccessibleDocument`
 * - Exact last reading position (block, sentence, code line, table cell)
 * - User bookmarks per document
 *
 * Falls back gracefully to an in-memory map if `indexedDB` is unavailable.
 */

import {
  createDocumentFromText,
  type AccessibleDocument,
  type AccessibleDocumentMetadata,
} from "../../core/document/AccessibleDocument";
import {
  CODE_FILE_EXTENSIONS,
  getFileExtension,
  parseMarkdownToDocument,
  stripFileExtension,
} from "../../core/document/fileImporter";
import {
  extractHighStakesFromDocument,
  prependKeyHighlightsToDocument,
  stripKeyHighlightsFromDocument,
} from "../../core/document/structuredExtractors";
import { useSettingsStore } from "../../core/store/settingsStore";

const DB_NAME = "isvision-reader-library";
const DB_VERSION = 1;
const STORE_NAME = "documents";

export const CURRENT_PARSER_VERSION = 2;

export interface ReaderBookmark {
  id: string;
  blockIndex: number;
  sentenceIndex?: number;
  label: string;
  createdAt: number;
}

export interface ReaderSavedPosition {
  blockIndex: number;
  sentenceIndex?: number;
  lineIndex?: number;
  rowIndex?: number;
  colIndex?: number;
  updatedAt: number;
}

export interface SavedLibraryDocument {
  id: string;
  title: string;
  sourceType: AccessibleDocumentMetadata["sourceType"];
  sourceUrl?: string;
  fileName?: string;
  fileExtension?: string;
  contentHash?: string;
  rawSourceText?: string;
  parserVersion?: number;
  lastOpenedAt?: number;
  document: AccessibleDocument;
  position: ReaderSavedPosition;
  bookmarks: ReaderBookmark[];
  createdAt: number;
  updatedAt: number;
}

/**
 * Resolve the true normalized extension (e.g. "md" instead of "markdown" or stale "txt")
 * preferring `fileName` whenever available.
 */
export function normalizeFileExtension(
  fileName?: string,
  explicitExtension?: string
): string | undefined {
  const fromName = fileName ? getFileExtension(fileName) : "";
  const raw = (fromName || explicitExtension || "").trim().replace(/^\.+/, "").toLowerCase();
  if (!raw) return undefined;
  return raw === "markdown" ? "md" : raw;
}

/**
 * Deterministic zero-dependency 64-bit FNV-1a content hash over UTF-8 bytes.
 */
export function computeContentHash(content: string | Uint8Array): string {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `fnv1a:${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function formatImportTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function isTextRawSourceExtension(ext?: string): boolean {
  if (!ext) return false;
  return (
    ext === "md" ||
    ext === "markdown" ||
    ext === "txt" ||
    ext === "html" ||
    ext === "htm" ||
    ext in CODE_FILE_EXTENSIONS
  );
}

function stripAllLegacyHighlightBlocks(doc: AccessibleDocument): AccessibleDocument {
  const stripped = stripKeyHighlightsFromDocument(doc);
  const cleanedBlocks = stripped.blocks.filter(
    (b) =>
      b.source !== "High-Stakes Extractor" &&
      b.metadata?.highStakesHighlights !== true
  );
  if (cleanedBlocks.length === stripped.blocks.length) return stripped;
  return {
    ...stripped,
    blocks: cleanedBlocks,
  };
}

/**
 * Re-parse a saved library entry (using rawSourceText if stored, or stripping
 * stale high-stakes highlight blocks and re-running the tightened classifier).
 */
export function reparseLibraryDocument(
  entry: SavedLibraryDocument
): SavedLibraryDocument {
  const resolvedExt = normalizeFileExtension(entry.fileName, entry.fileExtension);
  const fallbackTitle =
    (entry.fileName ? stripFileExtension(entry.fileName) : "") || entry.title;

  let baseDoc: AccessibleDocument;
  if (entry.rawSourceText && resolvedExt === "md") {
    baseDoc = parseMarkdownToDocument(entry.rawSourceText, fallbackTitle);
  } else if (entry.rawSourceText && resolvedExt === "txt") {
    baseDoc = createDocumentFromText(entry.rawSourceText, {
      title: fallbackTitle,
      sourceType: entry.sourceType,
    });
  } else {
    baseDoc = stripAllLegacyHighlightBlocks(entry.document);
  }

  const extraction = extractHighStakesFromDocument(baseDoc);
  const nextDoc =
    extraction.kind !== "none"
      ? prependKeyHighlightsToDocument(baseDoc, extraction)
      : baseDoc;

  const maxIdx = Math.max(0, nextDoc.blocks.length - 1);
  const clampedBlockIdx = Math.min(Math.max(0, entry.position.blockIndex), maxIdx);
  const now = Date.now();

  return {
    ...entry,
    title: nextDoc.metadata.title || entry.title,
    fileExtension: resolvedExt,
    contentHash:
      entry.contentHash ??
      computeContentHash(
        entry.rawSourceText ?? baseDoc.blocks.map((b) => b.text).join("\n")
      ),
    parserVersion: CURRENT_PARSER_VERSION,
    document: nextDoc,
    position: {
      ...entry.position,
      blockIndex: clampedBlockIdx,
      updatedAt: entry.position.updatedAt || now,
    },
    updatedAt: now,
  };
}

/**
 * Auto-upgrade stale cached library entries (missing or older `parserVersion`,
 * or mismatched file extension) when opened, persisting the upgraded record.
 */
export async function upgradeLibraryDocumentIfStale(
  entry: SavedLibraryDocument
): Promise<{ entry: SavedLibraryDocument; upgraded: boolean }> {
  const resolvedExt = normalizeFileExtension(entry.fileName, entry.fileExtension);
  const needsUpgrade =
    (entry.parserVersion ?? 0) < CURRENT_PARSER_VERSION ||
    resolvedExt !== entry.fileExtension;

  const now = Date.now();
  if (needsUpgrade) {
    const reparsed = reparseLibraryDocument(entry);
    const saved = await saveLibraryDocument({
      ...reparsed,
      lastOpenedAt: now,
      updatedAt: now,
    });
    return { entry: saved, upgraded: true };
  }

  const touched = await saveLibraryDocument({
    ...entry,
    lastOpenedAt: now,
    updatedAt: entry.updatedAt,
  });
  return { entry: touched, upgraded: false };
}

export interface UpsertImportedLibraryParams {
  title: string;
  fileName: string;
  fileExtension?: string;
  contentHash: string;
  rawSourceText?: string;
  document: AccessibleDocument;
  now?: number;
}

/**
 * Deduplicate re-imports by normalized filename + contentHash; if the same
 * filename is re-imported with modified content, preserve both and disambiguate
 * with the import timestamp.
 */
export async function upsertImportedLibraryDocument(
  params: UpsertImportedLibraryParams
): Promise<{
  entry: SavedLibraryDocument;
  deduplicated: boolean;
  disambiguated: boolean;
}> {
  const now = params.now ?? Date.now();
  const resolvedExt = normalizeFileExtension(params.fileName, params.fileExtension);
  const normName = params.fileName.trim().toLowerCase();
  const existingList = await listLibraryDocuments();
  const sameNameEntries = existingList.filter(
    (item) => (item.fileName ?? "").trim().toLowerCase() === normName
  );

  const exactMatch = sameNameEntries.find((item) => {
    if (item.contentHash && item.contentHash === params.contentHash) {
      return true;
    }
    if (!item.contentHash) {
      const stripped = stripAllLegacyHighlightBlocks(item.document);
      const legacyTextHash = computeContentHash(
        stripped.blocks.map((b) => b.text).join("\n")
      );
      return legacyTextHash === params.contentHash;
    }
    return false;
  });

  if (exactMatch) {
    const maxIdx = Math.max(0, params.document.blocks.length - 1);
    const clampedBlockIdx = Math.min(
      Math.max(0, exactMatch.position.blockIndex),
      maxIdx
    );
    const updated: SavedLibraryDocument = {
      ...exactMatch,
      title: params.title || exactMatch.title,
      fileName: params.fileName,
      fileExtension: resolvedExt,
      contentHash: params.contentHash,
      rawSourceText: params.rawSourceText ?? exactMatch.rawSourceText,
      parserVersion: CURRENT_PARSER_VERSION,
      document: params.document,
      position: {
        ...exactMatch.position,
        blockIndex: clampedBlockIdx,
        updatedAt: now,
      },
      lastOpenedAt: now,
      updatedAt: now,
    };
    const saved = await saveLibraryDocument(updated);
    return { entry: saved, deduplicated: true, disambiguated: false };
  }

  const disambiguated = sameNameEntries.length > 0;
  let finalTitle = params.title || stripFileExtension(params.fileName) || params.fileName;
  if (disambiguated) {
    const stamped = `${finalTitle} (${formatImportTimestamp(now)})`;
    const titleExists = sameNameEntries.some((item) => item.title === stamped);
    finalTitle = titleExists ? `${stamped} #${sameNameEntries.length + 1}` : stamped;
  }

  const created: SavedLibraryDocument = {
    id: createLibraryDocumentId("file"),
    title: finalTitle,
    sourceType: "file",
    fileName: params.fileName,
    fileExtension: resolvedExt,
    contentHash: params.contentHash,
    rawSourceText: params.rawSourceText,
    parserVersion: CURRENT_PARSER_VERSION,
    document: params.document,
    position: { blockIndex: 0, sentenceIndex: 0, updatedAt: now },
    bookmarks: [],
    createdAt: now,
    lastOpenedAt: now,
    updatedAt: now,
  };
  const saved = await saveLibraryDocument(created);
  return { entry: saved, deduplicated: false, disambiguated };
}

const memoryFallback = new Map<string, SavedLibraryDocument>();
let ephemeralOverride = false;

export function setReaderLibraryEphemeral(enabled: boolean): void {
  ephemeralOverride = Boolean(enabled);
}

export function isReaderLibraryEphemeral(): boolean {
  return ephemeralOverride || Boolean(useSettingsStore.getState().kioskMode);
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

function shouldUseVolatileMemory(): boolean {
  return !hasIndexedDb() || isReaderLibraryEphemeral();
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open Reader Library DB."));
  });
}

export function createLibraryDocumentId(prefix = "doc"): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export async function saveLibraryDocument(
  entry: SavedLibraryDocument
): Promise<SavedLibraryDocument> {
  const record: SavedLibraryDocument = {
    ...entry,
    updatedAt: entry.updatedAt || Date.now(),
  };

  if (shouldUseVolatileMemory()) {
    memoryFallback.set(record.id, structuredClone(record));
    return record;
  }

  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to save document to library."));
    });
    return record;
  } finally {
    db.close();
  }
}

export async function getLibraryDocument(id: string): Promise<SavedLibraryDocument | null> {
  if (!id) return null;

  if (shouldUseVolatileMemory()) {
    const found = memoryFallback.get(id);
    return found ? structuredClone(found) : null;
  }

  const db = await openDb();
  try {
    return await new Promise<SavedLibraryDocument | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as SavedLibraryDocument | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error("Failed to read document from library."));
    });
  } finally {
    db.close();
  }
}

export async function listLibraryDocuments(): Promise<SavedLibraryDocument[]> {
  if (shouldUseVolatileMemory()) {
    return Array.from(memoryFallback.values())
      .map((item) => structuredClone(item))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  const db = await openDb();
  try {
    const items = await new Promise<SavedLibraryDocument[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as SavedLibraryDocument[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error("Failed to list library documents."));
    });
    return items.sort((a, b) => b.updatedAt - a.updatedAt);
  } finally {
    db.close();
  }
}

export async function updateLibraryPosition(
  id: string,
  position: Omit<ReaderSavedPosition, "updatedAt">
): Promise<SavedLibraryDocument | null> {
  const existing = await getLibraryDocument(id);
  if (!existing) return null;

  const now = Date.now();
  const updated: SavedLibraryDocument = {
    ...existing,
    position: {
      ...existing.position,
      ...position,
      updatedAt: now,
    },
    updatedAt: now,
  };
  return saveLibraryDocument(updated);
}

export async function addLibraryBookmark(
  id: string,
  bookmark: Omit<ReaderBookmark, "id" | "createdAt">
): Promise<SavedLibraryDocument | null> {
  const existing = await getLibraryDocument(id);
  if (!existing) return null;

  const now = Date.now();
  const nextBookmark: ReaderBookmark = {
    ...bookmark,
    id: createLibraryDocumentId("bm"),
    createdAt: now,
  };
  const updated: SavedLibraryDocument = {
    ...existing,
    bookmarks: [...existing.bookmarks, nextBookmark],
    updatedAt: now,
  };
  return saveLibraryDocument(updated);
}

export async function removeLibraryBookmark(
  id: string,
  bookmarkId: string
): Promise<SavedLibraryDocument | null> {
  const existing = await getLibraryDocument(id);
  if (!existing) return null;

  const updated: SavedLibraryDocument = {
    ...existing,
    bookmarks: existing.bookmarks.filter((b) => b.id !== bookmarkId),
    updatedAt: Date.now(),
  };
  return saveLibraryDocument(updated);
}

export async function deleteLibraryDocument(id: string): Promise<void> {
  if (!id) return;

  if (shouldUseVolatileMemory()) {
    memoryFallback.delete(id);
    return;
  }

  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to delete library document."));
    });
  } finally {
    db.close();
  }
}

export async function clearLibrary(): Promise<void> {
  memoryFallback.clear();
  if (!hasIndexedDb()) {
    return;
  }

  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to clear library."));
    });
  } finally {
    db.close();
  }
}
