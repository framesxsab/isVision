import { beforeEach, describe, expect, it } from "vitest";
import { createDocumentFromText } from "../../core/document/AccessibleDocument";
import {
  addLibraryBookmark,
  clearLibrary,
  createLibraryDocumentId,
  deleteLibraryDocument,
  getLibraryDocument,
  listLibraryDocuments,
  removeLibraryBookmark,
  saveLibraryDocument,
  updateLibraryPosition,
  type SavedLibraryDocument,
} from "./readerLibrary";

function makeEntry(overrides: Partial<SavedLibraryDocument> = {}): SavedLibraryDocument {
  const now = Date.now();
  const doc = createDocumentFromText("First section.\n\nSecond section.\n\nThird section.", {
    title: overrides.title ?? "Sample Document",
    sourceType: "file",
  });
  return {
    id: overrides.id ?? createLibraryDocumentId("test"),
    title: overrides.title ?? "Sample Document",
    sourceType: "file",
    fileName: "sample.txt",
    fileExtension: "txt",
    document: doc,
    position: { blockIndex: 0, sentenceIndex: 0, updatedAt: now },
    bookmarks: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("readerLibrary persistence", () => {
  beforeEach(async () => {
    await clearLibrary();
  });

  it("saves, lists in most-recent order, and restores a document", async () => {
    const older = makeEntry({ id: "doc-old", title: "Older Doc", updatedAt: 1000 });
    const newer = makeEntry({ id: "doc-new", title: "Newer Doc", updatedAt: 2000 });

    await saveLibraryDocument(older);
    await saveLibraryDocument(newer);

    const list = await listLibraryDocuments();
    expect(list.map((d) => d.id)).toEqual(["doc-new", "doc-old"]);

    const loaded = await getLibraryDocument("doc-old");
    expect(loaded?.title).toBe("Older Doc");
    expect(loaded?.document.blocks.length).toBeGreaterThanOrEqual(3);
  });

  it("persists and restores exact reading position (block, sentence, line, row, col)", async () => {
    const entry = makeEntry({ id: "doc-pos" });
    await saveLibraryDocument(entry);

    await updateLibraryPosition("doc-pos", {
      blockIndex: 2,
      sentenceIndex: 1,
      lineIndex: 4,
      rowIndex: 1,
      colIndex: 2,
    });

    const restored = await getLibraryDocument("doc-pos");
    expect(restored?.position.blockIndex).toBe(2);
    expect(restored?.position.sentenceIndex).toBe(1);
    expect(restored?.position.lineIndex).toBe(4);
    expect(restored?.position.rowIndex).toBe(1);
    expect(restored?.position.colIndex).toBe(2);
  });

  it("adds and removes bookmarks per document", async () => {
    const entry = makeEntry({ id: "doc-bm" });
    await saveLibraryDocument(entry);

    const withBm = await addLibraryBookmark("doc-bm", {
      blockIndex: 1,
      sentenceIndex: 0,
      label: "Section 2: Important note",
    });
    expect(withBm?.bookmarks).toHaveLength(1);
    const bmId = withBm!.bookmarks[0]!.id;

    const afterRemove = await removeLibraryBookmark("doc-bm", bmId);
    expect(afterRemove?.bookmarks).toHaveLength(0);
  });

  it("deletes saved documents cleanly", async () => {
    const entry = makeEntry({ id: "doc-del" });
    await saveLibraryDocument(entry);
    await deleteLibraryDocument("doc-del");
    expect(await getLibraryDocument("doc-del")).toBeNull();
    expect(await listLibraryDocuments()).toHaveLength(0);
  });
});
