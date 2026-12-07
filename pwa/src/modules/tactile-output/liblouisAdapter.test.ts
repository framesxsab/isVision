import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LIBLOUIS_TABLES,
  brailleStringToCells,
  type LiblouisTableId,
} from "./liblouisAdapter";

const require = createRequire(import.meta.url);

describe("brailleStringToCells", () => {
  it("decodes U+2800-block characters into the BrailleCell shape", () => {
    // ⠓⠑⠇⠇⠕ is the UEB Grade 1 form of "hello" and a stable fixture across
    // Liblouis releases. Decoding it back to dot masks proves the round-trip
    // (Unicode → mask → dot positions) the rest of the pipeline relies on.
    const cells = brailleStringToCells("⠓⠑⠇⠇⠕");

    expect(cells.map((c) => c.mask)).toEqual([
      0b010011, // h
      0b010001, // e
      0b000111, // l
      0b000111, // l
      0b010101, // o
    ]);
    expect(cells.map((c) => c.unicode)).toEqual(["⠓", "⠑", "⠇", "⠇", "⠕"]);
    expect(cells.every((c) => c.role === "content")).toBe(true);
  });

  it("labels ASCII spaces as space cells with an empty dot mask", () => {
    const cells = brailleStringToCells(" ");
    expect(cells).toHaveLength(1);
    expect(cells[0]).toMatchObject({ mask: 0, source: " ", role: "space", dots: [] });
  });

  it("flags non-braille characters as unknown rather than crashing", () => {
    const cells = brailleStringToCells("x");
    expect(cells[0]).toMatchObject({ mask: 0, source: "x", role: "unknown" });
  });

  it("preserves dot ordering for cells with multiple dots set", () => {
    // U+28FF = mask 0b11111111 = all eight dots. Software/HID paths must
    // keep dots 7 and 8 even when a six-dot serial device later ignores them.
    const cells = brailleStringToCells(String.fromCharCode(0x28ff));
    expect(cells[0]?.mask).toBe(255);
    expect(cells[0]?.dots).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("returns an empty array for empty input", () => {
    expect(brailleStringToCells("")).toEqual([]);
  });
});

describe("LIBLOUIS_TABLES offline completeness", () => {
  it("bundles every registered table chain into public/tables/ and translates non-empty Unicode Braille", () => {
    const publicTablesDir = resolve(process.cwd(), "public", "tables");
    expect(existsSync(publicTablesDir)).toBe(true);

    const capi = require("liblouis-build/build-no-tables-utf16.js");
    const easy = require("liblouis/easy-api.js");
    const louis = new easy.EasyApi(capi);

    // Mount ONLY what copy-liblouis-assets.mjs ships into public/tables/ so
    // any missing transitive `include` fails immediately in tests.
    try {
      capi.FS.mkdir("/tables");
    } catch {
      // Directory already created if another test initialized FS
    }
    for (const file of readdirSync(publicTablesDir)) {
      const full = resolve(publicTablesDir, file);
      try {
        capi.FS.unlink(`/tables/${file}`);
      } catch {
        // Not yet mounted
      }
      capi.FS.writeFile(`/tables/${file}`, readFileSync(full, "utf8"));
    }

    const samples: Record<LiblouisTableId, string> = {
      "en-g2": "hello world",
      "en-g1": "hello world",
      "fr-g2": "bonjour le monde",
      "de-g2": "hallo welt",
      "en-comp8": "const x = [1, 2];",
      "es-g1": "hola mundo",
      "hi-g1": "नमस्ते दुनिया",
      nemeth: "x^2 + 1 = 0",
    };

    for (const [id, chain] of Object.entries(LIBLOUIS_TABLES) as Array<[LiblouisTableId, string]>) {
      const tablePaths = chain.split(",").map((name) => {
        expect(existsSync(resolve(publicTablesDir, name))).toBe(true);
        return `/tables/${name}`;
      });
      const out = louis.translateString(tablePaths.join(","), samples[id]);
      expect(typeof out).toBe("string");
      expect(out.trim().length).toBeGreaterThan(0);

      const cells = brailleStringToCells(out);
      expect(cells.some((c) => c.role === "content")).toBe(true);

      if (id === "en-comp8") {
        // 8-dot Computer Braille uses dots 7 and/or 8 for computer delimiters (e.g. brackets/equals)
        expect(cells.some((c) => (c.mask & 0b11000000) !== 0)).toBe(true);
      }
    }
  }, 20_000);
});
