import { beforeEach, describe, expect, it } from "vitest";
import { createDocumentFromText } from "../../core/document/AccessibleDocument";
import {
  CURRENT_PARSER_VERSION,
  addLibraryBookmark,
  clearLibrary,
  computeContentHash,
  createLibraryDocumentId,
  deleteLibraryDocument,
  getLibraryDocument,
  listLibraryDocuments,
  normalizeFileExtension,
  removeLibraryBookmark,
  saveLibraryDocument,
  updateLibraryPosition,
  upgradeLibraryDocumentIfStale,
  upsertImportedLibraryDocument,
  type SavedLibraryDocument,
} from "./readerLibrary";
import { parseMarkdownToDocument } from "../../core/document/fileImporter";
import {
  extractHighStakesSummary,
  prependKeyHighlightsToDocument,
} from "../../core/document/structuredExtractors";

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

  it("auto-upgrades stale pre-v1.1.2 entries, strips false-positive medication blocks, and preserves .md extension", async () => {
    const baseDoc = parseMarkdownToDocument(
      [
        "# HyperSABMemory Handoff",
        "",
        "- Warning: JSON is the default integrated release backend.",
        "- Warning: SQLite foundation requires explicit schema transactions before commit.",
      ].join("\n"),
      "HyperSABMemory Handoff"
    );

    const legacyFalsePositiveExtraction = {
      kind: "medication" as const,
      title: "Prescription & Medication Label",
      highlights: [{ label: "Warning", value: "Warning: JSON is the default integrated release backend.", flag: "warning" as const }],
      summaryLines: ["Warning: JSON is the default integrated release backend."],
      safetyBanner: "Medication safety check: Assistive extraction only.",
    };
    const pollutedDoc = prependKeyHighlightsToDocument(baseDoc, legacyFalsePositiveExtraction);

    const staleEntry = makeEntry({
      id: "stale-pre-fbe47b5",
      title: "HyperSABMemory Handoff",
      fileName: "HyperSABMemory_Handoff.md",
      fileExtension: "txt", // stale mislabeled extension
      parserVersion: undefined,
      document: pollutedDoc,
      position: { blockIndex: 4, sentenceIndex: 0, updatedAt: 1000 },
    });
    await saveLibraryDocument(staleEntry);

    const { entry: upgradedEntry, upgraded } = await upgradeLibraryDocumentIfStale(staleEntry);
    expect(upgraded).toBe(true);
    expect(upgradedEntry.parserVersion).toBe(CURRENT_PARSER_VERSION);
    expect(upgradedEntry.fileExtension).toBe("md");
    expect(
      upgradedEntry.document.blocks.some((b) => b.metadata?.highStakesHighlights === true)
    ).toBe(false);
    expect(upgradedEntry.document.blocks.some((b) => b.type === "warning")).toBe(false);
    expect(upgradedEntry.position.blockIndex).toBeLessThan(upgradedEntry.document.blocks.length);

    // Subsequent open should not re-upgrade
    const secondOpen = await upgradeLibraryDocumentIfStale(upgradedEntry);
    expect(secondOpen.upgraded).toBe(false);
  });

  it("deduplicates identical re-imports while disambiguating same-filename modified imports and keeping .md", async () => {
    const mdV1 = "# Study Notes\n\nInitial version paragraph.";
    const docV1 = parseMarkdownToDocument(mdV1, "Study Notes");
    const hashV1 = computeContentHash(mdV1);

    const first = await upsertImportedLibraryDocument({
      title: "Study Notes",
      fileName: "study-notes.md",
      fileExtension: "txt", // normalized back to .md via fileName
      contentHash: hashV1,
      rawSourceText: mdV1,
      document: docV1,
      now: 10_000,
    });
    expect(first.deduplicated).toBe(false);
    expect(first.entry.fileExtension).toBe("md");

    await addLibraryBookmark(first.entry.id, {
      blockIndex: 1,
      label: "Section 2",
    });

    // Exact re-import -> updates existing entry, preserves bookmarks, no duplicate
    const second = await upsertImportedLibraryDocument({
      title: "Study Notes",
      fileName: "Study-Notes.MD",
      contentHash: hashV1,
      rawSourceText: mdV1,
      document: docV1,
      now: 20_000,
    });
    expect(second.deduplicated).toBe(true);
    expect(second.entry.id).toBe(first.entry.id);
    expect(second.entry.lastOpenedAt).toBe(20_000);
    expect(second.entry.bookmarks).toHaveLength(1);
    expect(await listLibraryDocuments()).toHaveLength(1);

    // Same filename with modified content -> preserves both & disambiguates
    const mdV2 = "# Study Notes\n\nModified second version paragraph.";
    const docV2 = parseMarkdownToDocument(mdV2, "Study Notes");
    const hashV2 = computeContentHash(mdV2);
    const third = await upsertImportedLibraryDocument({
      title: "Study Notes",
      fileName: "study-notes.md",
      contentHash: hashV2,
      rawSourceText: mdV2,
      document: docV2,
      now: 30_000,
    });
    expect(third.deduplicated).toBe(false);
    expect(third.disambiguated).toBe(true);
    expect(third.entry.id).not.toBe(first.entry.id);
    expect(third.entry.title).toMatch(/^Study Notes \(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\)$/);
    expect(third.entry.fileExtension).toBe("md");
    expect(await listLibraryDocuments()).toHaveLength(2);
    expect(normalizeFileExtension("notes.markdown")).toBe("md");
    expect(extractHighStakesSummary(mdV2).kind).toBe("none");
  });
});
