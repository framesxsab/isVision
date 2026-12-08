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

import type {
  AccessibleDocument,
  AccessibleDocumentMetadata,
} from "../../core/document/AccessibleDocument";
import { useSettingsStore } from "../../core/store/settingsStore";

const DB_NAME = "isvision-reader-library";
const DB_VERSION = 1;
const STORE_NAME = "documents";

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
  document: AccessibleDocument;
  position: ReaderSavedPosition;
  bookmarks: ReaderBookmark[];
  createdAt: number;
  updatedAt: number;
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
