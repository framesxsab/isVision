import { afterEach, describe, expect, it, vi } from "vitest";
import { FileImportError } from "./fileImporter";
import {
  MAX_PDF_BYTES,
  parsePdfToDocument,
  PDF_WORKER_SRC,
  setPdfJsLoaderForTest,
  type PdfDocumentProxyLike,
  type PdfJsModuleLike,
} from "./pdfImporter";

function pdfBytes(header = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF"): Uint8Array {
  return new TextEncoder().encode(header);
}

afterEach(() => {
  setPdfJsLoaderForTest(null);
  vi.restoreAllMocks();
});

describe("pdfImporter — Three-Tier Local PDF Parser", () => {
  it("sets GlobalWorkerOptions.workerSrc strictly to /pdf/pdf.worker.min.mjs", async () => {
    const workerOpts = { workerSrc: "" };
    const destroy = vi.fn().mockResolvedValue(undefined);
    const mockDoc: PdfDocumentProxyLike = {
      numPages: 1,
      getMetadata: vi.fn().mockResolvedValue({ info: { Title: "Worker Test" } }),
      getPage: vi.fn().mockResolvedValue({
        getStructTree: vi.fn().mockResolvedValue(null),
        getTextContent: vi.fn().mockResolvedValue({
          items: [{ str: "Hello world from local worker PDF.", transform: [1, 0, 0, 1, 10, 700] }],
        }),
      }),
      destroy,
    };

    const mockPdfJs: PdfJsModuleLike = {
      GlobalWorkerOptions: workerOpts,
      getDocument: vi.fn().mockReturnValue({ promise: Promise.resolve(mockDoc) }),
    };

    setPdfJsLoaderForTest(async () => mockPdfJs);

    const doc = await parsePdfToDocument(pdfBytes(), "worker-test");
    expect(workerOpts.workerSrc).toBe(PDF_WORKER_SRC);
    expect(workerOpts.workerSrc.startsWith("http")).toBe(false);
    expect(doc.metadata.title).toBe("Worker Test");
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("Tier 1: maps Tagged PDF struct tree roles (H1, P, L/LI, Table, Code) cleanly", async () => {
    const mockDoc: PdfDocumentProxyLike = {
      numPages: 1,
      getMetadata: vi.fn().mockResolvedValue({ info: { Title: "Tagged Physics Paper" } }),
      getPage: vi.fn().mockResolvedValue({
        getStructTree: vi.fn().mockResolvedValue({
          role: "Document",
          children: [
            { role: "H1", children: [{ type: "content", id: "p1_mc0" }] },
            { role: "P", children: [{ type: "content", id: "p1_mc1" }] },
            {
              role: "L",
              children: [
                { role: "LI", children: [{ type: "content", id: "p1_mc2" }] },
                { role: "LI", children: [{ type: "content", id: "p1_mc3" }] },
              ],
            },
            {
              role: "Table",
              children: [
                {
                  role: "TR",
                  children: [
                    { role: "TH", children: [{ type: "content", id: "p1_mc4" }] },
                    { role: "TH", children: [{ type: "content", id: "p1_mc5" }] },
                  ],
                },
                {
                  role: "TR",
                  children: [
                    { role: "TD", children: [{ type: "content", id: "p1_mc6" }] },
                    { role: "TD", children: [{ type: "content", id: "p1_mc7" }] },
                  ],
                },
              ],
            },
            { role: "Code", children: [{ type: "content", id: "p1_mc8" }] },
          ],
        }),
        getTextContent: vi.fn().mockResolvedValue({
          items: [
            { type: "beginMarkedContentProps", id: "p1_mc0" },
            { str: "Quantum Optics" },
            { type: "endMarkedContent" },
            { type: "beginMarkedContentProps", id: "p1_mc1" },
            { str: "Introduction paragraph with tagged structure." },
            { type: "endMarkedContent" },
            { type: "beginMarkedContentProps", id: "p1_mc2" },
            { str: "First list bullet" },
            { type: "endMarkedContent" },
            { type: "beginMarkedContentProps", id: "p1_mc3" },
            { str: "Second list bullet" },
            { type: "endMarkedContent" },
            { type: "beginMarkedContentProps", id: "p1_mc4" },
            { str: "Variable" },
            { type: "endMarkedContent" },
            { type: "beginMarkedContentProps", id: "p1_mc5" },
            { str: "Unit" },
            { type: "endMarkedContent" },
            { type: "beginMarkedContentProps", id: "p1_mc6" },
            { str: "Energy" },
            { type: "endMarkedContent" },
            { type: "beginMarkedContentProps", id: "p1_mc7" },
            { str: "Joule" },
            { type: "endMarkedContent" },
            { type: "beginMarkedContentProps", id: "p1_mc8" },
            { str: "print(42)" },
            { type: "endMarkedContent" },
          ],
        }),
      }),
      destroy: vi.fn().mockResolvedValue(undefined),
    };

    setPdfJsLoaderForTest(async () => ({
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn().mockReturnValue({ promise: Promise.resolve(mockDoc) }),
    }));

    const doc = await parsePdfToDocument(pdfBytes(), "physics");
    expect(doc.metadata.pdfStructure).toBe("tagged");
    expect(doc.blocks.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "list",
      "table",
      "code",
    ]);
    expect(doc.blocks[0]?.text).toBe("Quantum Optics");
    expect(doc.blocks[0]?.structure?.level).toBe(1);
    expect(doc.blocks[2]?.structure?.items).toEqual([
      "First list bullet",
      "Second list bullet",
    ]);
    expect(doc.blocks[3]?.structure?.headers).toEqual(["Variable", "Unit"]);
    expect(doc.blocks[3]?.structure?.rows).toEqual([["Energy", "Joule"]]);
  });

  it("Tier 2: sorts untagged PDF text in visual reading order and sets pdfStructure='untagged'", async () => {
    const mockDoc: PdfDocumentProxyLike = {
      numPages: 1,
      getPage: vi.fn().mockResolvedValue({
        getStructTree: vi.fn().mockResolvedValue(null),
        getTextContent: vi.fn().mockResolvedValue({
          // Deliberately out-of-order coordinates
          items: [
            { str: "Second paragraph bottom line.", transform: [1, 0, 0, 1, 72, 620], height: 12 },
            { str: "right", transform: [1, 0, 0, 1, 140, 720], height: 12 },
            { str: "Top left", transform: [1, 0, 0, 1, 72, 720], height: 12 },
          ],
        }),
      }),
      destroy: vi.fn().mockResolvedValue(undefined),
    };

    setPdfJsLoaderForTest(async () => ({
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn().mockReturnValue({ promise: Promise.resolve(mockDoc) }),
    }));

    const doc = await parsePdfToDocument(pdfBytes(), "untagged-notes");
    expect(doc.metadata.pdfStructure).toBe("untagged");
    expect(doc.blocks.length).toBe(2);
    expect(doc.blocks[0]?.text).toBe("Top left right");
    expect(doc.blocks[1]?.text).toBe("Second paragraph bottom line.");
  });

  it("Tier 3: classifies image-only / low-text PDFs as pdfStructure='scanned'", async () => {
    const mockDoc: PdfDocumentProxyLike = {
      numPages: 2,
      getPage: vi.fn().mockResolvedValue({
        getStructTree: vi.fn().mockResolvedValue(null),
        getTextContent: vi.fn().mockResolvedValue({
          items: [{ str: "1", transform: [1, 0, 0, 1, 300, 30] }], // < 20 chars/page
        }),
      }),
      destroy: vi.fn().mockResolvedValue(undefined),
    };

    setPdfJsLoaderForTest(async () => ({
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn().mockReturnValue({ promise: Promise.resolve(mockDoc) }),
    }));

    const doc = await parsePdfToDocument(pdfBytes(), "scanned-receipt");
    expect(doc.metadata.pdfStructure).toBe("scanned");
    expect(doc.metadata.pageCount).toBe(2);
    expect(doc.blocks.some((b) => b.type === "warning")).toBe(true);
  });

  it("rejects password-protected, corrupt, and oversized PDFs with FileImportError", async () => {
    const passwordErr = new Error("No password given");
    passwordErr.name = "PasswordException";
    setPdfJsLoaderForTest(async () => ({
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn().mockReturnValue({ promise: Promise.reject(passwordErr) }),
    }));
    await expect(parsePdfToDocument(pdfBytes(), "locked")).rejects.toThrow(
      /password-protected/i
    );

    // Corrupt header
    await expect(
      parsePdfToDocument(new TextEncoder().encode("NOT_A_PDF"), "corrupt")
    ).rejects.toThrow(FileImportError);

    // Oversized buffer (> 25 MB)
    const oversized = new Uint8Array(MAX_PDF_BYTES + 1);
    oversized.set(new TextEncoder().encode("%PDF-1.7"));
    await expect(parsePdfToDocument(oversized, "huge")).rejects.toThrow(/25 MB/i);
  });
});
