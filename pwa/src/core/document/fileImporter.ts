/**
 * Local File Importer → Canonical AccessibleDocument
 *
 * Parses local documents 100% client-side (zero network requests):
 * - Markdown (.md, .markdown)
 * - Plain text (.txt)
 * - HTML (.html, .htm) — sanitized with DOMPurify before parsing
 * - Word (.docx) — maps headings, paragraphs, lists, and tables
 * - EPUB (.epub) — extracts spine chapters, sanitizes HTML, builds sections
 * - PDF (.pdf) — local 3-tier PDF.js parser (Tagged, Untagged, Scanned OCR)
 * - Source code (.ts, .tsx, .js, .jsx, .py, .rs, .json, .css, etc.) — preserves indentation
 */

import DOMPurify from "dompurify";
import {
  createAccessibleDocument,
  createDocumentFromHtml,
  createDocumentFromText,
  formatSpokenMath,
  generateBlockId,
  parseCodeLines,
  parseTableStructure,
  type AccessibleBlock,
  type AccessibleDocument,
} from "./AccessibleDocument";
import type { DocumentParserInput, DocumentParserPlugin } from "../../sdk/types";
import { extractZipEntries, ZipReadError } from "./zipReader";

export const CODE_FILE_EXTENSIONS: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  rs: "rust",
  json: "json",
  css: "css",
  scss: "scss",
  sh: "bash",
  yaml: "yaml",
  yml: "yaml",
  xml: "xml",
  sql: "sql",
  c: "c",
  cpp: "cpp",
  h: "c",
  java: "java",
  go: "go",
};

export const DOCUMENT_FILE_EXTENSIONS = [
  "md",
  "markdown",
  "txt",
  "html",
  "htm",
  "docx",
  "epub",
  "pdf",
] as const;

export const SUPPORTED_FILE_EXTENSIONS: string[] = [
  ...DOCUMENT_FILE_EXTENSIONS,
  ...Object.keys(CODE_FILE_EXTENSIONS),
];

export const FILE_INPUT_ACCEPT = SUPPORTED_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(",");

export class FileImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileImportError";
  }
}

export function getFileExtension(fileName: string): string {
  const clean = fileName.trim();
  const dot = clean.lastIndexOf(".");
  if (dot <= 0 || dot === clean.length - 1) return "";
  return clean.slice(dot + 1).toLowerCase();
}

export function stripFileExtension(fileName: string): string {
  const clean = fileName.trim();
  const dot = clean.lastIndexOf(".");
  return dot > 0 ? clean.slice(0, dot) : clean || "Imported Document";
}

function sanitizeHtml(rawHtml: string): string {
  if (typeof window !== "undefined" && typeof DOMPurify?.sanitize === "function") {
    return DOMPurify.sanitize(rawHtml, {
      FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "noscript"],
      FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover", "onfocus"],
    });
  }
  // Safe fallback for non-DOM environments (e.g. Node unit tests)
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(Number.parseInt(hex, 16)));
}

/**
 * Parse Markdown into structured AccessibleDocument blocks:
 * headings, fenced code blocks, lists, tables, blockquotes, paragraphs.
 */
export function parseMarkdownToDocument(
  markdown: string,
  title: string
): AccessibleDocument {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: AccessibleBlock[] = [];
  let inferredTitle = title;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```lang
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || undefined;
      const codeBuf: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeBuf.push(lines[i] ?? "");
        i++;
      }
      if (i < lines.length) i++; // consume closing fence
      const rawCode = codeBuf.join("\n");
      const codeLines = parseCodeLines(rawCode);
      blocks.push({
        id: generateBlockId("code"),
        type: "code",
        text: rawCode,
        language: lang,
        structure: { rawCode, codeLines },
        tactileHints: {
          preferredBrailleTable: "en-ueb-g1.ctb",
          preserveIndentation: true,
        },
      });
      continue;
    }

    // Display Math ($$...$$ single-line or $$ block)
    if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length > 4) {
      const latex = trimmed.slice(2, -2).trim();
      if (latex) {
        blocks.push({
          id: generateBlockId("math"),
          type: "math",
          text: latex,
          structure: {
            latex,
            spokenMath: formatSpokenMath(latex),
          },
        });
      }
      i++;
      continue;
    }

    if (trimmed === "$$") {
      i++;
      const mathLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim() !== "$$") {
        mathLines.push(lines[i] ?? "");
        i++;
      }
      if (i < lines.length && (lines[i] ?? "").trim() === "$$") {
        i++;
      }
      const latex = mathLines.join("\n").trim();
      if (latex) {
        blocks.push({
          id: generateBlockId("math"),
          type: "math",
          text: latex,
          structure: {
            latex,
            spokenMath: formatSpokenMath(latex),
          },
        });
      }
      continue;
    }

    // ATX Heading (# .. ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = (headingMatch[1] ?? "#").length;
      const text = (headingMatch[2] ?? "").trim();
      if (level === 1 && inferredTitle === title) {
        inferredTitle = text;
      }
      blocks.push({
        id: generateBlockId("h"),
        type: "heading",
        text,
        structure: { level },
      });
      i++;
      continue;
    }

    // Markdown table: header row + separator row (| --- | --- |)
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1] ?? "")
    ) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = splitRow(line);
      i += 2; // skip header and separator
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().includes("|")) {
        rows.push(splitRow(lines[i] ?? ""));
        i++;
      }
      const tableStruct = parseTableStructure(headers, rows);
      blocks.push({
        id: generateBlockId("table"),
        type: "table",
        text: `Table with ${rows.length} rows`,
        structure: {
          headers: tableStruct.headers,
          rowHeaders: tableStruct.rowHeaders,
          rows,
          cells: tableStruct.cells,
        },
      });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i++;
      }
      const text = quoteLines.join(" ").trim();
      if (text) {
        blocks.push({
          id: generateBlockId("quote"),
          type: "quote",
          text,
        });
      }
      continue;
    }

    // Unordered or ordered list
    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? "").trim();
        const m = ordered ? cur.match(/^\d+[.)]\s+(.+)$/) : cur.match(/^[-*+]\s+(.+)$/);
        if (!m?.[1]) break;
        items.push(m[1].trim());
        i++;
      }
      blocks.push({
        id: generateBlockId("list"),
        type: "list",
        text: items.join(", "),
        structure: { ordered, items },
      });
      continue;
    }

    // Paragraph (accumulate until blank line or structural marker)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (
        !cur ||
        cur.startsWith("#") ||
        cur.startsWith("```") ||
        cur.startsWith(">") ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+[.)]\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    const text = paraLines.join(" ").trim();
    if (text) {
      blocks.push({
        id: generateBlockId("p"),
        type: "paragraph",
        text,
      });
    }
  }

  return createAccessibleDocument(
    { title: inferredTitle, sourceType: "file" },
    blocks.length > 0
      ? blocks
      : [{ id: generateBlockId("p"), type: "paragraph", text: markdown.trim() || "(Empty document)" }]
  );
}

/**
 * Parse source code files into a structured code block preserving exact indentation.
 */
export function parseCodeFileToDocument(
  source: string,
  fileName: string,
  language: string
): AccessibleDocument {
  const normalized = source.replace(/\r\n/g, "\n");
  const codeLines = parseCodeLines(normalized);
  const blocks: AccessibleBlock[] = [
    {
      id: generateBlockId("h"),
      type: "heading",
      text: `${fileName} (${language})`,
      structure: { level: 1 },
    },
    {
      id: generateBlockId("code"),
      type: "code",
      text: normalized,
      language,
      structure: {
        rawCode: normalized,
        codeLines,
      },
      tactileHints: {
        preferredBrailleTable: "en-ueb-g1.ctb",
        preserveIndentation: true,
      },
    },
  ];

  return createAccessibleDocument({ title: fileName, sourceType: "file" }, blocks);
}

function extractParagraphTextFromDocxXml(pXml: string): string {
  const withBreaks = pXml
    .replace(/<w:tab\s*\/>/gi, "\t")
    .replace(/<w:br[^>]*\/>/gi, "\n");
  const parts: string[] = [];
  const regex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(withBreaks)) !== null) {
    if (match[1] !== undefined) {
      parts.push(decodeXmlEntities(match[1]));
    }
  }
  return parts.join("").trim();
}

function detectDocxHeadingLevel(pXml: string): number | null {
  const styleMatch = pXml.match(/<w:pStyle\s+[^>]*w:val="([^"]+)"/i);
  if (!styleMatch?.[1]) return null;
  const style = styleMatch[1].toLowerCase();
  if (style === "title") return 1;
  if (style === "subtitle") return 2;
  const headingNum = style.match(/^heading\s*([1-6])$/);
  if (headingNum?.[1]) return Number.parseInt(headingNum[1], 10);
  return null;
}

/**
 * Parse `.docx` (OOXML) into AccessibleDocument preserving headings, lists, tables, and paragraphs.
 */
export async function parseDocxToDocument(
  bytes: Uint8Array,
  fallbackTitle: string
): Promise<AccessibleDocument> {
  let entries: Map<string, Uint8Array>;
  try {
    entries = await extractZipEntries(bytes);
  } catch (err) {
    throw new FileImportError(
      err instanceof ZipReadError
        ? `Could not open DOCX file: ${err.message}`
        : "Could not open DOCX file: invalid archive."
    );
  }

  const docXmlBytes = entries.get("word/document.xml");
  if (!docXmlBytes) {
    throw new FileImportError("Invalid DOCX file: missing word/document.xml.");
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const docXml = decoder.decode(docXmlBytes);

  // Extract optional title from docProps/core.xml
  let docTitle = fallbackTitle;
  const coreBytes = entries.get("docProps/core.xml");
  if (coreBytes) {
    const coreXml = decoder.decode(coreBytes);
    const titleMatch = coreXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    if (titleMatch?.[1]?.trim()) {
      docTitle = decodeXmlEntities(titleMatch[1].trim());
    }
  }

  // Extract optional ordered-list numIds from word/numbering.xml
  const orderedNumIds = new Set<string>();
  const numberingBytes = entries.get("word/numbering.xml");
  if (numberingBytes) {
    const numXml = decoder.decode(numberingBytes);
    const abstractOrdered = new Set<string>();
    const absRegex = /<w:abstractNum\s+[^>]*w:abstractNumId="([^"]+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/gi;
    let absMatch: RegExpExecArray | null;
    while ((absMatch = absRegex.exec(numXml)) !== null) {
      const absId = absMatch[1];
      const absBody = absMatch[2] ?? "";
      const fmtMatch = absBody.match(/<w:numFmt\s+[^>]*w:val="([^"]+)"/i);
      if (absId && fmtMatch?.[1] && fmtMatch[1].toLowerCase() !== "bullet") {
        abstractOrdered.add(absId);
      }
    }
    const numRegex = /<w:num\s+[^>]*w:numId="([^"]+)"[^>]*>([\s\S]*?)<\/w:num>/gi;
    let numMatch: RegExpExecArray | null;
    while ((numMatch = numRegex.exec(numXml)) !== null) {
      const numId = numMatch[1];
      const numBody = numMatch[2] ?? "";
      const refMatch = numBody.match(/<w:abstractNumId\s+[^>]*w:val="([^"]+)"/i);
      if (numId && refMatch?.[1] && abstractOrdered.has(refMatch[1])) {
        orderedNumIds.add(numId);
      }
    }
  }

  const bodyMatch = docXml.match(/<w:body[^>]*>([\s\S]*?)<\/w:body>/i);
  const bodyXml = bodyMatch?.[1] ?? docXml;

  // Walk top-level <w:tbl> and <w:p> tokens in document order
  const blocks: AccessibleBlock[] = [];
  const tokenRegex = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi;
  let pendingList: { ordered: boolean; items: string[] } | null = null;

  const flushList = () => {
    if (pendingList && pendingList.items.length > 0) {
      blocks.push({
        id: generateBlockId("list"),
        type: "list",
        text: pendingList.items.join(", "),
        structure: {
          ordered: pendingList.ordered,
          items: pendingList.items,
        },
      });
    }
    pendingList = null;
  };

  let token: RegExpExecArray | null;
  while ((token = tokenRegex.exec(bodyXml)) !== null) {
    const chunk = token[0];
    if (chunk.startsWith("<w:tbl")) {
      flushList();
      const rowMatches = chunk.match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gi) ?? [];
      const parsedRows: string[][] = [];
      for (const rowXml of rowMatches) {
        const cellMatches = rowXml.match(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/gi) ?? [];
        const cells = cellMatches.map((cellXml) => {
          const cellParas = cellXml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi) ?? [];
          return cellParas.map(extractParagraphTextFromDocxXml).filter(Boolean).join(" ").trim();
        });
        if (cells.length > 0) {
          parsedRows.push(cells);
        }
      }
      if (parsedRows.length > 0) {
        const headers = parsedRows[0] ?? [];
        const rows = parsedRows.slice(1);
        const tableStruct = parseTableStructure(headers, rows);
        blocks.push({
          id: generateBlockId("table"),
          type: "table",
          text: `Table with ${rows.length} rows`,
          structure: {
            headers: tableStruct.headers,
            rowHeaders: tableStruct.rowHeaders,
            rows,
            cells: tableStruct.cells,
          },
        });
      }
      continue;
    }

    // Paragraph <w:p>
    const text = extractParagraphTextFromDocxXml(chunk);
    if (!text) continue;

    const headingLevel = detectDocxHeadingLevel(chunk);
    if (headingLevel !== null) {
      flushList();
      if (headingLevel === 1 && docTitle === fallbackTitle) {
        docTitle = text;
      }
      blocks.push({
        id: generateBlockId("h"),
        type: "heading",
        text,
        structure: { level: headingLevel },
      });
      continue;
    }

    const isListItem = /<w:numPr\b/i.test(chunk);
    if (isListItem) {
      const numIdMatch = chunk.match(/<w:numId\s+[^>]*w:val="([^"]+)"/i);
      const ordered = Boolean(numIdMatch?.[1] && orderedNumIds.has(numIdMatch[1]));
      if (pendingList && pendingList.ordered === ordered) {
        pendingList.items.push(text);
      } else {
        flushList();
        pendingList = { ordered, items: [text] };
      }
      continue;
    }

    flushList();
    blocks.push({
      id: generateBlockId("p"),
      type: "paragraph",
      text,
    });
  }
  flushList();

  if (blocks.length === 0) {
    throw new FileImportError("DOCX file contains no readable text content.");
  }

  return createAccessibleDocument({ title: docTitle, sourceType: "file" }, blocks);
}

function resolveRelativeZipPath(baseDir: string, href: string): string {
  const cleanHref = decodeURIComponent((href.split("#")[0] ?? "").trim());
  const parts = [...baseDir.split("/").filter(Boolean), ...cleanHref.split("/").filter(Boolean)];
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === ".") continue;
    if (part === "..") {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join("/");
}

/**
 * Parse `.epub` into AccessibleDocument by reading `META-INF/container.xml`,
 * resolving the OPF manifest & spine order, sanitizing each chapter's HTML,
 * and merging structured blocks into a single document.
 */
export async function parseEpubToDocument(
  bytes: Uint8Array,
  fallbackTitle: string
): Promise<AccessibleDocument> {
  let entries: Map<string, Uint8Array>;
  try {
    entries = await extractZipEntries(bytes);
  } catch (err) {
    throw new FileImportError(
      err instanceof ZipReadError
        ? `Could not open EPUB file: ${err.message}`
        : "Could not open EPUB file: invalid archive."
    );
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const containerBytes = entries.get("META-INF/container.xml");
  if (!containerBytes) {
    throw new FileImportError("Invalid EPUB file: missing META-INF/container.xml.");
  }

  const containerXml = decoder.decode(containerBytes);
  const rootfileMatch = containerXml.match(/full-path="([^"]+)"/i);
  if (!rootfileMatch?.[1]) {
    throw new FileImportError("Invalid EPUB file: could not locate OPF package path.");
  }

  const opfPath = rootfileMatch[1].replace(/^\//, "");
  const opfBytes = entries.get(opfPath);
  if (!opfBytes) {
    throw new FileImportError(`Invalid EPUB file: missing package file (${opfPath}).`);
  }

  const opfXml = decoder.decode(opfBytes);
  const opfDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/")) : "";

  const titleMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
  const authorMatch = opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
  const langMatch = opfXml.match(/<dc:language[^>]*>([\s\S]*?)<\/dc:language>/i);

  const title = titleMatch?.[1]?.trim() ? decodeXmlEntities(titleMatch[1].trim()) : fallbackTitle;
  const author = authorMatch?.[1]?.trim() ? decodeXmlEntities(authorMatch[1].trim()) : undefined;
  const language = langMatch?.[1]?.trim() ? decodeXmlEntities(langMatch[1].trim()) : undefined;

  // Build manifest map: id -> href
  const manifest = new Map<string, string>();
  const itemRegex = /<item\b([^>]+?)\/?\s*>/gi;
  let itemMatch: RegExpExecArray | null;
  while ((itemMatch = itemRegex.exec(opfXml)) !== null) {
    const attrs = itemMatch[1] ?? "";
    const idMatch = attrs.match(/\bid="([^"]+)"/i);
    const hrefMatch = attrs.match(/\bhref="([^"]+)"/i);
    if (idMatch?.[1] && hrefMatch?.[1]) {
      manifest.set(idMatch[1], hrefMatch[1]);
    }
  }

  // Read spine order
  const spineIds: string[] = [];
  const itemrefRegex = /<itemref\b[^>]*\bidref="([^"]+)"/gi;
  let refMatch: RegExpExecArray | null;
  while ((refMatch = itemrefRegex.exec(opfXml)) !== null) {
    if (refMatch[1]) {
      spineIds.push(refMatch[1]);
    }
  }

  if (spineIds.length === 0) {
    throw new FileImportError("Invalid EPUB file: spine contains no chapters.");
  }

  const allBlocks: AccessibleBlock[] = [];

  for (const idref of spineIds) {
    const href = manifest.get(idref);
    if (!href) continue;
    const chapterPath = resolveRelativeZipPath(opfDir, href);
    const chapterBytes = entries.get(chapterPath);
    if (!chapterBytes) continue;

    const rawHtml = decoder.decode(chapterBytes);
    const cleanHtml = sanitizeHtml(rawHtml);
    const chapterDoc = createDocumentFromHtml(cleanHtml, {
      title,
      sourceType: "file",
    });

    for (const block of chapterDoc.blocks) {
      allBlocks.push(block);
    }
  }

  if (allBlocks.length === 0) {
    throw new FileImportError("EPUB file contains no readable chapters.");
  }

  return createAccessibleDocument(
    {
      title,
      author,
      language,
      sourceType: "file",
    },
    allBlocks
  );
}

/**
 * Check registered SDK DocumentParserPlugins via dynamic import so main entry
 * stays lean. Custom/specialized plugins run before the generic high-stakes
 * fallback, and any plugin error falls back cleanly to built-in parsing.
 */
async function tryRunDocumentParserPlugins(
  text: string,
  fileName: string,
  ext: string,
  title: string
): Promise<AccessibleDocument | null> {
  if (ext !== "txt" && ext !== "md" && ext !== "markdown") {
    return null;
  }

  try {
    const { pluginRegistry } = await import("../../sdk/pluginRegistry");
    const parsers = pluginRegistry.listPlugins("document_parser") as DocumentParserPlugin[];
    if (parsers.length === 0) return null;

    const normalizedExt = ext === "markdown" ? "md" : ext;
    const dotExt = `.${normalizedExt}`;
    const matching = parsers.filter((plugin) => {
      const exts = plugin.supportedExtensions;
      if (!exts || exts.length === 0) return true;
      return exts.some((e) => {
        const lower = e.toLowerCase();
        return lower === "*" || lower === dotExt || (ext === "markdown" && lower === ".markdown");
      });
    });

    const customPlugins = matching.filter(
      (p) => !p.builtin && p.id !== "builtin.high-stakes-clinical-parser"
    );
    const specializedBuiltins = matching.filter(
      (p) => p.builtin && p.id !== "builtin.high-stakes-clinical-parser"
    );
    const genericClinical =
      ext === "txt"
        ? matching.filter((p) => p.id === "builtin.high-stakes-clinical-parser")
        : [];

    const orderedCandidates = [
      ...customPlugins,
      ...specializedBuiltins,
      ...genericClinical,
    ];

    const input: DocumentParserInput = {
      text,
      fileName,
      extension: `.${ext}`,
      title,
    };

    for (const plugin of orderedCandidates) {
      let canParse = false;
      try {
        canParse = Boolean(plugin.canParse(input));
      } catch {
        continue;
      }
      if (!canParse) continue;

      const result = await pluginRegistry.runDocumentParser(plugin.id, input);
      if (!result.ok || !result.data || !Array.isArray(result.data.blocks) || result.data.blocks.length === 0) {
        continue;
      }

      // Only accept the generic clinical parser when it actually extracted high-stakes highlights
      if (
        plugin.id === "builtin.high-stakes-clinical-parser" &&
        !result.data.blocks.some((b) => b.metadata?.highStakesHighlights === true)
      ) {
        continue;
      }

      return {
        ...result.data,
        metadata: {
          ...result.data.metadata,
          title: result.data.metadata.title || title,
          sourceType: "file",
          parserPluginId: plugin.id,
          parserPluginName: plugin.name,
        },
      };
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Parse a local file buffer into an AccessibleDocument based on its filename extension.
 */
export async function parseFileBuffer(
  fileName: string,
  buffer: ArrayBuffer
): Promise<AccessibleDocument> {
  if (!fileName || !fileName.trim()) {
    throw new FileImportError("File has no name.");
  }
  if (!buffer || buffer.byteLength === 0) {
    throw new FileImportError(`"${fileName}" is empty and cannot be imported.`);
  }

  const ext = getFileExtension(fileName);
  const title = stripFileExtension(fileName);

  if (!ext || !SUPPORTED_FILE_EXTENSIONS.includes(ext)) {
    throw new FileImportError(
      `Unsupported file type "${ext ? `.${ext}` : "unknown"}". Supported formats: .md, .txt, .html, .docx, .epub, .pdf, and common source code files.`
    );
  }

  const bytes = new Uint8Array(buffer);

  if (ext === "pdf") {
    const { parsePdfToDocument } = await import("./pdfImporter");
    return parsePdfToDocument(bytes, title);
  }

  if (ext === "docx") {
    return parseDocxToDocument(bytes, title);
  }

  if (ext === "epub") {
    return parseEpubToDocument(bytes, title);
  }

  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (!text.trim()) {
    throw new FileImportError(`"${fileName}" contains no readable text.`);
  }

  if (ext === "txt" || ext === "md" || ext === "markdown") {
    const pluginDoc = await tryRunDocumentParserPlugins(text, fileName, ext, title);
    if (pluginDoc) {
      return pluginDoc;
    }
  }

  if (ext === "md" || ext === "markdown") {
    return parseMarkdownToDocument(text, title);
  }

  if (ext === "html" || ext === "htm") {
    const safeHtml = sanitizeHtml(text);
    const doc = createDocumentFromHtml(safeHtml, {
      title,
      sourceType: "file",
    });
    return doc;
  }

  if (ext === "txt") {
    return createDocumentFromText(text, {
      title,
      sourceType: "file",
    });
  }

  const codeLang = CODE_FILE_EXTENSIONS[ext];
  if (codeLang) {
    return parseCodeFileToDocument(text, fileName, codeLang);
  }

  throw new FileImportError(`Unsupported file type ".${ext}".`);
}

export async function importLocalFile(
  file: Pick<File, "name" | "arrayBuffer">
): Promise<AccessibleDocument> {
  const buffer = await file.arrayBuffer();
  return parseFileBuffer(file.name, buffer);
}
