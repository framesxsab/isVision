/**
 * Standard `.brf` (Braille Ready Format) Exporter — 100% Offline
 *
 * Converts Unicode Braille Patterns (U+2800–U+283F, and masks 8-dot U+2840–U+28FF
 * down to 6-dot NABCC) into standard North American Braille Computer Code (NABCC)
 * ASCII `.brf` output for braille embossers and standalone notetakers.
 *
 * Formatting rules:
 * - Configurable line width (40 or 80 cells, default 40) with word-aware wrapping
 * - CRLF (`\r\n`) line endings
 * - Form-feed (`\f`) page breaks every 25 lines (configurable)
 */

// 64-character North American Braille Computer Code (NABCC) lookup table indexed
// by the 6-bit Unicode Braille cell offset (codePoint - 0x2800) & 0x3F.
export const NABCC_TABLE =
  " A1B'K2L@CIF/MSP\"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=";

export const DEFAULT_BRF_LINE_WIDTH = 40;
export const DEFAULT_BRF_LINES_PER_PAGE = 25;

export interface BrfFormatOptions {
  lineWidth?: 40 | 80;
  linesPerPage?: number;
}

export interface BrfExportResult {
  filename: string;
  content: string;
  lineCount: number;
  pageCount: number;
}

/**
 * Convert a Unicode Braille string (U+2800–U+28FF) into NABCC ASCII characters.
 * Preserves `\n` line breaks and collapses `\r\n` to `\n` before wrapping.
 */
export function unicodeBrailleToNabcc(unicodeBraille: string): string {
  if (!unicodeBraille) return "";
  const normalized = unicodeBraille.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  let out = "";

  for (const ch of normalized) {
    if (ch === "\n") {
      out += "\n";
      continue;
    }
    if (ch === " " || ch === "\t") {
      out += " ";
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x2800 && code <= 0x28ff) {
      const idx = (code - 0x2800) & 0x3f;
      out += NABCC_TABLE[idx] ?? " ";
    } else if (code >= 0x20 && code <= 0x7e) {
      // Pass through printable ASCII (e.g. if already NABCC/whitespace)
      out += ch.toUpperCase();
    }
  }

  return out;
}

/**
 * Sanitize a user-supplied title into a safe `<name>.brf` filename.
 */
export function sanitizeBrfFilename(title?: string): string {
  const base = (title ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.brf$/i, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  return `${base || "isvision-braille"}.brf`;
}

function wrapSingleParagraph(paragraph: string, lineWidth: number): string[] {
  if (paragraph.length === 0) {
    return [""];
  }
  if (paragraph.length <= lineWidth) {
    return [paragraph];
  }

  const lines: string[] = [];
  let remaining = paragraph;

  while (remaining.length > lineWidth) {
    // Look for a space at or before lineWidth to wrap cleanly on word boundary
    let breakAt = remaining.lastIndexOf(" ", lineWidth);
    if (breakAt <= 0) {
      // No space inside width: hard-wrap at lineWidth cells
      lines.push(remaining.slice(0, lineWidth));
      remaining = remaining.slice(lineWidth);
    } else {
      lines.push(remaining.slice(0, breakAt));
      // Skip the space separator at the break point
      remaining = remaining.slice(breakAt + 1);
    }
  }

  if (remaining.length > 0) {
    lines.push(remaining);
  }

  return lines;
}

/**
 * Format Unicode Braille into embosser-ready `.brf` ASCII with `\r\n` line
 * endings, wrapping at `lineWidth` (40 or 80), and `\f` page breaks every
 * `linesPerPage` (25) lines.
 */
export function formatBrf(
  unicodeBraille: string,
  options?: BrfFormatOptions
): string {
  if (!unicodeBraille || unicodeBraille.trim().length === 0) {
    return "";
  }

  const lineWidth = options?.lineWidth === 80 ? 80 : DEFAULT_BRF_LINE_WIDTH;
  const linesPerPage =
    options?.linesPerPage && options.linesPerPage > 0
      ? Math.floor(options.linesPerPage)
      : DEFAULT_BRF_LINES_PER_PAGE;

  const nabcc = unicodeBrailleToNabcc(unicodeBraille);
  if (nabcc.trim().length === 0) {
    return "";
  }

  const rawParagraphs = nabcc.split("\n");
  const wrappedLines: string[] = [];
  for (const para of rawParagraphs) {
    for (const line of wrapSingleParagraph(para, lineWidth)) {
      wrappedLines.push(line);
    }
  }

  if (wrappedLines.length === 0) {
    return "";
  }

  const pages: string[] = [];
  for (let i = 0; i < wrappedLines.length; i += linesPerPage) {
    const pageLines = wrappedLines.slice(i, i + linesPerPage);
    pages.push(pageLines.join("\r\n"));
  }

  return pages.join("\r\n\f");
}

/**
 * Trigger a 100% local client-side Blob download of the formatted `.brf` file.
 */
export function downloadBrfFile(
  unicodeBraille: string,
  options?: BrfFormatOptions & { title?: string }
): BrfExportResult {
  const lineWidth = options?.lineWidth === 80 ? 80 : DEFAULT_BRF_LINE_WIDTH;
  const linesPerPage =
    options?.linesPerPage && options.linesPerPage > 0
      ? Math.floor(options.linesPerPage)
      : DEFAULT_BRF_LINES_PER_PAGE;

  const content = formatBrf(unicodeBraille, { lineWidth, linesPerPage });
  const filename = sanitizeBrfFilename(options?.title);

  const lineCount = content ? content.split(/\r\n\f?/).length : 0;
  const pageCount = content ? content.split("\f").length : 0;

  if (content && typeof document !== "undefined" && typeof URL.createObjectURL === "function") {
    const blob = new Blob([content], { type: "text/plain;charset=ascii" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return { filename, content, lineCount, pageCount };
}
