import { describe, expect, it } from "vitest";
import {
  createAccessibleDocument,
  createDocumentFromHtml,
  createDocumentFromText,
  createDocumentFromVision,
  documentToSpokenText,
  documentToTactileText,
  generateBlockId,
} from "./AccessibleDocument";

describe("AccessibleDocument — Canonical Representation", () => {
  it("initializes an AccessibleDocument with version 1.0 and timestamp", () => {
    const doc = createAccessibleDocument(
      { title: "Test Doc", sourceType: "manual" },
      [
        {
          id: generateBlockId("p"),
          type: "paragraph",
          text: "Hello accessibility world",
        },
      ]
    );

    expect(doc.version).toBe("1.0");
    expect(doc.metadata.title).toBe("Test Doc");
    expect(doc.metadata.sourceType).toBe("manual");
    expect(typeof doc.metadata.createdAt).toBe("number");
    expect(doc.blocks).toHaveLength(1);
    expect(doc.blocks[0]!.type).toBe("paragraph");
  });

  describe("createDocumentFromHtml", () => {
    it("extracts semantic headings, paragraphs, lists, and tables", () => {
      const html = `
        <article>
          <h1>Computer Science 101</h1>
          <p>Welcome to the introductory course.</p>
          <h2>Syllabus Topics</h2>
          <ul>
            <li>Algorithms</li>
            <li>Data Structures</li>
            <li>Accessibility</li>
          </ul>
          <h3>Grade Weights</h3>
          <table>
            <thead>
              <tr><th>Component</th><th>Percentage</th></tr>
            </thead>
            <tbody>
              <tr><td>Midterm</td><td>30%</td></tr>
              <tr><td>Final Exam</td><td>40%</td></tr>
            </tbody>
          </table>
        </article>
      `;

      const doc = createDocumentFromHtml(html, { baseUrl: "https://example.edu" });

      expect(doc.metadata.title).toBe("Computer Science 101");
      expect(doc.metadata.sourceUrl).toBe("https://example.edu");

      // Verify headings
      const h1 = doc.blocks.find((b) => b.type === "heading" && b.structure?.level === 1);
      expect(h1?.text).toBe("Computer Science 101");

      const h2 = doc.blocks.find((b) => b.type === "heading" && b.structure?.level === 2);
      expect(h2?.text).toBe("Syllabus Topics");

      // Verify list
      const listBlock = doc.blocks.find((b) => b.type === "list");
      expect(listBlock).toBeDefined();
      expect(listBlock?.structure?.ordered).toBe(false);
      expect(listBlock?.structure?.items).toEqual(["Algorithms", "Data Structures", "Accessibility"]);

      // Verify table
      const tableBlock = doc.blocks.find((b) => b.type === "table");
      expect(tableBlock).toBeDefined();
      expect(tableBlock?.structure?.headers).toEqual(["Component", "Percentage"]);
      expect(tableBlock?.structure?.rows).toEqual([
        ["Midterm", "30%"],
        ["Final Exam", "40%"],
      ]);
    });

    it("extracts preformatted code preserving indentation and language", () => {
      const html = `
        <pre><code class="language-python">def add(a, b):
    return a + b</code></pre>
      `;

      const doc = createDocumentFromHtml(html);
      const codeBlock = doc.blocks.find((b) => b.type === "code");
      expect(codeBlock).toBeDefined();
      expect(codeBlock?.language).toBe("python");
      expect(codeBlock?.text).toBe("def add(a, b):\n    return a + b");
      expect(codeBlock?.tactileHints?.preserveIndentation).toBe(true);
    });

    it("extracts mathml or role=math elements", () => {
      const html = `
        <p>Einstein equation:</p>
        <div role="math" data-latex="E = mc^2">E = mc^2</div>
      `;

      const doc = createDocumentFromHtml(html);
      const mathBlock = doc.blocks.find((b) => b.type === "math");
      expect(mathBlock).toBeDefined();
      expect(mathBlock?.text).toBe("E = mc^2");
      expect(mathBlock?.structure?.latex).toBe("E = mc^2");
    });
  });

  describe("createDocumentFromVision", () => {
    it("prepends an urgent warning block when grounded hazard evidence is present", () => {
      const doc = createDocumentFromVision("A steep flight of stairs going down.", {
        mode: "describe_scene",
        source: "camera",
        triage: {
          priority: 2,
          category: "scene",
          hasGroundedWarning: true,
          groundedWarningText: "A steep flight of stairs going down.",
        },
      });

      expect(doc.blocks).toHaveLength(2);
      expect(doc.blocks[0]!.type).toBe("warning");
      expect(doc.blocks[0]!.structure?.urgency).toBe("critical");
      expect(doc.blocks[0]!.text).toContain("Immediate Hazard: A steep flight of stairs going down.");
      expect(doc.blocks[1]!.type).toBe("image_description");
      expect(doc.blocks[1]!.text).toBe("A steep flight of stairs going down.");
      expect(doc.metadata.sourceType).toBe("vision");
    });

    it("REJECTS warning block when priority=2 is NOT grounded in source text (Section 11)", () => {
      const doc = createDocumentFromVision("A quiet room with a sofa and coffee cup.", {
        mode: "describe_scene",
        triage: {
          priority: 2,
          hasGroundedWarning: false,
        },
      });

      // No invented warning
      expect(doc.blocks).toHaveLength(1);
      expect(doc.blocks[0]!.type).toBe("image_description");
      expect(doc.blocks[0]!.text).toBe("A quiet room with a sofa and coffee cup.");
    });

    it("decomposes read_text and understand_document modes into structured paragraphs/headings", () => {
      const textResult = "# Store Hours\n\nMonday to Friday: 9 AM to 6 PM.\n\nSaturday: 10 AM to 4 PM.";
      const doc = createDocumentFromVision(textResult, {
        mode: "read_text",
      });

      expect(doc.blocks).toHaveLength(3);
      expect(doc.blocks[0]!.type).toBe("heading");
      expect(doc.blocks[0]!.text).toBe("Store Hours");
      expect(doc.blocks[1]!.type).toBe("paragraph");
      expect(doc.blocks[2]!.type).toBe("paragraph");
    });

    it("parses directional layout markers into spatial_region blocks for explain_layout", () => {
      const layoutText = "Left: Coat rack.\nRight: Bookshelf.\nCenter: Desk with monitor.";
      const doc = createDocumentFromVision(layoutText, {
        mode: "explain_layout",
      });

      expect(doc.blocks).toHaveLength(3);
      expect(doc.blocks[0]!.type).toBe("spatial_region");
      expect(doc.blocks[0]!.structure?.region).toBe("left");
      expect(doc.blocks[1]!.type).toBe("spatial_region");
      expect(doc.blocks[1]!.structure?.region).toBe("right");
      expect(doc.blocks[2]!.type).toBe("spatial_region");
      expect(doc.blocks[2]!.structure?.region).toBe("center");
    });

    it("omits warning block when scene is hazard-free", () => {
      const doc = createDocumentFromVision("A clean desk with a laptop and coffee mug.", {
        triage: { priority: 0, category: "scene", hasGroundedWarning: false },
      });

      expect(doc.blocks).toHaveLength(1);
      expect(doc.blocks[0]!.type).toBe("image_description");
    });
  });

  describe("createDocumentFromText", () => {
    it("parses markdown headings and code fences", () => {
      const markdown = `# Python Guide

Here is how you print in Python:

\`\`\`python
for i in range(5):
    print(i)
\`\`\`

All done!`;

      const doc = createDocumentFromText(markdown);
      expect(doc.blocks).toHaveLength(4);
      expect(doc.blocks[0]!.type).toBe("heading");
      expect(doc.blocks[0]!.text).toBe("Python Guide");
      expect(doc.blocks[1]!.type).toBe("paragraph");
      expect(doc.blocks[2]!.type).toBe("code");
      expect(doc.blocks[2]!.language).toBe("python");
      expect(doc.blocks[2]!.text).toBe("for i in range(5):\n    print(i)");
      expect(doc.blocks[3]!.type).toBe("paragraph");
    });
  });

  describe("documentToSpokenText", () => {
    it("speaks warnings before description and annotates structured blocks", () => {
      const doc = createAccessibleDocument(
        { title: "Navigation Alert", sourceType: "vision" },
        [
          {
            id: "desc-1",
            type: "image_description",
            text: "Corridor with open elevator shaft.",
          },
          {
            id: "warn-1",
            type: "warning",
            text: "Immediate Hazard: Open shaft ahead.",
            structure: { urgency: "critical" },
          },
        ]
      );

      const spoken = documentToSpokenText(doc);
      // Warning must come before description
      expect(spoken.indexOf("Warning: Immediate Hazard")).toBeLessThan(
        spoken.indexOf("Image description: Corridor with open elevator shaft.")
      );
    });

    it("announces table rows and columns clearly", () => {
      const doc = createAccessibleDocument(
        { title: "Grades", sourceType: "reader" },
        [
          {
            id: "tbl-1",
            type: "table",
            text: "Table with 1 rows",
            structure: {
              headers: ["Task", "Status"],
              rows: [["Build", "Passed"]],
            },
          },
        ]
      );

      const spoken = documentToSpokenText(doc);
      expect(spoken).toContain("Table with 1 rows. Columns: Task, Status. Row 1: Build, Passed.");
    });
  });

  describe("documentToTactileText", () => {
    it("recommends Grade 1 Computer Braille for documents containing code", () => {
      const doc = createDocumentFromText("```js\nconst x = 10;\n```");
      const tactile = documentToTactileText(doc);

      expect(tactile.hasCodeOrMath).toBe(true);
      expect(tactile.recommendedMode).toBe("g1");
      expect(tactile.text).toBe("const x = 10;");
    });

    it("recommends Grade 2 UEB Braille for regular prose", () => {
      const doc = createDocumentFromText("This is a simple accessible story about braille.");
      const tactile = documentToTactileText(doc);

      expect(tactile.hasCodeOrMath).toBe(false);
      expect(tactile.recommendedMode).toBe("g2");
    });
  });
});
