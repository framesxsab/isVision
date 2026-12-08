/**
 * Three-Tier 100% Local PDF Importer → Canonical AccessibleDocument
 *
 * Uses `pdfjs-dist` dynamically imported with `GlobalWorkerOptions.workerSrc`
 * pointing strictly to `/pdf/pdf.worker.min.mjs` (zero external CDN requests):
 *
 * - Tier 1 (Tagged PDF): Walks `page.getStructTree()` and marked-content runs
 *   to preserve semantic headings (`H1`–`H6`), paragraphs (`P`), lists (`L`/`LI`),
 *   tables (`Table`/`TR`/`TH`/`TD`), and code (`Code`).
 * - Tier 2 (Untagged Text PDF): Sorts extracted `TextItem`s by visual reading
 *   order (top-to-bottom, left-to-right), merges lines into paragraphs, and
 *   marks `metadata.pdfStructure = "untagged"`.
 * - Tier 3 (Scanned / Image-Only PDF): When extracted non-whitespace text
 *   averages < 20 chars/page, marks `metadata.pdfStructure = "scanned"` and
 *   supports on-device page rendering + `offlineOcrProvider` (`AbortSignal`
 *   cancellable, capped at 10 pages per run).
 */

import {
  createAccessibleDocument,
  generateBlockId,
  parseCodeLines,
  parseTableStructure,
  type AccessibleBlock,
  type AccessibleDocument,
} from "./AccessibleDocument";
import { FileImportError } from "./fileImporter";
import { resolvePublicAssetUrl } from "../platform/assetUrl";

export const PDF_WORKER_SRC = resolvePublicAssetUrl("pdf/pdf.worker.min.mjs");
export const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB cap
export const SCANNED_PDF_MIN_CHARS_PER_PAGE = 20;
export const OCR_MAX_PAGES_PER_RUN = 10;

export interface PdfStructTreeContentLike {
  type: string;
  id: string;
}

export interface PdfStructTreeNodeLike {
  role: string;
  children: Array<PdfStructTreeNodeLike | PdfStructTreeContentLike>;
}

export interface PdfTextItemLike {
  str: string;
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

export interface PdfMarkedContentLike {
  type: string;
  id?: string;
}

export interface PdfPageLike {
  getStructTree?: () => Promise<PdfStructTreeNodeLike | null>;
  getTextContent: (params?: {
    includeMarkedContent?: boolean;
  }) => Promise<{ items: Array<PdfTextItemLike | PdfMarkedContentLike> }>;
  getViewport?: (params: { scale: number }) => { width: number; height: number };
  render?: (params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
    canvas?: HTMLCanvasElement;
  }) => { promise: Promise<void> };
}

export interface PdfDocumentProxyLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageLike>;
  getMetadata?: () => Promise<{ info?: Record<string, unknown> }>;
  destroy?: () => Promise<void> | void;
}

export interface PdfLoadingTaskLike {
  promise: Promise<PdfDocumentProxyLike>;
  destroy?: () => Promise<void> | void;
}

export interface PdfJsModuleLike {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (params: Record<string, unknown>) => PdfLoadingTaskLike;
}

export type PdfJsLoader = () => Promise<PdfJsModuleLike>;

let customPdfJsLoader: PdfJsLoader | null = null;

/** Test-only hook to inject a mocked pdfjs-dist loader without spawning workers. */
export function setPdfJsLoaderForTest(loader: PdfJsLoader | null) {
  customPdfJsLoader = loader;
}

async function loadPdfJs(): Promise<PdfJsModuleLike> {
  const mod = customPdfJsLoader
    ? await customPdfJsLoader()
    : ((await import("pdfjs-dist")) as unknown as PdfJsModuleLike);
  if (mod.GlobalWorkerOptions) {
    mod.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
  }
  return mod;
}

function isStructContent(
  node: PdfStructTreeNodeLike | PdfStructTreeContentLike
): node is PdfStructTreeContentLike {
  return !("children" in node) && "id" in node;
}

function isTextItem(
  item: PdfTextItemLike | PdfMarkedContentLike
): item is PdfTextItemLike {
  return "str" in item && typeof item.str === "string";
}

function buildMcidTextMap(
  items: Array<PdfTextItemLike | PdfMarkedContentLike>
): Map<string, string> {
  const mcidMap = new Map<string, string>();
  const stack: Array<string | null> = [];

  for (const item of items) {
    if (!isTextItem(item)) {
      if (item.type === "beginMarkedContentProps") {
        stack.push(item.id ?? null);
      } else if (item.type === "beginMarkedContent") {
        stack.push(null);
      } else if (item.type === "endMarkedContent") {
        stack.pop();
      }
      continue;
    }

    // Find the nearest enclosing non-null marked-content ID
    let activeId: string | null = null;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i]) {
        activeId = stack[i] ?? null;
        break;
      }
    }
    if (!activeId) continue;

    const prev = mcidMap.get(activeId) ?? "";
    const sep = prev && item.str && !prev.endsWith(" ") && !prev.endsWith("\n") ? " " : "";
    const eol = item.hasEOL ? "\n" : "";
    mcidMap.set(activeId, `${prev}${sep}${item.str}${eol}`);
  }

  return mcidMap;
}

function collectNodeText(
  node: PdfStructTreeNodeLike | PdfStructTreeContentLike,
  mcidMap: Map<string, string>
): string {
  if (isStructContent(node)) {
    return (mcidMap.get(node.id) ?? "").trim();
  }
  const parts: string[] = [];
  for (const child of node.children ?? []) {
    const t = collectNodeText(child, mcidMap);
    if (t) parts.push(t);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function extractTaggedBlocksFromTree(
  root: PdfStructTreeNodeLike,
  mcidMap: Map<string, string>
): AccessibleBlock[] {
  const blocks: AccessibleBlock[] = [];

  function walk(node: PdfStructTreeNodeLike | PdfStructTreeContentLike) {
    if (isStructContent(node)) {
      const loose = (mcidMap.get(node.id) ?? "").trim();
      if (loose) {
        blocks.push({
          id: generateBlockId("p"),
          type: "paragraph",
          text: loose.replace(/\s+/g, " "),
        });
      }
      return;
    }

    const role = (node.role || "").trim();
    const upper = role.toUpperCase();

    // Headings: H1–H6, H, Title
    const hMatch = upper.match(/^H([1-6])$/);
    if (hMatch?.[1] || upper === "H" || upper === "TITLE") {
      const level = hMatch?.[1] ? Number.parseInt(hMatch[1], 10) : 1;
      const text = collectNodeText(node, mcidMap);
      if (text) {
        blocks.push({
          id: generateBlockId("h"),
          type: "heading",
          text,
          structure: { level },
        });
      }
      return;
    }

    // Lists: L -> LI items
    if (upper === "L") {
      const items: string[] = [];
      for (const child of node.children ?? []) {
        if (!isStructContent(child) && (child.role || "").toUpperCase() === "LI") {
          const itemText = collectNodeText(child, mcidMap);
          if (itemText) items.push(itemText);
        } else {
          const fallbackText = collectNodeText(child, mcidMap);
          if (fallbackText) items.push(fallbackText);
        }
      }
      if (items.length > 0) {
        blocks.push({
          id: generateBlockId("list"),
          type: "list",
          text: items.join(", "),
          structure: { ordered: false, items },
        });
      }
      return;
    }

    if (upper === "LI") {
      const text = collectNodeText(node, mcidMap);
      if (text) {
        blocks.push({
          id: generateBlockId("list"),
          type: "list",
          text,
          structure: { ordered: false, items: [text] },
        });
      }
      return;
    }

    // Tables: Table -> TR -> TH / TD
    if (upper === "TABLE") {
      const headers: string[] = [];
      const rows: string[][] = [];
      const collectRows = (cur: PdfStructTreeNodeLike) => {
        for (const child of cur.children ?? []) {
          if (isStructContent(child)) continue;
          const rUpper = (child.role || "").toUpperCase();
          if (rUpper === "TR") {
            const rowCells: string[] = [];
            let allHeaders = true;
            for (const cellNode of child.children ?? []) {
              if (isStructContent(cellNode)) continue;
              const cUpper = (cellNode.role || "").toUpperCase();
              if (cUpper === "TH" || cUpper === "TD") {
                if (cUpper !== "TH") allHeaders = false;
                rowCells.push(collectNodeText(cellNode, mcidMap));
              }
            }
            if (rowCells.length > 0) {
              if (headers.length === 0 && allHeaders) {
                headers.push(...rowCells);
              } else {
                rows.push(rowCells);
              }
            }
          } else {
            collectRows(child);
          }
        }
      };
      collectRows(node);

      if (headers.length === 0 && rows.length > 0) {
        const first = rows.shift();
        if (first) headers.push(...first);
      }
      if (headers.length > 0 || rows.length > 0) {
        const struct = parseTableStructure(headers, rows);
        blocks.push({
          id: generateBlockId("table"),
          type: "table",
          text: `Table with ${rows.length} rows`,
          structure: {
            headers: struct.headers,
            rowHeaders: struct.rowHeaders,
            rows,
            cells: struct.cells,
          },
        });
      }
      return;
    }

    // Code blocks
    if (upper === "CODE") {
      const rawCode = collectNodeText(node, mcidMap);
      if (rawCode) {
        blocks.push({
          id: generateBlockId("code"),
          type: "code",
          text: rawCode,
          structure: { rawCode, codeLines: parseCodeLines(rawCode) },
          tactileHints: {
            preferredBrailleTable: "en-ueb-g1.ctb",
            preserveIndentation: true,
          },
        });
      }
      return;
    }

    // BlockQuote
    if (upper === "BLOCKQUOTE") {
      const text = collectNodeText(node, mcidMap);
      if (text) {
        blocks.push({
          id: generateBlockId("quote"),
          type: "quote",
          text,
        });
      }
      return;
    }

    // Paragraph / Caption / LBody
    if (upper === "P" || upper === "CAPTION" || upper === "LBODY") {
      const text = collectNodeText(node, mcidMap);
      if (text) {
        blocks.push({
          id: generateBlockId("p"),
          type: "paragraph",
          text,
        });
      }
      return;
    }

    // Container nodes (Document, Part, Sect, Art, Div, Span, etc.): recurse into children
    if (node.children && node.children.length > 0) {
      for (const child of node.children) {
        walk(child);
      }
    }
  }

  walk(root);
  return blocks;
}

/**
 * Tier 2: Sort TextItems in top-to-bottom, left-to-right visual reading order
 * and merge into lines and paragraphs.
 */
function extractUntaggedParagraphs(
  items: Array<PdfTextItemLike | PdfMarkedContentLike>
): string[] {
  const positioned = items
    .filter((item): item is PdfTextItemLike => isTextItem(item) && item.str.trim().length > 0)
    .map((item) => {
      const tx = item.transform ?? [1, 0, 0, 1, 0, 0];
      const x = typeof tx[4] === "number" ? tx[4] : 0;
      const y = typeof tx[5] === "number" ? tx[5] : 0;
      const height = typeof item.height === "number" && item.height > 0 ? item.height : 12;
      return { str: item.str, x, y, height };
    });

  if (positioned.length === 0) return [];

  // Sort top-to-bottom (higher PDF Y = higher on page), then left-to-right
  positioned.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 4) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  // Group into visual lines
  const lines: Array<{ y: number; height: number; text: string }> = [];
  for (const item of positioned) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - item.y) <= Math.max(4, last.height * 0.45)) {
      const needsSpace =
        last.text.length > 0 &&
        !last.text.endsWith(" ") &&
        !item.str.startsWith(" ");
      last.text += `${needsSpace ? " " : ""}${item.str}`;
    } else {
      lines.push({ y: item.y, height: item.height, text: item.str.trim() });
    }
  }

  // Merge adjacent lines into paragraphs unless vertical gap is large
  const paragraphs: string[] = [];
  let currentPara = "";
  let prevLineY: number | null = null;
  let prevLineHeight = 12;

  for (const line of lines) {
    const clean = line.text.replace(/\s+/g, " ").trim();
    if (!clean) continue;

    if (
      prevLineY !== null &&
      prevLineY - line.y > Math.max(18, prevLineHeight * 1.65)
    ) {
      if (currentPara) paragraphs.push(currentPara);
      currentPara = clean;
    } else {
      currentPara = currentPara ? `${currentPara} ${clean}` : clean;
    }
    prevLineY = line.y;
    prevLineHeight = line.height;
  }

  if (currentPara) paragraphs.push(currentPara);
  return paragraphs;
}

function validatePdfBytes(bytes: Uint8Array): void {
  if (!bytes || bytes.byteLength === 0) {
    throw new FileImportError("PDF file is empty.");
  }
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new FileImportError(
      `PDF exceeds the maximum supported size of ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB.`
    );
  }
  const header = new TextDecoder("ascii").decode(bytes.subarray(0, 8));
  if (!header.includes("%PDF-")) {
    throw new FileImportError("Invalid or corrupt PDF file (missing %PDF header).");
  }
}

function mapPdfLoadError(err: unknown): FileImportError {
  if (err instanceof FileImportError) return err;
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  if (name === "PasswordException" || msg.includes("password")) {
    return new FileImportError("This PDF is password-protected and cannot be opened.");
  }
  return new FileImportError(
    `Could not read PDF file: ${err instanceof Error ? err.message : "file appears corrupt or unsupported."}`
  );
}

async function destroyPdfResources(
  loadingTask: PdfLoadingTaskLike,
  pdf: PdfDocumentProxyLike | null
): Promise<void> {
  try {
    if (typeof loadingTask.destroy === "function") {
      await loadingTask.destroy();
    } else if (typeof pdf?.destroy === "function") {
      await pdf.destroy();
    }
  } catch {
    // Ignore worker teardown errors
  }
}

/**
 * Parse a local PDF file buffer into an AccessibleDocument using the 3-tier strategy:
 * Tagged -> Untagged Reading-Order -> Scanned PDF classification.
 */
export async function parsePdfToDocument(
  bytes: Uint8Array,
  fallbackTitle: string
): Promise<AccessibleDocument> {
  validatePdfBytes(bytes);

  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  let pdf: PdfDocumentProxyLike | null = null;

  try {
    try {
      pdf = await loadingTask.promise;
    } catch (err) {
      throw mapPdfLoadError(err);
    }
    const numPages = Math.max(1, pdf.numPages || 1);
    let docTitle = fallbackTitle;
    let docAuthor: string | undefined;

    if (typeof pdf.getMetadata === "function") {
      try {
        const meta = await pdf.getMetadata();
        const info = meta?.info;
        if (info && typeof info.Title === "string" && info.Title.trim()) {
          docTitle = info.Title.trim();
        }
        if (info && typeof info.Author === "string" && info.Author.trim()) {
          docAuthor = info.Author.trim();
        }
      } catch {
        // Optional metadata lookup failed — ignore safely
      }
    }

    const taggedBlocks: AccessibleBlock[] = [];
    const untaggedBlocks: AccessibleBlock[] = [];
    let totalNonWhitespaceChars = 0;

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent({ includeMarkedContent: true });
      const items = textContent?.items ?? [];

      for (const item of items) {
        if (isTextItem(item)) {
          totalNonWhitespaceChars += item.str.replace(/\s+/g, "").length;
        }
      }

      // Attempt Tier 1: Tagged PDF structure tree
      let pageTaggedBlocks: AccessibleBlock[] = [];
      if (typeof page.getStructTree === "function") {
        try {
          const structTree = await page.getStructTree();
          if (structTree) {
            const mcidMap = buildMcidTextMap(items);
            pageTaggedBlocks = extractTaggedBlocksFromTree(structTree, mcidMap);
          }
        } catch {
          pageTaggedBlocks = [];
        }
      }

      if (pageTaggedBlocks.length > 0) {
        for (const b of pageTaggedBlocks) {
          taggedBlocks.push(b);
        }
      } else {
        // Collect Tier 2 untagged blocks in case no page has structure tags
        const paras = extractUntaggedParagraphs(items);
        if (paras.length > 0) {
          if (numPages > 1) {
            untaggedBlocks.push({
              id: generateBlockId("h"),
              type: "heading",
              text: `Page ${pageNum}`,
              structure: { level: 2 },
            });
          }
          for (const text of paras) {
            untaggedBlocks.push({
              id: generateBlockId("p"),
              type: "paragraph",
              text,
            });
          }
        }
      }
    }

    // Tier 1 succeeded if tagged structure yielded semantic blocks
    if (taggedBlocks.length > 0) {
      return createAccessibleDocument(
        {
          title: docTitle,
          author: docAuthor,
          sourceType: "file",
          pdfStructure: "tagged",
          pageCount: numPages,
        },
        taggedBlocks
      );
    }

    // Tier 3: Scanned / image-only detection (< 20 non-whitespace chars/page)
    const avgCharsPerPage = totalNonWhitespaceChars / numPages;
    if (avgCharsPerPage < SCANNED_PDF_MIN_CHARS_PER_PAGE) {
      const ocrPageCap = Math.min(numPages, OCR_MAX_PAGES_PER_RUN);
      return createAccessibleDocument(
        {
          title: docTitle,
          author: docAuthor,
          sourceType: "file",
          pdfStructure: "scanned",
          pageCount: numPages,
        },
        [
          {
            id: generateBlockId("h"),
            type: "heading",
            text: docTitle,
            structure: { level: 1 },
          },
          {
            id: generateBlockId("warn"),
            type: "warning",
            text: `This ${numPages}-page PDF appears to be scanned or image-only with no embedded text layer. Select Run Offline OCR (On-Device) to extract text locally from up to ${ocrPageCap} pages.`,
            structure: { urgency: "medium" },
          },
        ]
      );
    }

    // Tier 2: Untagged text PDF
    return createAccessibleDocument(
      {
        title: docTitle,
        author: docAuthor,
        sourceType: "file",
        pdfStructure: "untagged",
        pageCount: numPages,
      },
      untaggedBlocks.length > 0
        ? untaggedBlocks
        : [
            {
              id: generateBlockId("p"),
              type: "paragraph",
              text: "No readable text blocks found in this PDF.",
            },
          ]
    );
  } catch (err) {
    throw mapPdfLoadError(err);
  } finally {
    await destroyPdfResources(loadingTask, pdf);
  }
}

/**
 * Tier 3 Execution: Render scanned PDF pages to offscreen canvases and extract
 * text 100% locally via `offlineOcrProvider` (capped at first 10 pages per run).
 */
export async function runOfflineOcrOnPdf(
  bytes: Uint8Array,
  options: {
    title: string;
    maxPages?: number;
    signal?: AbortSignal;
    onProgress?: (page: number, total: number) => void;
  }
): Promise<AccessibleDocument> {
  validatePdfBytes(bytes);
  if (options.signal?.aborted) {
    throw new DOMException("PDF Offline OCR cancelled.", "AbortError");
  }

  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  let pdf: PdfDocumentProxyLike | null = null;

  try {
    pdf = await loadingTask.promise;
    const totalPages = Math.max(1, pdf.numPages || 1);
    const limit = Math.min(totalPages, options.maxPages ?? OCR_MAX_PAGES_PER_RUN);
    const blocks: AccessibleBlock[] = [
      {
        id: generateBlockId("h"),
        type: "heading",
        text: options.title,
        structure: { level: 1 },
      },
    ];

    if (totalPages > limit) {
      blocks.push({
        id: generateBlockId("warn"),
        type: "warning",
        text: `Showing Offline OCR for the first ${limit} of ${totalPages} pages to keep processing responsive.`,
        structure: { urgency: "low" },
      });
    }

    for (let pageNum = 1; pageNum <= limit; pageNum++) {
      if (options.signal?.aborted) {
        throw new DOMException("PDF Offline OCR cancelled.", "AbortError");
      }
      options.onProgress?.(pageNum, limit);

      const page = await pdf.getPage(pageNum);
      if (!page.getViewport || !page.render) {
        throw new FileImportError("Canvas rendering is unavailable for PDF OCR.");
      }

      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new FileImportError("Could not acquire 2D canvas context for PDF OCR.");
      }

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      if (options.signal?.aborted) {
        throw new DOMException("PDF Offline OCR cancelled.", "AbortError");
      }

      const dataUrl = canvas.toDataURL("image/png");
      const { recognizeTextOffline } = await import("../ai/offlineOcrProvider");
      const ocrResult = await recognizeTextOffline(dataUrl, { signal: options.signal });

      blocks.push({
        id: generateBlockId("h"),
        type: "heading",
        text: `Page ${pageNum}`,
        structure: { level: 2 },
      });

      const paragraphs = ocrResult.text
        .split(/\n{2,}/)
        .map((p) => p.replace(/\s+/g, " ").trim())
        .filter(Boolean);

      for (const p of paragraphs) {
        blocks.push({
          id: generateBlockId("p"),
          type: "paragraph",
          text: p,
        });
      }
    }

    return createAccessibleDocument(
      {
        title: options.title,
        sourceType: "file",
        pdfStructure: "scanned",
        pageCount: totalPages,
      },
      blocks
    );
  } finally {
    await destroyPdfResources(loadingTask, pdf);
  }
}
