import { describe, expect, it } from "vitest";
import { FileImportError, parseFileBuffer } from "./fileImporter";
import { extractZipEntries, ZipReadError } from "./zipReader";
import { pluginRegistry } from "../../sdk/pluginRegistry";
import { ISVISION_SDK_VERSION, type DocumentParserPlugin } from "../../sdk/types";

function toArrayBuffer(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/**
 * Build a minimal, spec-compliant Stored (method 0) PKZIP archive in memory
 * for testing `.docx` and `.epub` imports without external binary fixtures.
 */
function buildStoredZip(files: Record<string, string>): ArrayBuffer {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const dataBytes = encoder.encode(content);

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version
    lv.setUint16(6, 0, true); // flags
    lv.setUint16(8, 0, true); // compression method = STORE
    lv.setUint32(18, dataBytes.length, true); // compressed size
    lv.setUint32(22, dataBytes.length, true); // uncompressed size
    lv.setUint16(26, nameBytes.length, true); // file name length
    lv.setUint16(28, 0, true); // extra length
    localHeader.set(nameBytes, 30);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // signature
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0, true); // flags
    cv.setUint16(10, 0, true); // method = STORE
    cv.setUint32(20, dataBytes.length, true); // compressed size
    cv.setUint32(24, dataBytes.length, true); // uncompressed size
    cv.setUint16(28, nameBytes.length, true); // name length
    cv.setUint32(42, offset, true); // relative offset of local header
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const entryCount = Object.keys(files).length;

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entryCount, true);
  ev.setUint16(10, entryCount, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out.buffer;
}

describe("fileImporter", () => {
  it("parses Markdown (.md) headings, lists, tables, blockquotes, and indented code", async () => {
    const md = [
      "# Accessibility Guide",
      "",
      "Intro paragraph for blind readers.",
      "",
      "## Checklist",
      "- Screen Reader Mode",
      "- Braille Output",
      "",
      "| Feature | Status |",
      "| --- | --- |",
      "| Reader | Ready |",
      "| Tactile | Ready |",
      "",
      "> Keep navigation concise.",
      "",
      "```python",
      "def greet(name):",
      "    return f'Hello {name}'",
      "```",
    ].join("\n");

    const doc = await parseFileBuffer("guide.md", toArrayBuffer(md));
    expect(doc.metadata.title).toBe("Accessibility Guide");
    expect(doc.metadata.sourceType).toBe("file");

    const types = doc.blocks.map((b) => b.type);
    expect(types).toEqual(["heading", "paragraph", "heading", "list", "table", "quote", "code"]);

    const listBlock = doc.blocks[3];
    expect(listBlock?.structure?.items).toEqual(["Screen Reader Mode", "Braille Output"]);

    const tableBlock = doc.blocks[4];
    expect(tableBlock?.structure?.headers).toEqual(["Feature", "Status"]);
    expect(tableBlock?.structure?.rows).toEqual([
      ["Reader", "Ready"],
      ["Tactile", "Ready"],
    ]);

    const codeBlock = doc.blocks[6];
    expect(codeBlock?.language).toBe("python");
    expect(codeBlock?.structure?.codeLines?.[1]?.indentation).toBe(1);
    expect(codeBlock?.structure?.rawCode).toContain("    return f'Hello {name}'");
  });

  it("parses plain text (.txt) into structured paragraphs", async () => {
    const txt = "First paragraph here.\n\nSecond paragraph here.";
    const doc = await parseFileBuffer("notes.txt", toArrayBuffer(txt));
    expect(doc.metadata.title).toBe("notes");
    expect(doc.blocks.length).toBeGreaterThanOrEqual(2);
    expect(doc.blocks[0]?.text).toContain("First paragraph");
  });

  it("parses and sanitizes HTML (.html), stripping scripts and event handlers", async () => {
    const html = `
      <!doctype html>
      <html>
        <body>
          <h1>Sanitized Page</h1>
          <script>window.__xss = true;</script>
          <p onclick="alert(1)">Safe paragraph text.</p>
          <ul><li>Item one</li><li>Item two</li></ul>
        </body>
      </html>
    `;
    const doc = await parseFileBuffer("article.html", toArrayBuffer(html));
    const joined = doc.blocks.map((b) => b.text).join(" ");
    expect(joined).toContain("Sanitized Page");
    expect(joined).toContain("Safe paragraph text.");
    expect(joined).not.toContain("__xss");
    expect(joined).not.toContain("alert(1)");
    expect(doc.blocks.some((b) => b.type === "list")).toBe(true);
  });

  it("parses DOCX (.docx) headings, lists, paragraphs, and tables", async () => {
    const docxBuffer = buildStoredZip({
      "docProps/core.xml": `<?xml version="1.0" encoding="UTF-8"?>
        <cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>Quarterly Accessibility Report</dc:title>
        </cp:coreProperties>`,
      "word/numbering.xml": `<?xml version="1.0" encoding="UTF-8"?>
        <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>
          <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
        </w:numbering>`,
      "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Executive Summary</w:t></w:r></w:p>
            <w:p><w:r><w:t>All core flows passed screen reader testing.</w:t></w:r></w:p>
            <w:p><w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Step one</w:t></w:r></w:p>
            <w:p><w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Step two</w:t></w:r></w:p>
            <w:tbl>
              <w:tr><w:tc><w:p><w:r><w:t>Metric</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Value</w:t></w:r></w:p></w:tc></w:tr>
              <w:tr><w:tc><w:p><w:r><w:t>Latency</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>0.47 ms</w:t></w:r></w:p></w:tc></w:tr>
            </w:tbl>
          </w:body>
        </w:document>`,
    });

    const doc = await parseFileBuffer("report.docx", docxBuffer);
    expect(doc.metadata.title).toBe("Quarterly Accessibility Report");
    expect(doc.blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "list", "table"]);
    expect(doc.blocks[0]?.structure?.level).toBe(1);
    expect(doc.blocks[2]?.structure?.ordered).toBe(true);
    expect(doc.blocks[2]?.structure?.items).toEqual(["Step one", "Step two"]);
    expect(doc.blocks[3]?.structure?.headers).toEqual(["Metric", "Value"]);
    expect(doc.blocks[3]?.structure?.rows).toEqual([["Latency", "0.47 ms"]]);
  });

  it("parses EPUB (.epub) spine chapters in order and sanitizes chapter HTML", async () => {
    const epubBuffer = buildStoredZip({
      "META-INF/container.xml": `<?xml version="1.0"?>
        <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
          <rootfiles>
            <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
          </rootfiles>
        </container>`,
      "OEBPS/content.opf": `<?xml version="1.0" encoding="utf-8"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
          <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
            <dc:title>Accessible Design Handbook</dc:title>
            <dc:creator>isVision Team</dc:creator>
            <dc:language>en</dc:language>
          </metadata>
          <manifest>
            <item id="ch1" href="chapters/ch1.xhtml" media-type="application/xhtml+xml"/>
            <item id="ch2" href="chapters/ch2.xhtml" media-type="application/xhtml+xml"/>
          </manifest>
          <spine>
            <itemref idref="ch1"/>
            <itemref idref="ch2"/>
          </spine>
        </package>`,
      "OEBPS/chapters/ch1.xhtml": `<html><body><h1>Chapter 1</h1><script>evil()</script><p>First chapter body.</p></body></html>`,
      "OEBPS/chapters/ch2.xhtml": `<html><body><h2>Chapter 2</h2><p>Second chapter body.</p></body></html>`,
    });

    const doc = await parseFileBuffer("handbook.epub", epubBuffer);
    expect(doc.metadata.title).toBe("Accessible Design Handbook");
    expect(doc.metadata.author).toBe("isVision Team");
    expect(doc.blocks.some((b) => b.text === "Chapter 1")).toBe(true);
    expect(doc.blocks.some((b) => b.text === "Chapter 2")).toBe(true);
    const allText = doc.blocks.map((b) => b.text).join(" ");
    expect(allText).not.toContain("evil()");
    expect(allText.indexOf("Chapter 1")).toBeLessThan(allText.indexOf("Chapter 2"));
  });

  it("parses source code files (.py, .ts) as structured code blocks preserving indentation", async () => {
    const py = "def add(a, b):\n    if a > 0:\n        return a + b\n    return b\n";
    const doc = await parseFileBuffer("math_utils.py", toArrayBuffer(py));
    expect(doc.metadata.title).toBe("math_utils.py");
    const codeBlock = doc.blocks.find((b) => b.type === "code");
    expect(codeBlock).toBeDefined();
    expect(codeBlock?.language).toBe("python");
    expect(codeBlock?.tactileHints?.preserveIndentation).toBe(true);
    expect(codeBlock?.structure?.codeLines?.[1]?.indentation).toBe(1);
    expect(codeBlock?.structure?.codeLines?.[2]?.indentation).toBe(2);
    expect(codeBlock?.structure?.rawCode).toContain("        return a + b");
  });

  it("rejects unsupported, empty, and corrupt files with FileImportError", async () => {
    await expect(parseFileBuffer("paper.pdf", toArrayBuffer("%PDF-1.7"))).rejects.toThrow(
      FileImportError
    );
    await expect(parseFileBuffer("malware.exe", toArrayBuffer("MZ"))).rejects.toThrow(
      FileImportError
    );
    await expect(parseFileBuffer("empty.txt", new ArrayBuffer(0))).rejects.toThrow(
      FileImportError
    );
    await expect(parseFileBuffer("broken.docx", toArrayBuffer("not-a-zip"))).rejects.toThrow(
      FileImportError
    );
    await expect(parseFileBuffer("broken.epub", toArrayBuffer("not-a-zip"))).rejects.toThrow(
      FileImportError
    );
  });

  it("extracts mixed STORE (mimetype) and DEFLATE entries in EPUB archives", async () => {
    const encoder = new TextEncoder();
    const deflateRaw = async (text: string): Promise<Uint8Array> => {
      const stream = new CompressionStream("deflate-raw");
      const writer = stream.writable.getWriter();
      const raw = encoder.encode(text);
      void writer.write(raw).then(() => writer.close());
      const reader = stream.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
      const out = new Uint8Array(total);
      let pos = 0;
      for (const c of chunks) {
        out.set(c, pos);
        pos += c.byteLength;
      }
      return out;
    };

    const entriesSpec: Array<{ name: string; content: string; deflate: boolean }> = [
      { name: "mimetype", content: "application/epub+zip", deflate: false },
      {
        name: "META-INF/container.xml",
        content: `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
        deflate: true,
      },
      {
        name: "OEBPS/content.opf",
        content: `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Mixed Compression EPUB</dc:title></metadata><manifest><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>`,
        deflate: true,
      },
      {
        name: "OEBPS/ch1.xhtml",
        content: `<html><body><h1>Stored &amp; Deflated</h1><p>Both compression methods decoded cleanly.</p></body></html>`,
        deflate: true,
      },
    ];

    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let offset = 0;

    for (const item of entriesSpec) {
      const nameBytes = encoder.encode(item.name);
      const rawBytes = encoder.encode(item.content);
      const payload = item.deflate ? await deflateRaw(item.content) : rawBytes;
      const method = item.deflate ? 8 : 0;

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(8, method, true);
      lv.setUint32(18, payload.length, true);
      lv.setUint32(22, rawBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(10, method, true);
      cv.setUint32(20, payload.length, true);
      cv.setUint32(24, rawBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      localParts.push(lh, payload);
      centralParts.push(ch);
      offset += lh.length + payload.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entriesSpec.length, true);
    ev.setUint16(10, entriesSpec.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    const zipBytes = new Uint8Array(offset + centralSize + eocd.length);
    let cursor = 0;
    for (const part of [...localParts, ...centralParts, eocd]) {
      zipBytes.set(part, cursor);
      cursor += part.length;
    }

    const doc = await parseFileBuffer("mixed.epub", zipBytes.buffer);
    expect(doc.metadata.title).toBe("Mixed Compression EPUB");
    expect(doc.blocks.some((b) => b.text === "Stored & Deflated")).toBe(true);
    expect(doc.blocks.some((b) => b.text.includes("Both compression methods decoded cleanly"))).toBe(
      true
    );
  });

  it("rejects zip-slip path traversal and absolute path entries", async () => {
    const traversalZip = buildStoredZip({
      "../../evil.txt": "pwned",
    });
    await expect(extractZipEntries(new Uint8Array(traversalZip))).rejects.toThrow(ZipReadError);

    const absoluteZip = buildStoredZip({
      "/etc/passwd": "root:x:0:0",
    });
    await expect(extractZipEntries(new Uint8Array(absoluteZip))).rejects.toThrow(ZipReadError);

    const driveZip = buildStoredZip({
      "C:\\Windows\\system.ini": "bad",
    });
    await expect(extractZipEntries(new Uint8Array(driveZip))).rejects.toThrow(ZipReadError);
  });

  it("invokes SDK clinicDischargeSummaryPlugin for synthetic discharge summaries and attaches provenance", async () => {
    const dischargeTxt = [
      "DISCHARGE SUMMARY",
      "Case ID: SYN-2026-99",
      "WARNING SIGNS:",
      "- Shortness of breath or chest pain",
      "MEDICATIONS AT DISCHARGE:",
      "- Lisinopril 10mg once daily",
      "FOLLOW-UP APPOINTMENTS:",
      "- Cardiology Clinic on 2026-12-20",
    ].join("\n");

    const doc = await parseFileBuffer("discharge-summary.txt", toArrayBuffer(dischargeTxt));
    expect(doc.metadata.parserPluginId).toBe("example.clinic-discharge-summary");
    expect(doc.metadata.parserPluginName).toContain("Clinic Discharge Summary Parser");
    expect(doc.blocks.some((b) => b.type === "warning")).toBe(true);
    expect(doc.blocks.some((b) => b.type === "list")).toBe(true);
  });

  it("falls back cleanly to built-in parsing when a custom DocumentParserPlugin throws", async () => {
    const crashingPlugin: DocumentParserPlugin = {
      id: "test.crashing-txt-parser",
      name: "Crashing Test Parser",
      version: "1.0.0",
      sdkVersion: ISVISION_SDK_VERSION,
      kind: "document_parser",
      description: "Throws inside parse for fault-isolation testing",
      supportedExtensions: [".txt"],
      canParse: (input) => input.text.includes("CRASH_TRIGGER"),
      parse: () => {
        throw new Error("Intentional parser failure");
      },
    };
    pluginRegistry.registerDocumentParser(crashingPlugin);

    try {
      const doc = await parseFileBuffer(
        "fallback-notes.txt",
        toArrayBuffer("CRASH_TRIGGER\n\nNormal fallback paragraph content.")
      );
      expect(doc.metadata.parserPluginId).toBeUndefined();
      expect(doc.blocks.some((b) => b.text.includes("Normal fallback paragraph content."))).toBe(
        true
      );
    } finally {
      pluginRegistry.unregister("test.crashing-txt-parser");
    }
  });

  it("parses ordinary Markdown files without being hijacked by generic high-stakes fallback", async () => {
    const doc = await parseFileBuffer(
      "plain-notes.txt",
      toArrayBuffer("Just a simple shopping list.\n\nMilk and bread.")
    );
    expect(doc.metadata.parserPluginId).toBeUndefined();
    expect(doc.blocks.length).toBeGreaterThanOrEqual(2);

    const mdDoc = await parseFileBuffer(
      "ordinary.md",
      toArrayBuffer("# Title\n\nTake 1 tablet by mouth once daily\n\nRx# RX12345")
    );
    expect(mdDoc.metadata.parserPluginId).toBeUndefined();
    expect(mdDoc.blocks[0]?.type).toBe("heading");
  });
});
