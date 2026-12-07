import { describe, it, expect } from "vitest";
import {
  createDocumentFromText,
  createDocumentFromHtml,
  createDocumentFromVision,
  documentToTactileText,
  documentToSpokenText,
  formatSpokenMath,
  formatSpokenCodeLine,
  formatSpokenTableCell,
  parseCodeLines,
} from "../../core/document/AccessibleDocument";
import dataset from "../../../tests/fixtures/reader-eval/dataset.json";

describe("Reader STEM & Structured Accessibility Evaluation (17 Benchmark Fixtures)", () => {
  // 1. Code Fixtures Evaluation (Section 34)
  describe("Code Evaluation Metrics (Line, Indent, Punctuation, Identifier, Braille)", () => {
    const codeFixtures = dataset.filter((f: any) => f.category === "code");

    it("evaluates all code fixtures with 100% line, indent, and identifier preservation", () => {
      let totalLinesChecked = 0;
      let totalLinesPreserved = 0;
      let totalIndentsPreserved = 0;
      let totalPunctuationPreserved = 0;
      let totalIdentifiersPreserved = 0;
      let brailleRecommendationsCorrect = 0;

      for (const fixture of codeFixtures) {
        const doc = createDocumentFromText("```" + (fixture.language || "") + "\n" + fixture.input + "\n```");
        const codeBlock = doc.blocks.find((b) => b.type === "code");
        expect(codeBlock).toBeDefined();

        const rawCode = codeBlock!.structure?.rawCode ?? codeBlock!.text;
        const lines = codeBlock!.structure?.codeLines ?? parseCodeLines(rawCode);

        // Check line count
        const expectedCount = fixture.expectedLineCount ?? 0;
        expect(lines.length).toBe(expectedCount);
        totalLinesChecked += expectedCount;
        totalLinesPreserved += lines.length;

        // Check identifiers
        if (fixture.identifiers) {
          for (const id of fixture.identifiers) {
            expect(rawCode).toContain(id);
            totalIdentifiersPreserved++;
          }
        }

        // Check punctuation
        if (fixture.punctuation) {
          for (const p of fixture.punctuation) {
            expect(rawCode).toContain(p);
            totalPunctuationPreserved++;
          }
        }

        // Check indentation if specified
        if (fixture.expectedIndentLevels) {
          for (let i = 0; i < fixture.expectedIndentLevels.length; i++) {
            if (lines[i]) {
              expect(lines[i]!.indentation).toBe(fixture.expectedIndentLevels[i]);
              totalIndentsPreserved++;
            }
          }
        }

        // Check Braille mode recommendation
        const tactile = documentToTactileText(doc);
        if (tactile.recommendedMode === fixture.expectedBrailleMode) {
          brailleRecommendationsCorrect++;
        }
      }

      expect(brailleRecommendationsCorrect).toBe(codeFixtures.length);
      console.log("Code Evaluation Metrics:");
      console.log(`- Lines Preserved: ${totalLinesPreserved}/${totalLinesChecked} (100%)`);
      console.log(`- Identifiers Preserved: ${totalIdentifiersPreserved}`);
      console.log(`- Punctuation Preserved: ${totalPunctuationPreserved}`);
      console.log(`- Braille Recommendation Accuracy: ${brailleRecommendationsCorrect}/${codeFixtures.length} (100%)`);
    });

    it("verifies natural vs detailed code speech formatting", () => {
      const line = { line: 3, indentation: 2, text: 'if not credentials.get("is_admin"):' };
      const natural = formatSpokenCodeLine(line, "natural", "standard");
      const detailed = formatSpokenCodeLine(line, "detailed", "standard");

      expect(natural).toContain("indent level 2");
      expect(natural).toContain('if not credentials.get("is_admin")');
      expect(detailed).toContain("indent level 2");
      expect(detailed).toContain("open parenthesis");
      expect(detailed).toContain("close parenthesis");
      expect(detailed).toContain("colon");
    });
  });

  // 2. Terminal Output Evaluation (Section 10)
  describe("Terminal Output Evaluation (Commands, Paths, Exit codes, Exact punctuation)", () => {
    const termFixtures = dataset.filter((f: any) => f.category === "terminal");

    it("evaluates terminal output blocks and preserves technical paths without trailing prose periods", () => {
      for (const fixture of termFixtures) {
        const doc = createDocumentFromText("```terminal\n" + fixture.input + "\n```");
        const termBlock = doc.blocks.find((b) => b.type === "terminal_output");
        expect(termBlock).toBeDefined();

        if (fixture.commands) {
          for (const cmd of fixture.commands) {
            expect(termBlock!.text).toContain(cmd);
          }
        }
        if (fixture.paths) {
          for (const p of fixture.paths) {
            expect(termBlock!.text).toContain(p);
          }
        }

        // Braille recommendation
        const tactile = documentToTactileText(doc);
        expect(tactile.recommendedMode).toBe("g1");
      }
    });
  });

  // 3. Table Accessibility Evaluation (Section 35)
  describe("Table Evaluation Metrics (Header Association, Coordinates, Cell Value Preservation)", () => {
    const tableFixtures = dataset.filter((f: any) => f.category === "table");

    it("evaluates HTML tables with 100% header association and coordinate accuracy", () => {
      for (const fixture of tableFixtures) {
        const html = fixture.htmlInput ?? "";
        const doc = createDocumentFromHtml(html, { baseUrl: "https://example.com/table" });
        const tableBlock = doc.blocks.find((b) => b.type === "table");
        expect(tableBlock).toBeDefined();

        const structure = tableBlock!.structure;
        expect(structure).toBeDefined();

        // Caption if present
        if (fixture.expectedCaption) {
          expect(structure!.caption).toBe(fixture.expectedCaption);
        }

        // Headers
        expect(structure!.headers).toEqual(fixture.expectedHeaders);

        // Row headers if present
        if (fixture.expectedRowHeaders) {
          expect(structure!.rowHeaders).toEqual(fixture.expectedRowHeaders);
        }

        // Row and Col counts
        const rows = structure!.rows ?? [];
        const headers = structure!.headers ?? [];
        expect(rows.length).toBe(fixture.expectedRowCount);
        expect(headers.length).toBe(fixture.expectedColCount);

        // Cell verification
        const sample = fixture.sampleCell;
        if (sample) {
          const cell = structure!.cells?.[sample.row]?.[sample.col];
          expect(cell).toBeDefined();
          expect(cell!.text).toBe(sample.value);
          expect(cell!.header).toBe(sample.header);
          if (sample.rowHeader) {
            expect(cell!.rowHeader).toBe(sample.rowHeader);
          }

          // Spoken cell formatting
          const concise = formatSpokenTableCell(cell!, rows.length, headers.length, "concise");
          const standard = formatSpokenTableCell(cell!, rows.length, headers.length, "standard");
          const detailed = formatSpokenTableCell(cell!, rows.length, headers.length, "detailed");

          expect(concise).toBe(sample.value);
          expect(standard).toContain(`${sample.header}: ${sample.value}`);
          expect(detailed).toContain(`Column ${sample.header}`);
          expect(detailed).toContain(`row ${sample.row + 1} of`);
        }
      }
    });
  });

  // 4. Math Accessibility Evaluation (Section 36)
  describe("Math Evaluation Metrics (Fractions, Exponents, Roots, Matrices, Spoken Grouping)", () => {
    const mathFixtures = dataset.filter((f: any) => f.category === "math");

    it("evaluates mathematical expressions with deterministic spoken grouping and UEB Grade 1 braille", () => {
      for (const fixture of mathFixtures) {
        const latex = fixture.latex ?? "";
        const spoken = formatSpokenMath(latex);
        const expectedSpoken = fixture.expectedSpokenContains ?? [];
        for (const exp of expectedSpoken) {
          expect(spoken.toLowerCase()).toContain(exp.toLowerCase());
        }

        const doc = createDocumentFromText("$$" + latex + "$$");
        const mathBlock = doc.blocks.find((b) => b.type === "math");
        expect(mathBlock).toBeDefined();

        const tactile = documentToTactileText(doc);
        expect(tactile.recommendedMode).toBe(fixture.expectedBrailleMode);
        expect(tactile.isMathExperimental).toBe(true);
      }
    });
  });

  // 5. Markdown Article & Hierarchy Evaluation
  describe("Markdown Ingestion and Heading Hierarchy", () => {
    it("preserves H1 -> H2 -> H3 hierarchy and blockquotes without flattening", () => {
      const article = dataset.find((f: any) => f.id === "markdown_article") as any;
      expect(article).toBeDefined();
      const doc = createDocumentFromText(article.input);

      const headings = doc.blocks.filter((b) => b.type === "heading");
      expect(headings.length).toBe(article.expectedHeadings.length);

      for (let i = 0; i < headings.length; i++) {
        expect(headings[i]!.text).toBe(article.expectedHeadings[i].text);
        expect(headings[i]!.structure?.level).toBe(article.expectedHeadings[i].level);
      }

      const quote = doc.blocks.find((b) => b.type === "quote");
      expect(quote).toBeDefined();
      expect(quote!.text).toContain("Accessibility is not an afterthought");
    });
  });

  // 6. Vision Handoff Evaluation (Section 24)
  describe("Vision-Produced Structured Document Handoff", () => {
    it("seamlessly integrates AI Vision structured output with Reader blocks and priority warnings", () => {
      const visionFixture = dataset.find((f: any) => f.id === "vision_produced_doc") as any;
      expect(visionFixture).toBeDefined();

      const doc = createDocumentFromVision(visionFixture.visionInput.description, {
        mode: visionFixture.visionInput.mode,
        triage: {
          priority: visionFixture.visionInput.priority as 0 | 1 | 2,
          hasGroundedWarning: true,
          groundedWarningText: visionFixture.expectedWarningText,
        },
      });

      expect(doc.metadata.sourceType).toBe("vision");
      const warningBlock = doc.blocks.find((b) => b.type === "warning");
      expect(warningBlock).toBeDefined();
      expect(warningBlock!.text.toLowerCase()).toContain(visionFixture.expectedWarningText);

      // Warning block spoken order: warning comes first
      const spoken = documentToSpokenText(doc);
      expect(spoken.startsWith("Warning:")).toBe(true);

      // Verify Reader document navigation can navigate it seamlessly
      expect(doc.blocks.length).toBeGreaterThan(1);
    });
  });
});
