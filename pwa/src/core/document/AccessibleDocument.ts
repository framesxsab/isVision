/**
 * AccessibleDocument — Canonical Intermediate Representation
 *
 * Implements Articles 4, 5, 11, and 30 of the isVision Production Engineering
 * Master Instructions:
 * - Preserves document semantics (headings, code, math, tables, lists, warnings)
 *   without flattening into plain text strings prematurely.
 * - Bridges input adapters (Reader, Vision, Clipboard, File, Bridge) to output
 *   renderers (Speech, Braille, Tactile Frames, BRLTTY).
 * - Versioned protocol (version: "1.0") with backward-compatible adapters.
 */

export type AccessibleBlockType =
  | "heading"
  | "paragraph"
  | "list"
  | "code"
  | "math"
  | "table"
  | "image_description"
  | "warning"
  | "spatial_region"
  | "quote"
  | "terminal_output";

export type ReaderVerbosity = "concise" | "standard" | "detailed";
export type CodeSpeechMode = "natural" | "detailed";

export interface AccessibleTableCell {
  text: string;
  rowIndex: number;
  colIndex: number;
  header?: string;
  rowHeader?: string;
}

export interface AccessibleCodeLine {
  line: number;
  indentation: number;
  text: string;
}

export interface AccessibleBlockStructure {
  level?: number;
  items?: string[];
  ordered?: boolean;
  caption?: string;
  headers?: string[];
  rowHeaders?: string[];
  rows?: string[][];
  cells?: AccessibleTableCell[][];
  rawCode?: string;
  codeLines?: AccessibleCodeLine[];
  indentationLevel?: number;
  latex?: string;
  mathml?: string;
  mathMode?: "inline" | "block";
  spokenMath?: string;
  links?: Array<{ text: string; href: string }>;
  urgency?: "low" | "medium" | "high" | "critical";
  coordinates?: { x: number; y: number; width?: number; height?: number };
  [key: string]: unknown;
}

export interface AccessibleTactileHints {
  preferredBrailleTable?: string;
  preserveIndentation?: boolean;
  pinMatrix?: boolean;
  dimensions?: { width: number; height: number };
}

export interface AccessibleBlock {
  id: string;
  type: AccessibleBlockType;
  text: string;
  language?: string;
  source?: string;
  structure?: AccessibleBlockStructure;
  metadata?: Record<string, unknown>;
  tactileHints?: AccessibleTactileHints;
  confidence?: number;
}

export interface AccessibleDocumentMetadata {
  title?: string;
  sourceUrl?: string;
  author?: string;
  language?: string;
  createdAt: number;
  sourceType: "reader" | "vision" | "clipboard" | "file" | "manual" | "bridge";
  pdfStructure?: "tagged" | "untagged" | "scanned";
  pageCount?: number;
  parserPluginId?: string;
  parserPluginName?: string;
}

export interface AccessibleDocument {
  version: "1.0";
  metadata: AccessibleDocumentMetadata;
  blocks: AccessibleBlock[];
}

/** Generate unique block IDs */
let blockIdCounter = 0;
export function generateBlockId(prefix = "block"): string {
  blockIdCounter = (blockIdCounter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${blockIdCounter.toString(36)}`;
}

/** Create a structured AccessibleDocument */
export function createAccessibleDocument(
  metadata: Partial<AccessibleDocumentMetadata> & { sourceType: AccessibleDocumentMetadata["sourceType"] },
  blocks: AccessibleBlock[]
): AccessibleDocument {
  return {
    version: "1.0",
    metadata: {
      createdAt: Date.now(),
      ...metadata,
    },
    blocks,
  };
}

import { mathNodeToSpeech, parseMathExpression } from "./mathAst";

/**
 * Deterministic math speech formatter for MathML, LaTeX, and basic expressions.
 * Powered by the zero-dependency recursive-descent AST in `./mathAst`.
 */
export function formatSpokenMath(input: string): string {
  if (!input || typeof input !== "string") return "";
  return mathNodeToSpeech(parseMathExpression(input));
}

/**
 * Parses raw code into lines with 1-based line numbers and indentation levels.
 */
export function parseCodeLines(rawCode: string): AccessibleCodeLine[] {
  const lines = rawCode.split(/\r?\n/);
  return lines.map((line, idx) => {
    const match = line.match(/^(\s*)/);
    const leadingWhitespace = match ? match[1]! : "";
    let spaceCount = 0;
    for (const ch of leadingWhitespace) {
      if (ch === "\t") spaceCount += 4;
      else if (ch === " ") spaceCount += 1;
    }
    const indentation = Math.floor(spaceCount / 4);
    return {
      line: idx + 1,
      indentation,
      text: line.trim(),
    };
  });
}

/**
 * Speaks a single line of code with natural or detailed syntax mode.
 */
export function formatSpokenCodeLine(
  line: AccessibleCodeLine,
  mode: CodeSpeechMode = "natural",
  verbosity: ReaderVerbosity = "standard"
): string {
  let content = line.text;
  if (!content) return "blank line";

  if (mode === "detailed") {
    content = content
      .replace(/===/g, " strictly equals ")
      .replace(/==/g, " double equals ")
      .replace(/!=/g, " not equals ")
      .replace(/<=/g, " less than or equals ")
      .replace(/>=/g, " greater than or equals ")
      .replace(/=>/g, " arrow ")
      .replace(/&&/g, " and and ")
      .replace(/\|\|/g, " or or ")
      .replace(/\+\+/g, " plus plus ")
      .replace(/--/g, " minus minus ")
      .replace(/\(/g, ", open parenthesis, ")
      .replace(/\)/g, ", close parenthesis, ")
      .replace(/\{/g, ", open brace, ")
      .replace(/\}/g, ", close brace, ")
      .replace(/\[/g, ", open bracket, ")
      .replace(/\]/g, ", close bracket, ")
      .replace(/;/g, ", semicolon, ")
      .replace(/:/g, ", colon, ")
      .replace(/,/g, ", comma, ")
      .replace(/\./g, " dot ")
      .replace(/=/g, " equals ")
      .replace(/\s+/g, " ")
      .trim();
  } else {
    content = content
      .replace(/\s*=>\s*/g, " arrow ")
      .replace(/===/g, " equals ")
      .replace(/==/g, " equals ")
      .replace(/!=/g, " does not equal ")
      .replace(/;/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  const indentPrefix =
    line.indentation > 0
      ? verbosity === "detailed"
        ? `line ${line.line}, indent level ${line.indentation}: `
        : `indent level ${line.indentation}: `
      : verbosity === "detailed"
      ? `line ${line.line}: `
      : "";

  return `${indentPrefix}${content}`.trim();
}

/**
 * Builds table cells matrix with header and rowHeader associations.
 */
export function parseTableStructure(
  headers: string[] = [],
  rows: string[][] = [],
  caption?: string
): {
  headers: string[];
  rowHeaders: string[];
  cells: AccessibleTableCell[][];
  caption?: string;
} {
  const rowHeaders: string[] = [];
  const cells: AccessibleTableCell[][] = [];

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    const rowHeaderCandidate = headers.length > 1 && row.length > 1 ? row[0] : undefined;
    if (rowHeaderCandidate) {
      rowHeaders.push(rowHeaderCandidate);
    }
    const rowCells: AccessibleTableCell[] = [];
    for (let c = 0; c < row.length; c++) {
      const header = headers[c] || `Column ${c + 1}`;
      rowCells.push({
        text: row[c] ?? "",
        rowIndex: r,
        colIndex: c,
        header,
        rowHeader: rowHeaderCandidate && c > 0 ? rowHeaderCandidate : undefined,
      });
    }
    cells.push(rowCells);
  }

  return {
    headers,
    rowHeaders,
    cells,
    caption,
  };
}

/**
 * Formats a table cell for spoken reading.
 */
export function formatSpokenTableCell(
  cell: AccessibleTableCell,
  totalRows: number,
  totalCols: number,
  verbosity: ReaderVerbosity = "standard"
): string {
  if (verbosity === "concise") {
    return cell.text;
  }
  if (verbosity === "standard") {
    const headerPrefix = cell.header ? `${cell.header}: ` : "";
    return `${headerPrefix}${cell.text}`;
  }
  const colPart = cell.header ? `Column ${cell.header}, ` : `Column ${cell.colIndex + 1}, `;
  const rowPart = cell.rowHeader ? `row ${cell.rowHeader}: ` : `row ${cell.rowIndex + 1}: `;
  const coordPart = ` (row ${cell.rowIndex + 1} of ${totalRows}, column ${cell.colIndex + 1} of ${totalCols})`;
  return `${colPart}${rowPart}${cell.text}${coordPart}`;
}

/**
 * Render a single AccessibleBlock into linear spoken text based on verbosity policy.
 */
export function blockToSpokenText(
  block: AccessibleBlock,
  options?: {
    verbosity?: ReaderVerbosity;
    codeSpeechMode?: CodeSpeechMode;
  }
): string {
  const verbosity = options?.verbosity ?? "standard";
  const codeMode = options?.codeSpeechMode ?? "natural";

  switch (block.type) {
    case "heading": {
      const level = block.structure?.level ?? 1;
      if (verbosity === "concise") return block.text;
      if (verbosity === "detailed") return `Heading level ${level}: ${block.text}`;
      return `Heading ${level}: ${block.text}`;
    }
    case "list": {
      const items = block.structure?.items ?? [block.text];
      const kind = block.structure?.ordered ? "Numbered list" : "List";
      if (verbosity === "concise") {
        return items.join("; ");
      }
      return `${kind} with ${items.length} items: ` + items.map((item, i) => `${i + 1}. ${item}`).join("; ");
    }
    case "table": {
      const headers = block.structure?.headers ?? [];
      const rows = block.structure?.rows ?? [];
      let tableSpoken: string;
      if (block.structure?.caption) {
        tableSpoken = `Table: ${block.structure.caption}. ${rows.length} rows, ${headers.length || (rows[0] ? rows[0].length : 0)} columns.`;
      } else {
        tableSpoken = `Table with ${rows.length} rows.`;
      }
      if (headers.length > 0) {
        tableSpoken += ` Columns: ${headers.join(", ")}.`;
      }
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r]!;
        tableSpoken += ` Row ${r + 1}: ${row.join(", ")}.`;
      }
      return tableSpoken;
    }
    case "code": {
      const lang = block.language ? ` (${block.language})` : "";
      const raw = block.structure?.rawCode ?? block.text;
      const lines = block.structure?.codeLines ?? parseCodeLines(raw);
      if (verbosity === "concise") {
        return lines.map((l) => formatSpokenCodeLine(l, codeMode, "concise")).join(". ");
      }
      const header = `Code block${lang} with ${lines.length} lines:`;
      const spokenLines = lines.map((l) => formatSpokenCodeLine(l, codeMode, verbosity)).join(". ");
      return `${header} ${spokenLines}`;
    }
    case "terminal_output": {
      return `Terminal output:\n${block.text}`;
    }
    case "math": {
      const spoken = block.structure?.spokenMath || formatSpokenMath(block.structure?.latex || block.text);
      if (verbosity === "concise") return spoken;
      return `Math expression: ${spoken}`;
    }
    case "warning": {
      return `Warning: ${block.text}`;
    }
    case "quote": {
      return `Quote: "${block.text}"`;
    }
    case "image_description": {
      return `Image description: ${block.text}`;
    }
    case "paragraph":
    case "spatial_region":
    default: {
      return block.text;
    }
  }
}

/**
 * Render an AccessibleDocument into linear spoken text for screen readers or
 * speech synthesis.
 */
export function documentToSpokenText(
  doc: AccessibleDocument,
  options?: {
    verbosity?: ReaderVerbosity;
    codeSpeechMode?: CodeSpeechMode;
  }
): string {
  const parts: string[] = [];

  // 1. Warnings / urgent hazards spoken first
  const warnings = doc.blocks.filter((b) => b.type === "warning");
  for (const w of warnings) {
    parts.push(blockToSpokenText(w, options));
  }

  // 2. Remaining blocks in document order
  const nonWarnings = doc.blocks.filter((b) => b.type !== "warning");
  for (const block of nonWarnings) {
    parts.push(blockToSpokenText(block, options));
  }

  return parts.filter(Boolean).join("\n\n");
}

/**
 * Render an AccessibleDocument into tactile output format.
 *
 * Checks if code, math, or terminal output is present and automatically
 * recommends Grade 1 Computer Braille so identifiers, punctuation, and
 * indentation are preserved.
 */
export function documentToTactileText(doc: AccessibleDocument): {
  text: string;
  recommendedMode: "g1" | "g2";
  hasCodeOrMath: boolean;
  isMathExperimental?: boolean;
} {
  const parts: string[] = [];
  let hasCodeOrMath = false;
  let hasMath = false;

  for (const block of doc.blocks) {
    if (
      block.type === "code" ||
      block.type === "math" ||
      block.type === "terminal_output"
    ) {
      hasCodeOrMath = true;
    }
    if (block.type === "math") {
      hasMath = true;
    }

    if (block.type === "code") {
      const code = block.structure?.rawCode ?? block.text;
      parts.push(code);
    } else if (block.type === "terminal_output") {
      parts.push(block.text);
    } else if (block.type === "math") {
      const mathContent = block.structure?.latex || block.text;
      parts.push(mathContent);
    } else if (block.type === "table" && block.structure?.rows) {
      const caption = block.structure.caption ? `Table: ${block.structure.caption}` : "Table";
      parts.push(caption);
      const headers = block.structure.headers;
      if (headers && headers.length > 0) {
        parts.push(headers.join(" | "));
        parts.push("-".repeat(Math.min(80, headers.join(" | ").length)));
      }
      for (let r = 0; r < block.structure.rows.length; r++) {
        const row = block.structure.rows[r]!;
        parts.push(row.join(" | "));
      }
    } else {
      parts.push(block.text);
    }
  }

  return {
    text: parts.join("\n\n"),
    recommendedMode: hasCodeOrMath ? "g1" : "g2",
    hasCodeOrMath,
    isMathExperimental: hasMath,
  };
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Render an AccessibleDocument into clean, semantic HTML suitable for Reader.
 * Preserves headings, lists, tables, code blocks, math, and alerts.
 */
export function documentToHtml(doc: AccessibleDocument): string {
  const parts: string[] = [];

  for (const block of doc.blocks) {
    switch (block.type) {
      case "warning": {
        parts.push(
          `<div role="alert" class="accessible-warning p-3 my-2 border-l-4 border-amber-500 bg-amber-950/40 text-amber-200"><p><strong>Warning:</strong> ${escapeHtml(
            block.text
          )}</p></div>`
        );
        break;
      }
      case "heading": {
        const level = Math.min(6, Math.max(1, block.structure?.level ?? 2));
        parts.push(`<h${level}>${escapeHtml(block.text)}</h${level}>`);
        break;
      }
      case "list": {
        const tag = block.structure?.ordered ? "ol" : "ul";
        const items = block.structure?.items ?? [block.text];
        const liHtml = items.map((it) => `<li>${escapeHtml(it)}</li>`).join("");
        parts.push(`<${tag}>${liHtml}</${tag}>`);
        break;
      }
      case "table": {
        const headers = block.structure?.headers ?? [];
        const rows = block.structure?.rows ?? [];
        const caption = block.structure?.caption ? `<caption>${escapeHtml(block.structure.caption)}</caption>` : "";
        let tableHtml = `<table class="accessible-table">${caption}`;
        if (headers.length > 0) {
          tableHtml += `<thead><tr>${headers.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join("")}</tr></thead>`;
        }
        if (rows.length > 0) {
          tableHtml += `<tbody>${rows
            .map((r) => `<tr>${r.map((c, cIdx) => (cIdx === 0 && block.structure?.rowHeaders ? `<th scope="row">${escapeHtml(c)}</th>` : `<td>${escapeHtml(c)}</td>`)).join("")}</tr>`)
            .join("")}</tbody>`;
        }
        tableHtml += `</table>`;
        parts.push(tableHtml);
        break;
      }
      case "terminal_output": {
        const rawCode = block.structure?.rawCode ?? block.text;
        parts.push(`<pre class="terminal bg-black text-emerald-400 p-3 rounded font-mono text-sm"><samp>${escapeHtml(rawCode)}</samp></pre>`);
        break;
      }
      case "code": {
        const lang = block.language ? ` class="language-${escapeHtml(block.language)}"` : "";
        const rawCode = block.structure?.rawCode ?? block.text;
        parts.push(`<pre><code${lang}>${escapeHtml(rawCode)}</code></pre>`);
        break;
      }
      case "math": {
        const latex = block.structure?.latex ? ` data-latex="${escapeHtml(block.structure.latex)}"` : "";
        const spoken = block.structure?.spokenMath || formatSpokenMath(block.structure?.latex || block.text);
        parts.push(`<div role="math"${latex} aria-label="${escapeHtml(spoken)}">${escapeHtml(block.text)}</div>`);
        break;
      }
      case "quote": {
        parts.push(`<blockquote><p>${escapeHtml(block.text)}</p></blockquote>`);
        break;
      }
      case "image_description": {
        parts.push(`<p class="image-description"><em>[Visual Description]</em> ${escapeHtml(block.text)}</p>`);
        break;
      }
      case "paragraph":
      case "spatial_region":
      default: {
        parts.push(`<p>${escapeHtml(block.text)}</p>`);
        break;
      }
    }
  }

  return parts.join("\n");
}

/**
 * Parse HTML content into a structured AccessibleDocument.
 * Extracts headings, paragraphs, lists, code blocks, tables, and blockquotes
 * without discarding hierarchical structure.
 */
export function createDocumentFromHtml(
  html: string,
  options?: {
    baseUrl?: string;
    title?: string;
    sourceType?: AccessibleDocumentMetadata["sourceType"];
  }
): AccessibleDocument {
  if (typeof DOMParser === "undefined") {
    return createDocumentFromHtmlFallback(html, options);
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");

  const title =
    options?.title ??
    doc.querySelector("h1")?.textContent?.trim() ??
    doc.querySelector("title")?.textContent?.trim() ??
    "Untitled Document";

  const root =
    doc.querySelector("article") ??
    doc.querySelector("[role='main']") ??
    doc.querySelector("main") ??
    doc.body;

  const blocks: AccessibleBlock[] = [];

  // Traverse direct children or semantic containers of the root
  const elements = root.querySelectorAll(
    "h1, h2, h3, h4, h5, h6, p, pre, code:not(pre code), ul, ol, table, blockquote, math, [role='math']"
  );

  const processedNodes = new Set<Element>();

  elements.forEach((el) => {
    // If element is already processed or inside a pre/table that handles it, skip
    if (processedNodes.has(el)) return;
    if (el.tagName.toLowerCase() === "code" && el.closest("pre")) return;
    if (el.tagName.toLowerCase() === "tr" || el.tagName.toLowerCase() === "td" || el.tagName.toLowerCase() === "th") {
      if (el.closest("table")) return;
    }

    const tagName = el.tagName.toLowerCase();

    if (/^h[1-6]$/.test(tagName)) {
      const level = parseInt(tagName[1]!, 10);
      const text = el.textContent?.trim() ?? "";
      if (text) {
        blocks.push({
          id: generateBlockId("heading"),
          type: "heading",
          text,
          structure: { level },
        });
      }
      processedNodes.add(el);
    } else if (tagName === "p") {
      const text = el.textContent?.trim() ?? "";
      if (text) {
        blocks.push({
          id: generateBlockId("p"),
          type: "paragraph",
          text,
        });
      }
      processedNodes.add(el);
    } else if (tagName === "pre" || tagName === "samp") {
      const codeEl = el.querySelector("code");
      const rawCode = (codeEl ? codeEl.textContent : el.textContent) ?? "";
      let language = "";
      const classAttr = (codeEl ? codeEl.className : el.className) ?? "";
      const match = classAttr.match(/language-(\w+)/i);
      if (match) language = match[1]!.toLowerCase();

      const isTerminal =
        tagName === "samp" ||
        /terminal|console|shell|bash|sh/i.test(language) ||
        el.classList.contains("terminal") ||
        (codeEl && codeEl.classList.contains("terminal"));

      const codeLines = parseCodeLines(rawCode);

      if (rawCode.trim()) {
        blocks.push({
          id: generateBlockId(isTerminal ? "terminal" : "code"),
          type: isTerminal ? "terminal_output" : "code",
          text: rawCode,
          language: language || undefined,
          structure: {
            rawCode,
            codeLines,
          },
          tactileHints: {
            preferredBrailleTable: "en-ueb-g1.ctb",
            preserveIndentation: true,
          },
        });
      }
      processedNodes.add(el);
    } else if (tagName === "ul" || tagName === "ol") {
      const isOrdered = tagName === "ol";
      const items: string[] = [];
      el.querySelectorAll("li").forEach((li) => {
        const itemText = li.textContent?.trim();
        if (itemText) items.push(itemText);
      });

      if (items.length > 0) {
        blocks.push({
          id: generateBlockId("list"),
          type: "list",
          text: items.join(", "),
          structure: {
            ordered: isOrdered,
            items,
          },
        });
      }
      processedNodes.add(el);
    } else if (tagName === "table") {
      const caption = el.querySelector("caption")?.textContent?.trim();
      const headers: string[] = [];
      const theadThs = el.querySelectorAll("thead th");
      if (theadThs.length > 0) {
        theadThs.forEach((th) => headers.push(th.textContent?.trim() ?? ""));
      } else {
        const firstTr = el.querySelector("tr");
        if (firstTr) {
          firstTr.querySelectorAll("th, td").forEach((cell) => {
            headers.push(cell.textContent?.trim() ?? "");
          });
        }
      }

      const rows: string[][] = [];
      const tbodyRows = el.querySelectorAll("tbody tr");
      const trElements =
        tbodyRows.length > 0
          ? tbodyRows
          : el.querySelectorAll("tr:not(:first-child)");
      trElements.forEach((tr) => {
        const cells: string[] = [];
        tr.querySelectorAll("td, th").forEach((td) => {
          cells.push(td.textContent?.trim() ?? "");
        });
        if (cells.length > 0) rows.push(cells);
      });

      if (rows.length > 0 || headers.length > 0) {
        const tableStruct = parseTableStructure(headers, rows, caption);
        blocks.push({
          id: generateBlockId("table"),
          type: "table",
          text: caption ? `Table: ${caption}` : `Table with ${rows.length} rows`,
          structure: {
            caption,
            headers: tableStruct.headers,
            rowHeaders: tableStruct.rowHeaders,
            rows,
            cells: tableStruct.cells,
          },
        });
      }
      processedNodes.add(el);
    } else if (tagName === "blockquote") {
      const text = el.textContent?.trim() ?? "";
      if (text) {
        blocks.push({
          id: generateBlockId("quote"),
          type: "quote",
          text,
        });
      }
      processedNodes.add(el);
    } else if (tagName === "math" || el.getAttribute("role") === "math") {
      const mathText = el.textContent?.trim() ?? "";
      const latex = el.getAttribute("data-latex") ?? undefined;
      const spokenMath = formatSpokenMath(latex || el.outerHTML || mathText);
      if (mathText || latex) {
        blocks.push({
          id: generateBlockId("math"),
          type: "math",
          text: mathText || latex || "math expression",
          structure: {
            latex,
            mathml: el.outerHTML,
            spokenMath,
          },
          tactileHints: {
            preferredBrailleTable: "en-ueb-g1.ctb",
          },
        });
      }
      processedNodes.add(el);
    }
  });

  // Fallback: If no semantic blocks matched, take text paragraphs
  if (blocks.length === 0) {
    const text = root.textContent?.trim() ?? "";
    if (text) {
      blocks.push({
        id: generateBlockId("p"),
        type: "paragraph",
        text,
      });
    }
  }

  return createAccessibleDocument(
    {
      title,
      sourceUrl: options?.baseUrl,
      sourceType: options?.sourceType ?? "reader",
    },
    blocks
  );
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, "").trim();
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

interface RankedMatch {
  index: number;
  block: AccessibleBlock;
}

/**
 * Fallback HTML parser using regex tokenization for headless / test / Node environments
 * where DOMParser is not available.
 */
export function createDocumentFromHtmlFallback(
  html: string,
  options?: {
    baseUrl?: string;
    title?: string;
    sourceType?: AccessibleDocumentMetadata["sourceType"];
  }
): AccessibleDocument {
  const ranked: RankedMatch[] = [];

  // Title extraction
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = options?.title ?? (titleMatch ? decodeHtmlEntities(stripTags(titleMatch[1]!)) : "Untitled Document");

  // 1. Headings: h1 to h6
  const headingRegex = /<(h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = headingRegex.exec(html)) !== null) {
    const level = parseInt(m[1]![1]!, 10);
    const text = decodeHtmlEntities(stripTags(m[2]!));
    if (text) {
      ranked.push({
        index: m.index,
        block: {
          id: generateBlockId("heading"),
          type: "heading",
          text,
          structure: { level },
        },
      });
    }
  }

  // 2. Pre / Code blocks
  const preRegex = /<pre[^>]*>(?:<code(?:\s+class="[^"]*language-(\w+)[^"]*")?[^>]*>)?([\s\S]*?)(?:<\/code>)?<\/pre>/gi;
  while ((m = preRegex.exec(html)) !== null) {
    const language = m[1] ? m[1].toLowerCase() : undefined;
    const isTerminal =
      /terminal|console|shell|bash|sh/i.test(language ?? "") ||
      /class="[^"]*terminal/i.test(m[0]);
    const rawCode = decodeHtmlEntities(stripTags(m[2]!));
    const codeLines = parseCodeLines(rawCode);
    if (rawCode.trim()) {
      ranked.push({
        index: m.index,
        block: {
          id: generateBlockId(isTerminal ? "terminal" : "code"),
          type: isTerminal ? "terminal_output" : "code",
          text: rawCode,
          language,
          structure: { rawCode, codeLines },
          tactileHints: {
            preferredBrailleTable: "en-ueb-g1.ctb",
            preserveIndentation: true,
          },
        },
      });
    }
  }

  // 3. Paragraphs (ignoring those inside table/pre)
  const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  while ((m = pRegex.exec(html)) !== null) {
    const text = decodeHtmlEntities(stripTags(m[1]!));
    if (text) {
      ranked.push({
        index: m.index,
        block: {
          id: generateBlockId("p"),
          type: "paragraph",
          text,
        },
      });
    }
  }

  // 4. Lists: ul and ol
  const listRegex = /<(ul|ol)[^>]*>([\s\S]*?)<\/\1>/gi;
  while ((m = listRegex.exec(html)) !== null) {
    const isOrdered = m[1]!.toLowerCase() === "ol";
    const items: string[] = [];
    const liRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let liMatch: RegExpExecArray | null;
    while ((liMatch = liRegex.exec(m[2]!)) !== null) {
      const itemText = decodeHtmlEntities(stripTags(liMatch[1]!));
      if (itemText) items.push(itemText);
    }
    if (items.length > 0) {
      ranked.push({
        index: m.index,
        block: {
          id: generateBlockId("list"),
          type: "list",
          text: items.join(", "),
          structure: { ordered: isOrdered, items },
        },
      });
    }
  }

  // 5. Tables
  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  while ((m = tableRegex.exec(html)) !== null) {
    const captionMatch = m[1]!.match(/<caption[^>]*>([\s\S]*?)<\/caption>/i);
    const caption = captionMatch ? decodeHtmlEntities(stripTags(captionMatch[1]!)) : undefined;

    const tableHtml = m[1]!;
    const headers: string[] = [];
    const theadMatch = tableHtml.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
    if (theadMatch) {
      const thRegex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
      let thMatch: RegExpExecArray | null;
      while ((thMatch = thRegex.exec(theadMatch[1]!)) !== null) {
        headers.push(decodeHtmlEntities(stripTags(thMatch[1]!)));
      }
    }

    const rows: string[][] = [];
    const tbodyMatch = tableHtml.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const bodyContent = tbodyMatch ? tbodyMatch[1]! : tableHtml;

    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    let isFirstRow = true;
    while ((trMatch = trRegex.exec(bodyContent)) !== null) {
      if (headers.length === 0 && isFirstRow && !tbodyMatch && /<th/i.test(trMatch[1]!)) {
        const thRegex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
        let thM: RegExpExecArray | null;
        while ((thM = thRegex.exec(trMatch[1]!)) !== null) {
          headers.push(decodeHtmlEntities(stripTags(thM[1]!)));
        }
        isFirstRow = false;
        continue;
      }
      isFirstRow = false;

      const cells: string[] = [];
      const cellRegex = /<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(trMatch[1]!)) !== null) {
        cells.push(decodeHtmlEntities(stripTags(cellMatch[1]!)));
      }
      if (cells.length > 0) rows.push(cells);
    }

    if (headers.length > 0 || rows.length > 0) {
      const tableStruct = parseTableStructure(headers, rows, caption);
      ranked.push({
        index: m.index,
        block: {
          id: generateBlockId("table"),
          type: "table",
          text: caption ? `Table: ${caption}` : `Table with ${rows.length} rows`,
          structure: {
            caption,
            headers: tableStruct.headers,
            rowHeaders: tableStruct.rowHeaders,
            rows,
            cells: tableStruct.cells,
          },
        },
      });
    }
  }

  // 6. Blockquotes
  const quoteRegex = /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi;
  while ((m = quoteRegex.exec(html)) !== null) {
    const text = decodeHtmlEntities(stripTags(m[1]!));
    if (text) {
      ranked.push({
        index: m.index,
        block: {
          id: generateBlockId("quote"),
          type: "quote",
          text,
        },
      });
    }
  }

  // 7. Math elements
  const mathRegex = /<(div|math)\s+([^>]*?(?:role="math"|data-latex)[^>]*?)>([\s\S]*?)<\/\1>/gi;
  while ((m = mathRegex.exec(html)) !== null) {
    const attrs = m[2]!;
    const latexMatch = attrs.match(/data-latex="([^"]*)"/i);
    const latex = latexMatch ? decodeHtmlEntities(latexMatch[1]!) : undefined;
    const text = decodeHtmlEntities(stripTags(m[3]!));
    const spokenMath = formatSpokenMath(latex || text);
    if (text) {
      ranked.push({
        index: m.index,
        block: {
          id: generateBlockId("math"),
          type: "math",
          text,
          structure: { latex, mathml: m[0], spokenMath },
          tactileHints: { preferredBrailleTable: "en-ueb-g1.ctb" },
        },
      });
    }
  }

  // Sort blocks by original index in the document
  ranked.sort((a, b) => a.index - b.index);
  const blocks = ranked.map((r) => r.block);

  if (blocks.length === 0) {
    const text = decodeHtmlEntities(stripTags(html));
    if (text) {
      blocks.push({
        id: generateBlockId("p"),
        type: "paragraph",
        text,
      });
    }
  }

  return createAccessibleDocument(
    {
      title,
      sourceUrl: options?.baseUrl,
      sourceType: options?.sourceType ?? "reader",
    },
    blocks
  );
}

/**
 * Create an AccessibleDocument from an AI Vision description and optional triage results.
 * Prioritizes hazards as "warning" blocks so speech and tactile engines convey urgent
 * cues first.
 */
export function createDocumentFromVision(
  description: string,
  options?: {
    triage?: {
      hazardLevel?: number;
      category?: string;
      hasText?: boolean;
      priority?: 0 | 1 | 2;
      hasGroundedWarning?: boolean;
      groundedWarningText?: string;
      tactileBenefit?: number;
    };
    mode?: string;
    source?: "camera" | "upload";
    title?: string;
    capturedAt?: number;
  }
): AccessibleDocument {
  const blocks: AccessibleBlock[] = [];
  const triage = options?.triage;
  const mode = options?.mode ?? "describe_scene";
  const source = options?.source ?? "camera";
  const capturedAt = options?.capturedAt ?? Date.now();
  const blockSource = source === "upload" ? "AI Vision (Upload)" : "AI Vision";

  // 1. Grounded Warning Verification (Section 11)
  // A warning block is created ONLY when grounded source evidence exists.
  const hasGrounded = Boolean(
    triage?.hasGroundedWarning && triage?.groundedWarningText
  );
  const priority = triage?.priority ?? (triage?.hazardLevel as 0 | 1 | 2) ?? 0;

  if (hasGrounded && priority >= 1) {
    const urgency = priority >= 2 ? "critical" : "medium";
    const prefix = priority >= 2 ? "Immediate Hazard: " : "Caution: ";
    blocks.push({
      id: generateBlockId("warning"),
      type: "warning",
      text: `${prefix}${triage!.groundedWarningText}`,
      source: blockSource,
      structure: { urgency },
      metadata: {
        priority,
        category: triage?.category,
        grounded: true,
        visionMode: mode,
        captureSource: source,
      },
    });
  }

  // 2. Mode-Specific Content Decomposition (Section 14)
  if (description.trim()) {
    if (mode === "read_text" || mode === "understand_document") {
      // Parse recovered structure (headings, paragraphs, lists)
      const textDoc = createDocumentFromText(description.trim(), {
        source: "AI Vision",
        sourceType: "vision",
      });
      for (const b of textDoc.blocks) {
        blocks.push({
          ...b,
          source: "AI Vision",
          metadata: {
            ...b.metadata,
            visionMode: mode,
            category: triage?.category,
          },
        });
      }
    } else if (mode === "explain_layout" || mode === "find_object") {
      const lines = description.split(/\r?\n/).filter(Boolean);
      let foundSpatial = false;

      for (const line of lines) {
        const match = line.match(
          /^(left|right|center|top|bottom|foreground|background|ahead):\s*(.+)$/i
        );
        if (match) {
          foundSpatial = true;
          blocks.push({
            id: generateBlockId("spatial"),
            type: "spatial_region",
            text: line.trim(),
            source: "AI Vision",
            structure: { region: match[1]!.toLowerCase() },
            metadata: { visionMode: mode },
            tactileHints: { pinMatrix: true },
          });
        }
      }

      if (!foundSpatial) {
        blocks.push({
          id: generateBlockId("vision-desc"),
          type: "image_description",
          text: description.trim(),
          source: "AI Vision",
          metadata: {
            visionMode: mode,
            category: triage?.category,
          },
          tactileHints:
            triage?.tactileBenefit && triage.tactileBenefit >= 0.5
              ? { pinMatrix: true }
              : undefined,
        });
      }
    } else {
      // Default: describe_scene
      blocks.push({
        id: generateBlockId("vision-desc"),
        type: "image_description",
        text: description.trim(),
        source: "AI Vision",
        metadata: {
          visionMode: mode,
          category: triage?.category,
          hasText: triage?.hasText,
        },
        tactileHints:
          triage?.tactileBenefit && triage.tactileBenefit >= 0.5
            ? { pinMatrix: true }
            : undefined,
      });
    }
  }

  return createAccessibleDocument(
    {
      title: options?.title ?? `AI Vision (${mode})`,
      sourceType: "vision",
      createdAt: capturedAt,
    },
    blocks
  );
}

/**
 * Create an AccessibleDocument from plain text or markdown.
 * Detects code blocks (``` fenced), list items, and paragraphs.
 */
export function createDocumentFromText(
  text: string,
  options?: {
    title?: string;
    source?: string;
    sourceType?: AccessibleDocumentMetadata["sourceType"];
  }
): AccessibleDocument {
  const blocks: AccessibleBlock[] = [];
  const lines = text.split(/\r?\n/);
  let inCodeBlock = false;
  let codeLang = "";
  let codeLines: string[] = [];
  let inMathBlock = false;
  let mathLines: string[] = [];
  let currentParagraph: string[] = [];
  let currentListItems: string[] = [];
  let currentListOrdered = false;
  let currentQuote: string[] = [];
  let currentTableLines: string[] = [];

  const flushParagraph = () => {
    if (currentParagraph.length > 0) {
      blocks.push({
        id: generateBlockId("p"),
        type: "paragraph",
        text: currentParagraph.join(" ").trim(),
      });
      currentParagraph = [];
    }
  };

  const flushList = () => {
    if (currentListItems.length > 0) {
      blocks.push({
        id: generateBlockId("list"),
        type: "list",
        text: currentListItems.join(", "),
        structure: {
          ordered: currentListOrdered,
          items: [...currentListItems],
        },
      });
      currentListItems = [];
      currentListOrdered = false;
    }
  };

  const flushQuote = () => {
    if (currentQuote.length > 0) {
      blocks.push({
        id: generateBlockId("quote"),
        type: "quote",
        text: currentQuote.join(" ").trim(),
      });
      currentQuote = [];
    }
  };

  const flushTable = () => {
    if (currentTableLines.length >= 2) {
      const headerLine = currentTableLines[0]!;
      const dividerLine = currentTableLines[1]!;
      if (/^\|?(\s*[-:]+[-|\s:]*)\|?$/.test(dividerLine.trim())) {
        const parseRow = (line: string) => {
          let trimmed = line.trim();
          if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
          if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
          return trimmed.split("|").map((c) => c.trim());
        };
        const headers = parseRow(headerLine);
        const rows = currentTableLines.slice(2).map(parseRow);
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
        currentTableLines = [];
        return;
      }
    }
    if (currentTableLines.length > 0) {
      currentParagraph.push(...currentTableLines);
      currentTableLines = [];
      flushParagraph();
    }
  };

  const flushAllPending = () => {
    flushParagraph();
    flushList();
    flushQuote();
    flushTable();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();

    // Code fence start/end
    if (trimmed.startsWith("```")) {
      flushAllPending();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLang = trimmed.slice(3).trim();
        codeLines = [];
      } else {
        inCodeBlock = false;
        const rawCode = codeLines.join("\n");
        const parsedLines = parseCodeLines(rawCode);
        const isTerminal = /terminal|console|shell|bash|sh/i.test(codeLang);
        blocks.push({
          id: generateBlockId(isTerminal ? "terminal" : "code"),
          type: isTerminal ? "terminal_output" : "code",
          text: rawCode,
          language: codeLang || undefined,
          structure: { rawCode, codeLines: parsedLines },
          tactileHints: {
            preferredBrailleTable: "en-ueb-g1.ctb",
            preserveIndentation: true,
          },
        });
        codeLines = [];
        codeLang = "";
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    // Math block: $$ ... $$
    if (trimmed.startsWith("$$")) {
      if (trimmed.endsWith("$$") && trimmed.length > 2) {
        flushAllPending();
        const mathContent = trimmed.slice(2, -2).trim();
        const spokenMath = formatSpokenMath(mathContent);
        blocks.push({
          id: generateBlockId("math"),
          type: "math",
          text: mathContent,
          structure: { latex: mathContent, spokenMath },
          tactileHints: { preferredBrailleTable: "en-ueb-g1.ctb" },
        });
        continue;
      }
      if (!inMathBlock) {
        flushAllPending();
        inMathBlock = true;
        mathLines = [];
      } else {
        inMathBlock = false;
        const mathContent = mathLines.join("\n").trim();
        const spokenMath = formatSpokenMath(mathContent);
        blocks.push({
          id: generateBlockId("math"),
          type: "math",
          text: mathContent,
          structure: { latex: mathContent, spokenMath },
          tactileHints: { preferredBrailleTable: "en-ueb-g1.ctb" },
        });
        mathLines = [];
      }
      continue;
    }

    if (inMathBlock) {
      mathLines.push(line);
      continue;
    }

    // Markdown table row
    if (/^\|.*\|$/.test(trimmed)) {
      flushParagraph();
      flushList();
      flushQuote();
      currentTableLines.push(trimmed);
      continue;
    } else if (currentTableLines.length > 0) {
      flushTable();
    }

    // Markdown blockquote
    if (trimmed.startsWith(">")) {
      flushParagraph();
      flushList();
      currentQuote.push(trimmed.replace(/^>\s*/, ""));
      continue;
    } else if (currentQuote.length > 0) {
      flushQuote();
    }

    // Markdown heading (# Heading)
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushAllPending();
      const level = headingMatch[1]!.length;
      blocks.push({
        id: generateBlockId("heading"),
        type: "heading",
        text: headingMatch[2]!.trim(),
        structure: { level },
      });
      continue;
    }

    // Markdown list items
    const unorderedMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
    const orderedMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
    if (unorderedMatch || orderedMatch) {
      flushParagraph();
      const isOrdered = Boolean(orderedMatch);
      if (currentListItems.length === 0) {
        currentListOrdered = isOrdered;
      }
      currentListItems.push(unorderedMatch ? unorderedMatch[2]!.trim() : orderedMatch![2]!.trim());
      continue;
    } else if (currentListItems.length > 0) {
      flushList();
    }

    // Blank line terminates paragraph
    if (trimmed === "") {
      flushAllPending();
      continue;
    }

    currentParagraph.push(line);
  }

  // Flush trailing blocks
  if (inCodeBlock && codeLines.length > 0) {
    const rawCode = codeLines.join("\n");
    const parsedLines = parseCodeLines(rawCode);
    const isTerminal = /terminal|console|shell|bash|sh/i.test(codeLang);
    blocks.push({
      id: generateBlockId(isTerminal ? "terminal" : "code"),
      type: isTerminal ? "terminal_output" : "code",
      text: rawCode,
      language: codeLang || undefined,
      structure: { rawCode, codeLines: parsedLines },
    });
  } else if (inMathBlock && mathLines.length > 0) {
    const mathContent = mathLines.join("\n").trim();
    blocks.push({
      id: generateBlockId("math"),
      type: "math",
      text: mathContent,
      structure: { latex: mathContent, spokenMath: formatSpokenMath(mathContent) },
    });
  } else {
    flushAllPending();
  }

  return createAccessibleDocument(
    {
      title: options?.title ?? "Imported Text",
      sourceType: options?.sourceType ?? "clipboard",
    },
    blocks
  );
}
