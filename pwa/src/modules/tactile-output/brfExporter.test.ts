import { describe, expect, it } from "vitest";
import {
  formatBrf,
  NABCC_TABLE,
  sanitizeBrfFilename,
  unicodeBrailleToNabcc,
} from "./brfExporter";

describe("brfExporter", () => {
  it("maps the full 64-cell Unicode Braille block (U+2800–U+283F) to NABCC ASCII", () => {
    expect(NABCC_TABLE.length).toBe(64);
    let unicode = "";
    for (let i = 0; i < 64; i++) {
      unicode += String.fromCodePoint(0x2800 + i);
    }
    expect(unicodeBrailleToNabcc(unicode)).toBe(NABCC_TABLE);

    // Common Braille words: "hello" in Grade 1 (dots: h=125, e=15, l=123, l=123, o=135)
    const hello = "\u2813\u2811\u2807\u2807\u2815";
    expect(unicodeBrailleToNabcc(hello)).toBe("HELLO");
  });

  it("wraps lines cleanly at 40 and 80 cells with CRLF line endings", () => {
    const word = "\u2801\u2803\u2809\u2819\u2811"; // ABCDE (5 cells)
    // 10 words separated by spaces = 59 cells -> wraps into 2 lines at 40, 1 line at 80
    const tenWords = Array.from({ length: 10 }, () => word).join("\u2800");

    const brf40 = formatBrf(tenWords, { lineWidth: 40 });
    const lines40 = brf40.split("\r\n");
    expect(lines40.length).toBe(2);
    expect(lines40.every((l) => l.length <= 40)).toBe(true);

    const brf80 = formatBrf(tenWords, { lineWidth: 80 });
    expect(brf80.includes("\r\n")).toBe(false);
    expect(brf80.length).toBe(59);
  });

  it("inserts form-feed (\\f) page breaks every 25 lines", () => {
    // 26 explicit lines -> 25 lines on page 1, \f, 1 line on page 2
    const brailleLines = Array.from({ length: 26 }, () => "\u2801\u2803\u2809").join("\n");
    const brf = formatBrf(brailleLines, { lineWidth: 40, linesPerPage: 25 });

    const pages = brf.split("\f");
    expect(pages).toHaveLength(2);
    expect(pages[0]?.split("\r\n").filter(Boolean)).toHaveLength(25);
    expect(pages[1]).toBe("ABC");
  });

  it("returns empty string on empty/whitespace input and sanitizes filenames", () => {
    expect(formatBrf("")).toBe("");
    expect(formatBrf("   \n  ")).toBe("");
    expect(sanitizeBrfFilename("My STEM Notes: Ch. 1!")).toBe("my-stem-notes-ch-1.brf");
    expect(sanitizeBrfFilename("")).toBe("isvision-braille.brf");
    expect(sanitizeBrfFilename("already.brf")).toBe("already.brf");
  });
});
