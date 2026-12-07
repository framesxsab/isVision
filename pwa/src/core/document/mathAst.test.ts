import { describe, expect, it } from "vitest";
import {
  canZoomIn,
  formatMathBreadcrumb,
  getNodeAtPath,
  mathNextSibling,
  mathNodeToSpeech,
  mathPrevSibling,
  mathStepOut,
  mathZoomIn,
  parseMathExpression,
} from "./mathAst";

describe("mathAst", () => {
  it("parses nested fractions and preserves recursive structure and zoom navigation", () => {
    const ast = parseMathExpression(String.raw`\frac{a + \frac{1}{b}}{c^2}`);
    expect(ast.kind).toBe("fraction");
    expect(ast.children).toHaveLength(2);
    expect(mathNodeToSpeech(ast)).toContain("fraction a plus fraction 1 over b over c squared");

    // Root -> Zoom into Numerator (level 1)
    let path: number[] = [];
    expect(formatMathBreadcrumb(ast, path)).toBe("Full expression, level 0");
    expect(canZoomIn(ast, path)).toBe(true);

    const z1 = mathZoomIn(ast, path);
    expect(z1.moved).toBe(true);
    path = z1.path;
    expect(path).toEqual([0]);
    expect(formatMathBreadcrumb(ast, path)).toBe("Numerator of fraction, level 1");
    expect(mathNodeToSpeech(z1.node)).toBe("a plus fraction 1 over b");

    // Sibling right -> Denominator (level 1, which is c^2)
    const sRight = mathNextSibling(ast, path);
    expect(sRight.moved).toBe(true);
    expect(sRight.path).toEqual([1]);
    expect(formatMathBreadcrumb(ast, sRight.path)).toBe("Denominator of fraction, level 1");
    expect(mathNodeToSpeech(sRight.node)).toBe("c squared");

    // Zoom into Denominator (c^2 -> Base c, Exponent 2)
    const zDenBase = mathZoomIn(ast, sRight.path);
    expect(zDenBase.moved).toBe(true);
    expect(zDenBase.path).toEqual([1, 0]);
    expect(formatMathBreadcrumb(ast, zDenBase.path)).toBe("Base of power, level 2");
    expect(mathNodeToSpeech(zDenBase.node)).toBe("c");

    const zDenExp = mathNextSibling(ast, zDenBase.path);
    expect(zDenExp.moved).toBe(true);
    expect(formatMathBreadcrumb(ast, zDenExp.path)).toBe("Exponent of power, level 2");
    expect(mathNodeToSpeech(zDenExp.node)).toBe("2");

    // Sibling left from Numerator should not move; stepping into inner \frac{1}{b}
    const zNumChild = mathZoomIn(ast, path); // 'a'
    const plusNode = mathNextSibling(ast, zNumChild.path); // '+'
    const innerFrac = mathNextSibling(ast, plusNode.path); // '\frac{1}{b}'
    expect(innerFrac.node.kind).toBe("fraction");

    const innerNum = mathZoomIn(ast, innerFrac.path);
    expect(innerNum.moved).toBe(true);
    expect(formatMathBreadcrumb(ast, innerNum.path)).toBe("Numerator of fraction, level 3");
    expect(mathNodeToSpeech(innerNum.node)).toBe("1");

    // Step out returns step-by-step back up
    const out1 = mathStepOut(ast, innerNum.path);
    expect(out1.path).toEqual(innerFrac.path);
    const prev = mathPrevSibling(ast, innerNum.path);
    expect(prev.moved).toBe(false);
  });

  it("parses square roots and nth roots cleanly", () => {
    const sq = parseMathExpression(String.raw`\sqrt{x + 1}`);
    expect(sq.kind).toBe("sqrt");
    expect(mathNodeToSpeech(sq)).toBe("square root of x plus 1");
    const rad = mathZoomIn(sq, []);
    expect(formatMathBreadcrumb(sq, rad.path)).toBe("Radicand of square root, level 1");

    const nth = parseMathExpression(String.raw`\sqrt[3]{27}`);
    expect(nth.kind).toBe("sqrt");
    expect(nth.children).toHaveLength(2);
    expect(mathNodeToSpeech(nth)).toBe("3 root of 27");
    const idx = mathZoomIn(nth, []);
    expect(formatMathBreadcrumb(nth, idx.path)).toBe("Root index of root, level 1");
    const nthRad = mathNextSibling(nth, idx.path);
    expect(formatMathBreadcrumb(nth, nthRad.path)).toBe("Radicand of root, level 1");
  });

  it("parses exponents, subscripts, indexed powers, Greek symbols, and operators", () => {
    const ast = parseMathExpression(String.raw`x_i^2 + \alpha \cdot \theta \neq \pi`);
    const speech = mathNodeToSpeech(ast);
    expect(speech).toContain("x sub i squared");
    expect(speech).toContain("plus alpha times theta not equals pi");

    const simple = parseMathExpression("x^2 + y^3 = z^n");
    expect(mathNodeToSpeech(simple)).toBe("x squared plus y cubed equals z to the power of n");
  });

  it("parses 2x2 matrices with row and column coordinates", () => {
    const ast = parseMathExpression(String.raw`\begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix}`);
    expect(ast.kind).toBe("matrix");
    expect(ast.meta?.numRows).toBe(2);
    expect(ast.meta?.numCols).toBe(2);
    expect(mathNodeToSpeech(ast)).toBe(
      "matrix with 2 rows and 2 columns: row 1: 1, 2; row 2: 3, 4"
    );

    const row1 = mathZoomIn(ast, []);
    expect(row1.path).toEqual([0]);
    expect(formatMathBreadcrumb(ast, row1.path)).toBe("Row 1 of matrix, level 1");

    const cell11 = mathZoomIn(ast, row1.path);
    expect(formatMathBreadcrumb(ast, cell11.path)).toBe("Row 1, Column 1 of matrix, level 2");
    expect(mathNodeToSpeech(cell11.node)).toBe("1");

    const cell12 = mathNextSibling(ast, cell11.path);
    expect(formatMathBreadcrumb(ast, cell12.path)).toBe("Row 1, Column 2 of matrix, level 2");
    expect(mathNodeToSpeech(cell12.node)).toBe("2");

    const row2 = mathNextSibling(ast, row1.path);
    const cell22 = getNodeAtPath(ast, [...row2.path, 1]);
    expect(cell22.meta?.row).toBe(2);
    expect(cell22.meta?.col).toBe(2);
    expect(mathNodeToSpeech(cell22)).toBe("4");
  });

  it("parses MathML markup into navigable AST nodes", () => {
    const ast = parseMathExpression("<math><mfrac><mi>a</mi><mi>b</mi></mfrac></math>");
    expect(ast.kind).toBe("fraction");
    expect(mathNodeToSpeech(ast)).toBe("fraction a over b");
    const num = mathZoomIn(ast, []);
    expect(formatMathBreadcrumb(ast, num.path)).toBe("Numerator of fraction, level 1");
    expect(mathNodeToSpeech(num.node)).toBe("a");
  });

  it("falls back gracefully on empty, unknown macros, and malformed LaTeX without throwing", () => {
    expect(mathNodeToSpeech(parseMathExpression(""))).toBe("");
    expect(() => parseMathExpression(String.raw`\frac{a}{`)).not.toThrow();
    expect(() => parseMathExpression(String.raw`\sqrt[3{broken}`)).not.toThrow();
    expect(() => parseMathExpression(String.raw`\begin{matrix} 1 & 2`)).not.toThrow();

    const unknown = parseMathExpression(String.raw`\unknownmacro{x}`);
    expect(mathNodeToSpeech(unknown)).toContain("unknownmacro");
    expect(mathNodeToSpeech(unknown)).toContain("x");
  });
});
