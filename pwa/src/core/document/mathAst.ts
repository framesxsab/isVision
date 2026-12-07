/**
 * Zero-dependency recursive-descent LaTeX & MathML Structural AST Parser
 * and Sub-Expression Navigation Helpers for the Structured Reader.
 *
 * Designed for non-visual exploration:
 * - Never throws on empty, incomplete, or malformed LaTeX/MathML input.
 * - Preserves semantic hierarchy (fractions, roots, powers/subscripts,
 *   matrices with row/col coordinates, groups, operators, Greek symbols).
 * - Replaces fragile regex math speech generation with AST traversal.
 */

export type MathNodeKind =
  | "root"
  | "fraction"
  | "sqrt"
  | "superscript"
  | "subscript"
  | "subsup"
  | "group"
  | "matrix"
  | "matrix_row"
  | "matrix_cell"
  | "operator"
  | "symbol"
  | "number"
  | "identifier"
  | "text";

export interface MathNode {
  id: string;
  kind: MathNodeKind;
  label: string;
  latex: string;
  value?: string;
  children: MathNode[];
  meta?: {
    row?: number;
    col?: number;
    numRows?: number;
    numCols?: number;
    delim?: string;
    role?: string;
  };
}

export interface MathNavStepResult {
  path: number[];
  node: MathNode;
  moved: boolean;
}

const OPERATOR_SPEECH: Record<string, string> = {
  "+": "plus",
  "-": "minus",
  "=": "equals",
  "<": "less than",
  ">": "greater than",
  "<=": "less than or equal to",
  ">=": "greater than or equal to",
  "!=": "not equals",
  "/": "over",
  "*": "times",
  ",": "comma",
  ";": "semicolon",
  ":": "colon",
};

const MACRO_OPERATOR_SPEECH: Record<string, string> = {
  pm: "plus or minus",
  mp: "minus or plus",
  times: "times",
  cdot: "times",
  div: "divided by",
  le: "less than or equal to",
  leq: "less than or equal to",
  ge: "greater than or equal to",
  geq: "greater than or equal to",
  neq: "not equals",
  ne: "not equals",
  approx: "approximately equal to",
  equiv: "equivalent to",
  to: "approaches",
  rightarrow: "approaches",
  leftarrow: "from",
  implies: "implies",
  iff: "if and only if",
  in: "in",
  notin: "not in",
  subset: "subset of",
  cup: "union",
  cap: "intersection",
};

const MACRO_SYMBOL_SPEECH: Record<string, string> = {
  alpha: "alpha",
  beta: "beta",
  gamma: "gamma",
  delta: "delta",
  epsilon: "epsilon",
  varepsilon: "epsilon",
  zeta: "zeta",
  eta: "eta",
  theta: "theta",
  vartheta: "theta",
  iota: "iota",
  kappa: "kappa",
  lambda: "lambda",
  mu: "mu",
  nu: "nu",
  xi: "xi",
  pi: "pi",
  rho: "rho",
  sigma: "sigma",
  tau: "tau",
  upsilon: "upsilon",
  phi: "phi",
  varphi: "phi",
  chi: "chi",
  psi: "psi",
  omega: "omega",
  Gamma: "capital gamma",
  Delta: "capital delta",
  Theta: "capital theta",
  Lambda: "capital lambda",
  Xi: "capital xi",
  Pi: "capital pi",
  Sigma: "capital sigma",
  Phi: "capital phi",
  Psi: "capital psi",
  Omega: "capital omega",
  infty: "infinity",
  sum: "sum",
  int: "integral",
  prod: "product",
  lim: "limit",
  partial: "partial",
  nabla: "nabla",
  forall: "for all",
  exists: "there exists",
  sin: "sine",
  cos: "cosine",
  tan: "tangent",
  log: "log",
  ln: "natural log",
  exp: "exp",
};

function unwrapDelimiters(raw: string): string {
  let s = raw.trim();
  if (s.startsWith("$$") && s.endsWith("$$") && s.length >= 4) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith("$") && s.endsWith("$") && s.length >= 2) {
    s = s.slice(1, -1).trim();
  } else if (s.startsWith("\\[") && s.endsWith("\\]") && s.length >= 4) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith("\\(") && s.endsWith("\\)") && s.length >= 4) {
    s = s.slice(2, -2).trim();
  }
  return s;
}

class LatexParser {
  private readonly src: string;
  private pos = 0;
  private nextId = 0;

  constructor(src: string) {
    this.src = src;
  }

  private genId(prefix: string): string {
    this.nextId += 1;
    return `${prefix}_${this.nextId}`;
  }

  private eof(): boolean {
    return this.pos >= this.src.length;
  }

  private peek(offset = 0): string {
    return this.src[this.pos + offset] ?? "";
  }

  private skipWhitespace(): void {
    while (!this.eof() && /\s/.test(this.peek())) {
      this.pos += 1;
    }
  }

  private wrapSequence(nodes: MathNode[], latex: string, label = "Expression"): MathNode {
    if (nodes.length === 0) {
      return {
        id: this.genId("empty"),
        kind: "text",
        label,
        value: "",
        latex,
        children: [],
      };
    }
    if (nodes.length === 1) {
      return nodes[0]!;
    }
    return {
      id: this.genId("grp"),
      kind: "group",
      label,
      latex,
      children: nodes,
    };
  }

  private assignRole(node: MathNode, role: string, fallbackKindLabel?: string): MathNode {
    return {
      ...node,
      label: role,
      meta: {
        ...(node.meta ?? {}),
        role: fallbackKindLabel ? `${role}` : role,
      },
    };
  }

  parseTopLevel(): MathNode {
    const start = this.pos;
    const nodes = this.parseSequence();
    const latex = this.src.slice(start).trim();
    if (nodes.length === 1) {
      return nodes[0]!;
    }
    return {
      id: this.genId("root"),
      kind: "root",
      label: "Full expression",
      latex,
      children: nodes,
    };
  }

  private isAtStop(stopTokens: string[]): boolean {
    if (this.eof()) return true;
    for (const tok of stopTokens) {
      if (this.src.startsWith(tok, this.pos)) {
        return true;
      }
    }
    return false;
  }

  private parseSequence(stopTokens: string[] = []): MathNode[] {
    const nodes: MathNode[] = [];
    while (!this.eof()) {
      this.skipWhitespace();
      if (this.isAtStop(stopTokens)) {
        break;
      }
      const before = this.pos;
      const item = this.parseTerm(stopTokens);
      if (item) {
        nodes.push(item);
      }
      if (this.pos === before && !this.eof()) {
        // Defensive guarantee against infinite loops on malformed tokens.
        const ch = this.src[this.pos] ?? "";
        this.pos += 1;
        if (ch.trim()) {
          nodes.push({
            id: this.genId("txt"),
            kind: "text",
            label: ch,
            value: ch,
            latex: ch,
            children: [],
          });
        }
      }
    }
    return nodes;
  }

  private parseTerm(stopTokens: string[]): MathNode | null {
    const base = this.parseAtom(stopTokens);
    if (!base) return null;

    this.skipWhitespace();
    if (this.isAtStop(stopTokens)) return base;

    let subNode: MathNode | null = null;
    let supNode: MathNode | null = null;
    const termStart = base;

    while (!this.eof()) {
      this.skipWhitespace();
      if (this.isAtStop(stopTokens)) break;
      const ch = this.peek();
      if (ch === "_" && !subNode) {
        this.pos += 1;
        this.skipWhitespace();
        subNode = this.parseRequiredScriptArg();
      } else if (ch === "^" && !supNode) {
        this.pos += 1;
        this.skipWhitespace();
        supNode = this.parseRequiredScriptArg();
      } else {
        break;
      }
    }

    if (!subNode && !supNode) {
      return termStart;
    }

    const baseRole = this.assignRole(base, "Base");
    if (subNode && supNode) {
      const combinedLatex = `${base.latex}_${subNode.latex}^${supNode.latex}`;
      return {
        id: this.genId("subsup"),
        kind: "subsup",
        label: "Indexed power expression",
        latex: combinedLatex,
        children: [
          baseRole,
          this.assignRole(subNode, "Subscript"),
          this.assignRole(supNode, "Exponent"),
        ],
      };
    }

    if (supNode) {
      const combinedLatex = `${base.latex}^{${supNode.latex}}`;
      return {
        id: this.genId("sup"),
        kind: "superscript",
        label: "Power expression",
        latex: combinedLatex,
        children: [baseRole, this.assignRole(supNode, "Exponent")],
      };
    }

    const sub = subNode!;
    return {
      id: this.genId("sub"),
      kind: "subscript",
      label: "Subscript expression",
      latex: `${base.latex}_{${sub.latex}}`,
      children: [baseRole, this.assignRole(sub, "Subscript")],
    };
  }

  private parseRequiredScriptArg(): MathNode {
    this.skipWhitespace();
    if (this.eof()) {
      return {
        id: this.genId("empty"),
        kind: "text",
        label: "Empty",
        value: "",
        latex: "",
        children: [],
      };
    }
    if (this.peek() === "{") {
      return this.parseBraceGroup("Group");
    }
    return (
      this.parseAtom(["}", ")", "]"]) ?? {
        id: this.genId("empty"),
        kind: "text",
        label: "Empty",
        value: "",
        latex: "",
        children: [],
      }
    );
  }

  private parseBraceGroup(label = "Group"): MathNode {
    this.skipWhitespace();
    if (this.peek() !== "{") {
      return this.parseRequiredScriptArg();
    }
    const start = this.pos;
    this.pos += 1; // consume '{'
    const inner = this.parseSequence(["}"]);
    if (this.peek() === "}") {
      this.pos += 1;
    }
    const latex = this.src.slice(start + 1, this.src[this.pos - 1] === "}" ? this.pos - 1 : this.pos).trim();
    return this.wrapSequence(inner, latex, label);
  }

  private parseBracketGroup(): MathNode {
    const start = this.pos;
    this.pos += 1; // consume '['
    const inner = this.parseSequence(["]"]);
    if (this.peek() === "]") {
      this.pos += 1;
    }
    const latex = this.src.slice(start + 1, this.src[this.pos - 1] === "]" ? this.pos - 1 : this.pos).trim();
    return this.wrapSequence(inner, latex, "Root index");
  }

  private parseAtom(stopTokens: string[]): MathNode | null {
    this.skipWhitespace();
    if (this.isAtStop(stopTokens)) return null;

    const start = this.pos;
    const ch = this.peek();

    // Braced group {...}
    if (ch === "{") {
      return this.parseBraceGroup("Grouped expression");
    }

    // Parenthesized group (...)
    if (ch === "(") {
      this.pos += 1;
      const inner = this.parseSequence([")"]);
      if (this.peek() === ")") {
        this.pos += 1;
      }
      const latex = this.src.slice(start, this.pos).trim();
      return {
        id: this.genId("paren"),
        kind: "group",
        label: "Parenthesized group",
        latex,
        children: inner,
        meta: { delim: "(" },
      };
    }

    // Stray closer if encountered directly
    if (ch === "}" || ch === ")" || ch === "]") {
      this.pos += 1;
      return {
        id: this.genId("txt"),
        kind: "text",
        label: ch,
        value: ch,
        latex: ch,
        children: [],
      };
    }

    // Backslash macro
    if (ch === "\\") {
      return this.parseBackslashCommand();
    }

    // Two-character relational operators
    const two = this.src.slice(this.pos, this.pos + 2);
    if (two === "<=" || two === ">=" || two === "!=") {
      this.pos += 2;
      return {
        id: this.genId("op"),
        kind: "operator",
        label: `Operator ${two}`,
        value: two,
        latex: two,
        children: [],
      };
    }

    // Single-character operators
    if (Object.prototype.hasOwnProperty.call(OPERATOR_SPEECH, ch)) {
      this.pos += 1;
      return {
        id: this.genId("op"),
        kind: "operator",
        label: `Operator ${ch}`,
        value: ch,
        latex: ch,
        children: [],
      };
    }

    // Numeric literal (integer or decimal)
    if (/[0-9]/.test(ch)) {
      let num = "";
      while (!this.eof() && /[0-9.]/.test(this.peek())) {
        num += this.peek();
        this.pos += 1;
      }
      return {
        id: this.genId("num"),
        kind: "number",
        label: `Number ${num}`,
        value: num,
        latex: num,
        children: [],
      };
    }

    // Single Latin variable identifier (keeps 2xy -> 2, x, y cleanly separated)
    if (/[a-zA-Z]/.test(ch)) {
      this.pos += 1;
      return {
        id: this.genId("id"),
        kind: "identifier",
        label: `Variable ${ch}`,
        value: ch,
        latex: ch,
        children: [],
      };
    }

    // Any other single printable character
    this.pos += 1;
    return {
      id: this.genId("txt"),
      kind: "text",
      label: ch,
      value: ch,
      latex: ch,
      children: [],
    };
  }

  private parseBackslashCommand(): MathNode {
    const start = this.pos;
    this.pos += 1; // consume '\'
    if (this.eof()) {
      return {
        id: this.genId("txt"),
        kind: "text",
        label: "backslash",
        value: "",
        latex: "\\",
        children: [],
      };
    }

    // Handle escaped punctuation like \{, \}, \, , \; , \|
    const nextChar = this.peek();
    if (!/[a-zA-Z]/.test(nextChar)) {
      this.pos += 1;
      const val = nextChar === "," || nextChar === ";" || nextChar === " " ? "" : nextChar;
      return {
        id: this.genId("sym"),
        kind: "text",
        label: val || "space",
        value: val,
        latex: this.src.slice(start, this.pos),
        children: [],
      };
    }

    let name = "";
    while (!this.eof() && /[a-zA-Z]/.test(this.peek())) {
      name += this.peek();
      this.pos += 1;
    }

    // \left( ... \right) or \left[ ... \right]
    if (name === "left") {
      this.skipWhitespace();
      const openDelim = this.peek();
      if (openDelim === "(" || openDelim === "[") {
        this.pos += 1;
        const closeTok = openDelim === "(" ? "\\right)" : "\\right]";
        const inner = this.parseSequence([closeTok, openDelim === "(" ? ")" : "]"]);
        if (this.src.startsWith(closeTok, this.pos)) {
          this.pos += closeTok.length;
        } else if (this.peek() === (openDelim === "(" ? ")" : "]")) {
          this.pos += 1;
        }
        return {
          id: this.genId("paren"),
          kind: "group",
          label: "Parenthesized group",
          latex: this.src.slice(start, this.pos).trim(),
          children: inner,
          meta: { delim: openDelim },
        };
      }
      if (openDelim === "\\" && this.src.startsWith("\\{", this.pos)) {
        this.pos += 2;
        const inner = this.parseSequence(["\\right\\}"]);
        if (this.src.startsWith("\\right\\}", this.pos)) {
          this.pos += "\\right\\}".length;
        }
        return {
          id: this.genId("brace"),
          kind: "group",
          label: "Braced set",
          latex: this.src.slice(start, this.pos).trim(),
          children: inner,
          meta: { delim: "{" },
        };
      }
    }

    // \frac{num}{den}
    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const numRaw = this.parseBraceGroup("Numerator");
      const denRaw = this.parseBraceGroup("Denominator");
      const num = this.assignRole(numRaw, "Numerator");
      const den = this.assignRole(denRaw, "Denominator");
      return {
        id: this.genId("frac"),
        kind: "fraction",
        label: "Fraction",
        latex: this.src.slice(start, this.pos).trim(),
        children: [num, den],
      };
    }

    // \sqrt[n]{radicand} or \sqrt{radicand}
    if (name === "sqrt") {
      this.skipWhitespace();
      let indexNode: MathNode | null = null;
      if (this.peek() === "[") {
        indexNode = this.assignRole(this.parseBracketGroup(), "Root index");
      }
      const radNode = this.assignRole(this.parseBraceGroup("Radicand"), "Radicand");
      return {
        id: this.genId("sqrt"),
        kind: "sqrt",
        label: indexNode ? "Nth root" : "Square root",
        latex: this.src.slice(start, this.pos).trim(),
        children: indexNode ? [indexNode, radNode] : [radNode],
      };
    }

    // \begin{matrix|pmatrix|bmatrix} ... \end{...}
    if (name === "begin") {
      return this.parseEnvironment(start);
    }

    // Known macro operators
    if (Object.prototype.hasOwnProperty.call(MACRO_OPERATOR_SPEECH, name)) {
      return {
        id: this.genId("op"),
        kind: "operator",
        label: `Operator ${MACRO_OPERATOR_SPEECH[name]}`,
        value: `\\${name}`,
        latex: `\\${name}`,
        children: [],
      };
    }

    // Known Greek / math symbols
    if (Object.prototype.hasOwnProperty.call(MACRO_SYMBOL_SPEECH, name)) {
      return {
        id: this.genId("sym"),
        kind: "symbol",
        label: `Symbol ${MACRO_SYMBOL_SPEECH[name]}`,
        value: `\\${name}`,
        latex: `\\${name}`,
        children: [],
      };
    }

    // Text wrappers like \text{foo}, \mathrm{dx}, \mathbf{v}
    if ((name === "text" || name === "mathrm" || name === "mathbf" || name === "mathit") && this.peek() === "{") {
      return this.parseBraceGroup("Text");
    }

    // Graceful fallback for unrecognized macros — never throw.
    return {
      id: this.genId("txt"),
      kind: "text",
      label: name,
      value: name,
      latex: `\\${name}`,
      children: [],
    };
  }

  private parseEnvironment(startPos: number): MathNode {
    this.skipWhitespace();
    let envName = "matrix";
    if (this.peek() === "{") {
      const closeIdx = this.src.indexOf("}", this.pos + 1);
      if (closeIdx !== -1) {
        envName = this.src.slice(this.pos + 1, closeIdx).trim();
        this.pos = closeIdx + 1;
      }
    }

    const endMarker = `\\end{${envName}}`;
    if (!["matrix", "pmatrix", "bmatrix", "vmatrix", "Bmatrix"].includes(envName.toLowerCase())) {
      const endIdx = this.src.indexOf(endMarker, this.pos);
      const bodyEnd = endIdx === -1 ? this.src.length : endIdx;
      const body = this.src.slice(this.pos, bodyEnd).trim();
      this.pos = endIdx === -1 ? this.src.length : endIdx + endMarker.length;
      return {
        id: this.genId("txt"),
        kind: "text",
        label: envName,
        value: body,
        latex: this.src.slice(startPos, this.pos).trim(),
        children: [],
      };
    }

    const rowNodes: MathNode[] = [];
    let currentCells: MathNode[] = [];
    let rowIdx = 1;
    let colIdx = 1;

    const flushCell = (nodes: MathNode[], cellLatex: string) => {
      const inner = this.wrapSequence(nodes, cellLatex, `Row ${rowIdx}, Column ${colIdx}`);
      currentCells.push({
        id: this.genId("mcell"),
        kind: "matrix_cell",
        label: `Row ${rowIdx}, Column ${colIdx}`,
        latex: cellLatex,
        children: inner.children.length > 0 ? inner.children : [inner],
        meta: { row: rowIdx, col: colIdx, role: `Row ${rowIdx}, Column ${colIdx}` },
      });
      colIdx += 1;
    };

    const flushRow = () => {
      if (currentCells.length === 0) return;
      rowNodes.push({
        id: this.genId("mrow"),
        kind: "matrix_row",
        label: `Row ${rowIdx}`,
        latex: currentCells.map((c) => c.latex).join(" & "),
        children: currentCells,
        meta: { row: rowIdx, role: `Row ${rowIdx}` },
      });
      rowIdx += 1;
      colIdx = 1;
      currentCells = [];
    };

    while (!this.eof()) {
      this.skipWhitespace();
      if (this.src.startsWith(endMarker, this.pos)) {
        this.pos += endMarker.length;
        break;
      }
      const cellStart = this.pos;
      const cellSeq = this.parseSequence(["&", "\\\\", endMarker]);
      const cellLatex = this.src.slice(cellStart, this.pos).trim();
      if (cellSeq.length > 0 || cellLatex.length > 0) {
        flushCell(cellSeq, cellLatex);
      }

      this.skipWhitespace();
      if (this.src.startsWith("&", this.pos)) {
        this.pos += 1;
      } else if (this.src.startsWith("\\\\", this.pos)) {
        this.pos += 2;
        flushRow();
      } else if (this.src.startsWith(endMarker, this.pos)) {
        this.pos += endMarker.length;
        break;
      } else if (this.eof()) {
        break;
      } else {
        this.pos += 1;
      }
    }
    flushRow();

    const numRows = rowNodes.length;
    const numCols = rowNodes[0]?.children.length ?? 0;

    return {
      id: this.genId("matrix"),
      kind: "matrix",
      label: `Matrix (${numRows} by ${numCols})`,
      latex: this.src.slice(startPos, this.pos).trim(),
      children: rowNodes,
      meta: { numRows, numCols },
    };
  }
}

/**
 * Lightweight MathML XML parser so `<math>`, `<mfrac>`, `<msqrt>`, `<msup>`,
 * `<msub>`, `<mtable>` also build structured navigable AST nodes cleanly.
 */
function parseMathMlExpression(raw: string): MathNode {
  let idCounter = 0;
  const genId = (p: string) => `${p}_${++idCounter}`;

  interface TagSlice {
    tag: string;
    inner: string;
    raw: string;
    nextPos: number;
  }

  function extractChildElements(xml: string): TagSlice[] {
    const out: TagSlice[] = [];
    let i = 0;
    while (i < xml.length) {
      const openIdx = xml.indexOf("<", i);
      if (openIdx === -1) break;
      if (xml.startsWith("</", openIdx) || xml.startsWith("<!--", openIdx)) {
        const end = xml.indexOf(">", openIdx);
        i = end === -1 ? xml.length : end + 1;
        continue;
      }
      const closeBracket = xml.indexOf(">", openIdx);
      if (closeBracket === -1) break;
      const head = xml.slice(openIdx + 1, closeBracket).trim();
      const tag = head.split(/\s+/)[0]?.replace(/\/$/, "") ?? "";
      if (!tag) {
        i = closeBracket + 1;
        continue;
      }
      if (head.endsWith("/")) {
        out.push({ tag, inner: "", raw: xml.slice(openIdx, closeBracket + 1), nextPos: closeBracket + 1 });
        i = closeBracket + 1;
        continue;
      }

      // Find matching closing tag accounting for nesting of the same tag name.
      let depth = 1;
      let cursor = closeBracket + 1;
      const openPat = new RegExp(`<${tag}(?:\\s|>)`, "gi");
      const closePat = new RegExp(`</${tag}\\s*>`, "gi");
      while (depth > 0 && cursor < xml.length) {
        openPat.lastIndex = cursor;
        closePat.lastIndex = cursor;
        const nextOpen = openPat.exec(xml);
        const nextClose = closePat.exec(xml);
        if (!nextClose) {
          cursor = xml.length;
          break;
        }
        if (nextOpen && nextOpen.index < nextClose.index) {
          depth += 1;
          cursor = nextOpen.index + nextOpen[0].length;
        } else {
          depth -= 1;
          cursor = nextClose.index + nextClose[0].length;
          if (depth === 0) {
            out.push({
              tag,
              inner: xml.slice(closeBracket + 1, nextClose.index),
              raw: xml.slice(openIdx, cursor),
              nextPos: cursor,
            });
            i = cursor;
            break;
          }
        }
      }
      if (depth > 0) {
        out.push({ tag, inner: xml.slice(closeBracket + 1), raw: xml.slice(openIdx), nextPos: xml.length });
        break;
      }
    }
    return out;
  }

  function decodeText(s: string): string {
    return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  }

  function buildElement(slice: TagSlice): MathNode {
    const t = slice.tag.toLowerCase();
    const childTags = extractChildElements(slice.inner);

    if (t === "mfrac") {
      const children = childTags.slice(0, 2).map((c, idx) => {
        const built = buildElement(c);
        const role = idx === 0 ? "Numerator" : "Denominator";
        return { ...built, label: role, meta: { ...(built.meta ?? {}), role } };
      });
      return {
        id: genId("frac"),
        kind: "fraction",
        label: "Fraction",
        latex: slice.raw,
        children,
      };
    }

    if (t === "msqrt") {
      const innerNodes = childTags.map(buildElement);
      const rad: MathNode =
        innerNodes.length === 1
          ? { ...innerNodes[0]!, label: "Radicand", meta: { ...(innerNodes[0]!.meta ?? {}), role: "Radicand" } }
          : { id: genId("rad"), kind: "group", label: "Radicand", latex: slice.inner, children: innerNodes, meta: { role: "Radicand" } };
      return {
        id: genId("sqrt"),
        kind: "sqrt",
        label: "Square root",
        latex: slice.raw,
        children: [rad],
      };
    }

    if (t === "mroot" && childTags.length >= 2) {
      const rad = { ...buildElement(childTags[0]!), label: "Radicand", meta: { role: "Radicand" } };
      const idx = { ...buildElement(childTags[1]!), label: "Root index", meta: { role: "Root index" } };
      return {
        id: genId("sqrt"),
        kind: "sqrt",
        label: "Nth root",
        latex: slice.raw,
        children: [idx, rad],
      };
    }

    if ((t === "msup" || t === "msub") && childTags.length >= 2) {
      const base = { ...buildElement(childTags[0]!), label: "Base", meta: { role: "Base" } };
      const role = t === "msup" ? "Exponent" : "Subscript";
      const script = { ...buildElement(childTags[1]!), label: role, meta: { role } };
      return {
        id: genId(t),
        kind: t === "msup" ? "superscript" : "subscript",
        label: t === "msup" ? "Power expression" : "Subscript expression",
        latex: slice.raw,
        children: [base, script],
      };
    }

    if (t === "msubsup" && childTags.length >= 3) {
      const base = { ...buildElement(childTags[0]!), label: "Base", meta: { role: "Base" } };
      const sub = { ...buildElement(childTags[1]!), label: "Subscript", meta: { role: "Subscript" } };
      const sup = { ...buildElement(childTags[2]!), label: "Exponent", meta: { role: "Exponent" } };
      return {
        id: genId("subsup"),
        kind: "subsup",
        label: "Indexed power expression",
        latex: slice.raw,
        children: [base, sub, sup],
      };
    }

    if (t === "mtable") {
      const rows = childTags
        .filter((c) => c.tag.toLowerCase() === "mtr")
        .map((rowSlice, rIdx) => {
          const cells = extractChildElements(rowSlice.inner)
            .filter((c) => c.tag.toLowerCase() === "mtd")
            .map((cellSlice, cIdx) => {
              const built = extractChildElements(cellSlice.inner).map(buildElement);
              return {
                id: genId("mcell"),
                kind: "matrix_cell" as const,
                label: `Row ${rIdx + 1}, Column ${cIdx + 1}`,
                latex: cellSlice.raw,
                children:
                  built.length > 0
                    ? built
                    : [
                        {
                          id: genId("txt"),
                          kind: "text" as const,
                          label: decodeText(cellSlice.inner),
                          value: decodeText(cellSlice.inner),
                          latex: cellSlice.inner,
                          children: [],
                        },
                      ],
                meta: { row: rIdx + 1, col: cIdx + 1, role: `Row ${rIdx + 1}, Column ${cIdx + 1}` },
              };
            });
          return {
            id: genId("mrow"),
            kind: "matrix_row" as const,
            label: `Row ${rIdx + 1}`,
            latex: rowSlice.raw,
            children: cells,
            meta: { row: rIdx + 1, role: `Row ${rIdx + 1}` },
          };
        });
      return {
        id: genId("matrix"),
        kind: "matrix",
        label: `Matrix (${rows.length} by ${rows[0]?.children.length ?? 0})`,
        latex: slice.raw,
        children: rows,
        meta: { numRows: rows.length, numCols: rows[0]?.children.length ?? 0 },
      };
    }

    if (t === "mn") {
      const val = decodeText(slice.inner);
      return { id: genId("num"), kind: "number", label: `Number ${val}`, value: val, latex: val, children: [] };
    }
    if (t === "mi") {
      const val = decodeText(slice.inner);
      return { id: genId("id"), kind: "identifier", label: `Variable ${val}`, value: val, latex: val, children: [] };
    }
    if (t === "mo") {
      const val = decodeText(slice.inner);
      return { id: genId("op"), kind: "operator", label: `Operator ${val}`, value: val, latex: val, children: [] };
    }

    const builtChildren = childTags.map(buildElement);
    if (builtChildren.length === 1 && (t === "math" || t === "mrow")) {
      return builtChildren[0]!;
    }
    if (builtChildren.length === 0) {
      const val = decodeText(slice.inner);
      return { id: genId("txt"), kind: "text", label: val || "Expression", value: val, latex: val, children: [] };
    }
    return {
      id: genId(t === "math" ? "root" : "grp"),
      kind: t === "math" ? "root" : "group",
      label: t === "math" ? "Full expression" : "Grouped expression",
      latex: slice.raw,
      children: builtChildren,
    };
  }

  const topTags = extractChildElements(raw);
  if (topTags.length === 0) {
    const clean = decodeText(raw);
    return {
      id: genId("txt"),
      kind: "text",
      label: clean || "Expression",
      value: clean,
      latex: raw,
      children: [],
    };
  }
  if (topTags.length === 1) {
    return buildElement(topTags[0]!);
  }
  return {
    id: genId("root"),
    kind: "root",
    label: "Full expression",
    latex: raw,
    children: topTags.map(buildElement),
  };
}

/**
 * Parses a LaTeX or MathML mathematical expression into a navigable AST.
 * Never throws, even on empty or malformed input.
 */
export function parseMathExpression(raw: string): MathNode {
  if (!raw || typeof raw !== "string") {
    return {
      id: "empty_0",
      kind: "text",
      label: "Empty expression",
      value: "",
      latex: "",
      children: [],
    };
  }

  const trimmed = unwrapDelimiters(raw);
  if (!trimmed) {
    return {
      id: "empty_0",
      kind: "text",
      label: "Empty expression",
      value: "",
      latex: "",
      children: [],
    };
  }

  if (
    trimmed.includes("<math") ||
    trimmed.includes("<mfrac") ||
    trimmed.includes("<msup") ||
    trimmed.includes("<msub") ||
    trimmed.includes("<msqrt") ||
    trimmed.includes("<mtable")
  ) {
    return parseMathMlExpression(trimmed);
  }

  return new LatexParser(trimmed).parseTopLevel();
}

function speakLeafValue(node: MathNode): string {
  const val = node.value ?? "";
  if (node.kind === "operator") {
    if (val.startsWith("\\")) {
      const key = val.slice(1);
      return MACRO_OPERATOR_SPEECH[key] ?? key;
    }
    return OPERATOR_SPEECH[val] ?? val;
  }
  if (node.kind === "symbol") {
    const key = val.startsWith("\\") ? val.slice(1) : val;
    return MACRO_SYMBOL_SPEECH[key] ?? key;
  }
  return val;
}

/**
 * Converts any `MathNode` (root or zoomed sub-expression) into natural spoken language.
 */
export function mathNodeToSpeech(node: MathNode): string {
  switch (node.kind) {
    case "number":
    case "identifier":
    case "text":
      return (node.value ?? "").trim();

    case "operator":
    case "symbol":
      return speakLeafValue(node);

    case "fraction": {
      const [num, den] = node.children;
      const numSpeech = num ? mathNodeToSpeech(num) : "";
      const denSpeech = den ? mathNodeToSpeech(den) : "";
      return `fraction ${numSpeech} over ${denSpeech}`.replace(/\s+/g, " ").trim();
    }

    case "sqrt": {
      if (node.children.length >= 2) {
        const indexSpeech = mathNodeToSpeech(node.children[0]!);
        const radSpeech = mathNodeToSpeech(node.children[1]!);
        return `${indexSpeech} root of ${radSpeech}`.replace(/\s+/g, " ").trim();
      }
      const rad = node.children[0] ? mathNodeToSpeech(node.children[0]!) : "";
      return `square root of ${rad}`.replace(/\s+/g, " ").trim();
    }

    case "superscript": {
      const [base, exp] = node.children;
      const baseSpeech = base ? mathNodeToSpeech(base) : "";
      const expSpeech = exp ? mathNodeToSpeech(exp) : "";
      const expVal = exp?.value?.trim() ?? expSpeech;
      if (expVal === "2") return `${baseSpeech} squared`.trim();
      if (expVal === "3") return `${baseSpeech} cubed`.trim();
      return `${baseSpeech} to the power of ${expSpeech}`.replace(/\s+/g, " ").trim();
    }

    case "subscript": {
      const [base, sub] = node.children;
      const baseSpeech = base ? mathNodeToSpeech(base) : "";
      const subSpeech = sub ? mathNodeToSpeech(sub) : "";
      const baseKey = base?.value?.trim();
      if (baseKey === "\\sum") return `sum from ${subSpeech} of`.replace(/\s+/g, " ").trim();
      if (baseKey === "\\int") return `integral from ${subSpeech} of`.replace(/\s+/g, " ").trim();
      if (baseKey === "\\lim") return `limit as ${subSpeech} of`.replace(/\s+/g, " ").trim();
      return `${baseSpeech} sub ${subSpeech}`.replace(/\s+/g, " ").trim();
    }

    case "subsup": {
      const [base, sub, exp] = node.children;
      const baseSpeech = base ? mathNodeToSpeech(base) : "";
      const subSpeech = sub ? mathNodeToSpeech(sub) : "";
      const expSpeech = exp ? mathNodeToSpeech(exp) : "";
      const baseKey = base?.value?.trim();
      if (baseKey === "\\sum") {
        return `sum from ${subSpeech} to ${expSpeech} of`.replace(/\s+/g, " ").trim();
      }
      if (baseKey === "\\int") {
        return `integral from ${subSpeech} to ${expSpeech} of`.replace(/\s+/g, " ").trim();
      }
      const expVal = exp?.value?.trim() ?? expSpeech;
      if (expVal === "2") return `${baseSpeech} sub ${subSpeech} squared`.replace(/\s+/g, " ").trim();
      if (expVal === "3") return `${baseSpeech} sub ${subSpeech} cubed`.replace(/\s+/g, " ").trim();
      return `${baseSpeech} sub ${subSpeech} to the power of ${expSpeech}`.replace(/\s+/g, " ").trim();
    }

    case "matrix": {
      const numRows = node.meta?.numRows ?? node.children.length;
      const numCols = node.meta?.numCols ?? (node.children[0]?.children.length ?? 0);
      const rowDescriptions = node.children.map((rowNode, rIdx) => {
        const cellTexts = rowNode.children.map((cell) => mathNodeToSpeech(cell));
        return `row ${rowNode.meta?.row ?? rIdx + 1}: ${cellTexts.join(", ")}`;
      });
      return `matrix with ${numRows} rows and ${numCols} columns: ${rowDescriptions.join("; ")}`
        .replace(/\s+/g, " ")
        .trim();
    }

    case "matrix_row": {
      const cells = node.children.map((cell) => mathNodeToSpeech(cell));
      return `row ${node.meta?.row ?? ""}: ${cells.join(", ")}`.replace(/\s+/g, " ").trim();
    }

    case "matrix_cell": {
      return node.children.map(mathNodeToSpeech).join(" ").replace(/\s+/g, " ").trim();
    }

    case "group":
    case "root": {
      if (node.children.length === 0) {
        return (node.value ?? "").trim();
      }
      const joined = node.children.map(mathNodeToSpeech).filter(Boolean).join(" ");
      if (node.meta?.delim === "(") {
        return `open parenthesis ${joined} close parenthesis`.replace(/\s+/g, " ").trim();
      }
      return joined.replace(/\s+/g, " ").trim();
    }
  }
}

/**
 * Resolves a node from `root` along `path` (clamping invalid indices safely).
 */
export function getNodeAtPath(root: MathNode, path: number[]): MathNode {
  let curr = root;
  for (const idx of path) {
    if (idx >= 0 && idx < curr.children.length) {
      curr = curr.children[idx]!;
    } else {
      break;
    }
  }
  return curr;
}

function getParentAtPath(root: MathNode, path: number[]): MathNode | null {
  if (path.length === 0) return null;
  return getNodeAtPath(root, path.slice(0, -1));
}

/**
 * True if the node at `path` has at least one child sub-expression to zoom into.
 */
export function canZoomIn(root: MathNode, path: number[]): boolean {
  const node = getNodeAtPath(root, path);
  return node.children.length > 0;
}

export function mathZoomIn(root: MathNode, path: number[]): MathNavStepResult {
  const curr = getNodeAtPath(root, path);
  if (curr.children.length === 0) {
    return { path, node: curr, moved: false };
  }
  const nextPath = [...path, 0];
  return { path: nextPath, node: curr.children[0]!, moved: true };
}

export function mathStepOut(root: MathNode, path: number[]): MathNavStepResult {
  if (path.length === 0) {
    return { path, node: root, moved: false };
  }
  const nextPath = path.slice(0, -1);
  return { path: nextPath, node: getNodeAtPath(root, nextPath), moved: true };
}

export function mathNextSibling(root: MathNode, path: number[]): MathNavStepResult {
  if (path.length === 0) {
    return { path, node: root, moved: false };
  }
  const parent = getParentAtPath(root, path);
  if (!parent) return { path, node: root, moved: false };
  const idx = path[path.length - 1]!;
  if (idx + 1 >= parent.children.length) {
    return { path, node: getNodeAtPath(root, path), moved: false };
  }
  const nextPath = [...path.slice(0, -1), idx + 1];
  return { path: nextPath, node: parent.children[idx + 1]!, moved: true };
}

export function mathPrevSibling(root: MathNode, path: number[]): MathNavStepResult {
  if (path.length === 0) {
    return { path, node: root, moved: false };
  }
  const parent = getParentAtPath(root, path);
  if (!parent) return { path, node: root, moved: false };
  const idx = path[path.length - 1]!;
  if (idx - 1 < 0) {
    return { path, node: getNodeAtPath(root, path), moved: false };
  }
  const nextPath = [...path.slice(0, -1), idx - 1];
  return { path: nextPath, node: parent.children[idx - 1]!, moved: true };
}

/**
 * Generates an accessible breadcrumb announcement for the current AST path,
 * e.g. `"Numerator of fraction, level 1"` or `"Row 1, Column 2 of matrix, level 2"`.
 */
export function formatMathBreadcrumb(root: MathNode, path: number[]): string {
  const depth = path.length;
  if (depth === 0) {
    return "Full expression, level 0";
  }

  const node = getNodeAtPath(root, path);
  const parent = getParentAtPath(root, path);

  if (parent) {
    switch (parent.kind) {
      case "fraction": {
        const part = node.meta?.role ?? (path[path.length - 1] === 0 ? "Numerator" : "Denominator");
        return `${part} of fraction, level ${depth}`;
      }
      case "sqrt": {
        const hasIndex = parent.children.length >= 2;
        const defaultRole = hasIndex
          ? path[path.length - 1] === 0
            ? "Root index"
            : "Radicand"
          : "Radicand";
        const part = node.meta?.role ?? defaultRole;
        return `${part} of ${hasIndex ? "root" : "square root"}, level ${depth}`;
      }
      case "superscript":
      case "subscript":
      case "subsup": {
        const part = node.meta?.role ?? node.label;
        const container =
          parent.kind === "superscript"
            ? "power"
            : parent.kind === "subscript"
              ? "subscript expression"
              : "indexed power";
        return `${part} of ${container}, level ${depth}`;
      }
      case "matrix":
        return `${node.label} of matrix, level ${depth}`;
      case "matrix_row":
        return `${node.label} of matrix, level ${depth}`;
      default: {
        const idx = (path[path.length - 1] ?? 0) + 1;
        const total = parent.children.length;
        return `${node.label} (part ${idx} of ${total}), level ${depth}`;
      }
    }
  }

  return `${node.label}, level ${depth}`;
}
