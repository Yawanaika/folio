import "server-only";

export interface MathHastNode {
  type: "element" | "text";
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: MathHastNode[];
}

function el(
  tagName: string,
  children: MathHastNode[] = [],
  properties: Record<string, unknown> = {},
): MathHastNode {
  return { type: "element", tagName, properties, children };
}

function txt(value: string): MathHastNode {
  return { type: "text", value };
}

const GREEK_MAP: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ϵ",
  varepsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  varpi: "ϖ",
  rho: "ρ",
  varrho: "ϱ",
  sigma: "σ",
  varsigma: "ς",
  tau: "τ",
  upsilon: "υ",
  phi: "ϕ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Upsilon: "Υ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
  infty: "∞",
  partial: "∂",
  nabla: "∇",
  hbar: "ℏ",
  ell: "ℓ",
  aleph: "ℵ",
  emptyset: "∅",
  varnothing: "∅",
  Re: "ℜ",
  Im: "ℑ",
};

const BIG_OPS: Record<string, string> = {
  sum: "∑",
  prod: "∏",
  coprod: "∐",
  int: "∫",
  iint: "∬",
  iiint: "∭",
  oint: "∮",
  bigcup: "⋃",
  bigcap: "⋂",
  bigoplus: "⨁",
  bigotimes: "⨂",
  bigvee: "⋁",
  bigwedge: "⋀",
  lim: "lim",
  limsup: "lim sup",
  liminf: "lim inf",
  sup: "sup",
  inf: "inf",
  max: "max",
  min: "min",
  argmax: "arg max",
  argmin: "arg min",
};

const NAMED_FUNCS = new Set([
  "sin",
  "cos",
  "tan",
  "cot",
  "sec",
  "csc",
  "arcsin",
  "arccos",
  "arctan",
  "sinh",
  "cosh",
  "tanh",
  "log",
  "ln",
  "lg",
  "exp",
  "det",
  "dim",
  "gcd",
  "hom",
  "ker",
  "deg",
  "arg",
  "Pr",
  "mod",
]);

const OPERATOR_MAP: Record<string, string> = {
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  neq: "≠",
  ne: "≠",
  approx: "≈",
  equiv: "≡",
  sim: "∼",
  simeq: "≃",
  cong: "≅",
  propto: "∝",
  ll: "≪",
  gg: "≫",
  pm: "±",
  mp: "∓",
  times: "×",
  div: "÷",
  cdot: "·",
  cdots: "⋯",
  ldots: "…",
  dots: "…",
  vdots: "⋮",
  ddots: "⋱",
  circ: "∘",
  bullet: "•",
  star: "⋆",
  ast: "∗",
  oplus: "⊕",
  otimes: "⊗",
  ominus: "⊖",
  odot: "⊙",
  cap: "∩",
  cup: "∪",
  setminus: "∖",
  in: "∈",
  notin: "∉",
  ni: "∋",
  subset: "⊂",
  subseteq: "⊆",
  supset: "⊃",
  supseteq: "⊇",
  forall: "∀",
  exists: "∃",
  nexists: "∄",
  neg: "¬",
  lnot: "¬",
  land: "∧",
  wedge: "∧",
  lor: "∨",
  vee: "∨",
  top: "⊤",
  bot: "⊥",
  perp: "⊥",
  parallel: "∥",
  angle: "∠",
  triangle: "△",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  leftrightarrow: "↔",
  Rightarrow: "⇒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  iff: "⟺",
  implies: "⟹",
  mapsto: "↦",
  uparrow: "↑",
  downarrow: "↓",
  langle: "⟨",
  rangle: "⟩",
  lceil: "⌈",
  rceil: "⌉",
  lfloor: "⌊",
  rfloor: "⌋",
  mid: "|",
  Vert: "‖",
  "|": "‖",
  "{": "{",
  "}": "}",
  "%": "%",
  _: "_",
  "#": "#",
  "&": "&",
  $: "$",
};

const ACCENT_MAP: Record<string, string> = {
  hat: "^",
  widehat: "^",
  bar: "¯",
  overline: "¯",
  vec: "→",
  tilde: "~",
  widetilde: "~",
  dot: "˙",
  ddot: "¨",
  check: "ˇ",
  breve: "˘",
};

const BLACKBOARD_MAP: Record<string, string> = {
  N: "ℕ",
  Z: "ℤ",
  Q: "ℚ",
  R: "ℝ",
  C: "ℂ",
  P: "ℙ",
  E: "𝔼",
  F: "𝔽",
  H: "ℍ",
  I: "𝕀",
};

const MATRIX_FENCES: Record<string, [string, string]> = {
  matrix: ["", ""],
  pmatrix: ["(", ")"],
  bmatrix: ["[", "]"],
  Bmatrix: ["{", "}"],
  vmatrix: ["|", "|"],
  Vmatrix: ["‖", "‖"],
  cases: ["{", ""],
  aligned: ["", ""],
  align: ["", ""],
  "align*": ["", ""],
  gathered: ["", ""],
};

type Token =
  | { type: "cmd"; value: string }
  | { type: "num"; value: string }
  | { type: "ident"; value: string }
  | { type: "sym"; value: string }
  | { type: "space" };

function tokenizeLatex(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = src.length;
  while (i < len) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      while (i < len && /\s/.test(src[i]!)) i += 1;
      tokens.push({ type: "space" });
      continue;
    }
    if (ch === "\\") {
      i += 1;
      if (i >= len) break;
      const next = src[i]!;
      if (/[A-Za-z]/.test(next)) {
        let name = "";
        while (i < len && /[A-Za-z*]/.test(src[i]!)) {
          name += src[i]!;
          i += 1;
        }
        tokens.push({ type: "cmd", value: name });
      } else {
        tokens.push({ type: "cmd", value: next });
        i += 1;
      }
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let num = "";
      while (i < len && /[0-9.]/.test(src[i]!)) {
        num += src[i]!;
        i += 1;
      }
      tokens.push({ type: "num", value: num });
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      tokens.push({ type: "ident", value: ch });
      i += 1;
      continue;
    }
    tokens.push({ type: "sym", value: ch });
    i += 1;
  }
  return tokens;
}

class LatexParser {
  private pos = 0;
  private depth = 0;
  private readonly tokens: Token[];
  private readonly displayMode: boolean;

  constructor(tokens: Token[], displayMode: boolean) {
    this.tokens = tokens;
    this.displayMode = displayMode;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private isSym(value: string): boolean {
    const t = this.tokens[this.pos];
    return t?.type === "sym" && t.value === value;
  }

  private isCmd(value: string): boolean {
    const t = this.tokens[this.pos];
    return t?.type === "cmd" && t.value === value;
  }

  private skipSpaces() {
    while (this.peek()?.type === "space") this.pos += 1;
  }

  private next(): Token | undefined {
    const t = this.tokens[this.pos];
    if (t) this.pos += 1;
    return t;
  }

  private consumeRawTextGroup(): string {
    this.skipSpaces();
    const first = this.peek();
    if (!first) return "";
    if (first.type === "sym" && first.value === "{") {
      this.next();
      let depth = 1;
      let out = "";
      while (this.pos < this.tokens.length && depth > 0) {
        const t = this.next()!;
        if (t.type === "sym" && t.value === "{") {
          depth += 1;
          out += "{";
        } else if (t.type === "sym" && t.value === "}") {
          depth -= 1;
          if (depth > 0) out += "}";
        } else if (t.type === "space") {
          out += " ";
        } else if (t.type === "cmd") {
          out += OPERATOR_MAP[t.value] ?? GREEK_MAP[t.value] ?? t.value;
        } else {
          out += t.value;
        }
      }
      return out;
    }
    const single = this.next()!;
    return single.type === "space" ? " " : single.value;
  }

  parseSequence(stopCheck?: (t: Token) => boolean): MathHastNode[] {
    if (this.depth > 32) return [];
    this.depth += 1;
    const nodes: MathHastNode[] = [];
    while (this.pos < this.tokens.length) {
      this.skipSpaces();
      const t = this.peek();
      if (!t) break;
      if (stopCheck && stopCheck(t)) break;
      if (t.type === "sym" && t.value === "}") break;
      if (t.type === "cmd" && (t.value === "right" || t.value === "end")) break;
      const item = this.parseScriptedAtom();
      if (item) nodes.push(item);
    }
    this.depth -= 1;
    return nodes;
  }

  private wrapRow(nodes: MathHastNode[]): MathHastNode {
    if (nodes.length === 0) return el("mrow");
    if (nodes.length === 1) return nodes[0]!;
    return el("mrow", nodes);
  }

  private parseGroupOrAtom(): MathHastNode {
    if (this.depth > 32) return el("mrow");
    this.depth += 1;
    try {
      this.skipSpaces();
      const t = this.peek();
      if (!t) return el("mrow");
      if (t.type === "sym" && t.value === "{") {
        this.next();
        const inner = this.parseSequence();
        if (this.isSym("}")) {
          this.next();
        }
        return this.wrapRow(inner);
      }
      return this.parseAtom() ?? el("mrow");
    } finally {
      this.depth -= 1;
    }
  }

  private parseScriptedAtom(): MathHastNode | null {
    const base = this.parseAtom();
    if (!base) return null;

    let sub: MathHastNode | null = null;
    let sup: MathHastNode | null = null;

    while (this.pos < this.tokens.length) {
      this.skipSpaces();
      const next = this.peek();
      if (!next || next.type !== "sym") break;
      if (next.value === "_" && !sub) {
        this.next();
        sub = this.parseGroupOrAtom();
      } else if (next.value === "^" && !sup) {
        this.next();
        sup = this.parseGroupOrAtom();
      } else if (next.value === "'") {
        let primes = "";
        while (this.isSym("'")) {
          this.next();
          primes += "′";
        }
        const primeNode = el("mo", [txt(primes)]);
        sup = sup ? el("mrow", [sup, primeNode]) : primeNode;
      } else {
        break;
      }
    }

    const isBigOp =
      base.tagName === "mo" &&
      Boolean(base.properties?.["data-bigop"]) &&
      this.displayMode;

    if (sub && sup) {
      return el(isBigOp ? "munderover" : "msubsup", [base, sub, sup]);
    }
    if (sub) {
      return el(isBigOp ? "munder" : "msub", [base, sub]);
    }
    if (sup) {
      return el(isBigOp ? "mover" : "msup", [base, sup]);
    }
    return base;
  }

  private parseDelimiterToken(): string {
    this.skipSpaces();
    const t = this.next();
    if (!t || t.type === "space") return "";
    if (t.type === "sym" && t.value === ".") return "";
    if (t.type === "cmd") {
      return OPERATOR_MAP[t.value] ?? t.value;
    }
    return t.value;
  }

  private parseEnvironment(envName: string): MathHastNode {
    const rows: MathHastNode[][] = [];
    let currentRow: MathHastNode[] = [];

    while (this.pos < this.tokens.length) {
      const cell = this.parseSequence(
        (t) =>
          (t.type === "sym" && t.value === "&") ||
          (t.type === "cmd" && (t.value === "\\" || t.value === "end")),
      );
      currentRow.push(el("mtd", [this.wrapRow(cell)]));

      this.skipSpaces();
      const sep = this.peek();
      if (!sep) break;
      if (sep.type === "sym" && sep.value === "&") {
        this.next();
        continue;
      }
      if (sep.type === "cmd" && sep.value === "\\") {
        this.next();
        rows.push(currentRow);
        currentRow = [];
        continue;
      }
      if (sep.type === "cmd" && sep.value === "end") {
        this.next();
        this.consumeRawTextGroup();
        break;
      }
      break;
    }

    if (currentRow.length > 0) {
      rows.push(currentRow);
    }

    const table = el(
      "mtable",
      rows.map((cells) => el("mtr", cells)),
      envName === "cases" ? { columnalign: "left left" } : {},
    );

    const [openFence, closeFence] = MATRIX_FENCES[envName] ?? ["", ""];
    if (!openFence && !closeFence) return table;
    const wrapped: MathHastNode[] = [];
    if (openFence) {
      wrapped.push(el("mo", [txt(openFence)], { stretchy: "true", fence: "true" }));
    }
    wrapped.push(table);
    if (closeFence) {
      wrapped.push(el("mo", [txt(closeFence)], { stretchy: "true", fence: "true" }));
    }
    return el("mrow", wrapped);
  }

  private parseAtom(): MathHastNode | null {
    this.skipSpaces();
    const t = this.peek();
    if (!t) return null;

    if (t.type === "sym" && t.value === "{") {
      this.next();
      const inner = this.parseSequence();
      if (this.isSym("}")) {
        this.next();
      }
      return this.wrapRow(inner);
    }

    this.next();

    if (t.type === "num") {
      return el("mn", [txt(t.value)]);
    }

    if (t.type === "ident") {
      return el("mi", [txt(t.value)]);
    }

    if (t.type === "sym") {
      if (t.value === "-" || t.value === "+" || t.value === "=" || t.value === "<" || t.value === ">" || t.value === "," || t.value === ";" || t.value === ":" || t.value === "!" || t.value === "/" || t.value === "*" || t.value === "(" || t.value === ")" || t.value === "[" || t.value === "]" || t.value === "|") {
        return el("mo", [txt(t.value === "-" ? "−" : t.value)]);
      }
      return el("mo", [txt(t.value)]);
    }

    if (t.type === "cmd") {
      const cmd = t.value;

      if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
        const num = this.parseGroupOrAtom();
        const den = this.parseGroupOrAtom();
        return el("mfrac", [num, den]);
      }

      if (cmd === "binom" || cmd === "dbinom" || cmd === "tbinom") {
        const top = this.parseGroupOrAtom();
        const bot = this.parseGroupOrAtom();
        return el("mrow", [
          el("mo", [txt("(")], { stretchy: "true" }),
          el("mfrac", [top, bot], { linethickness: "0" }),
          el("mo", [txt(")")], { stretchy: "true" }),
        ]);
      }

      if (cmd === "sqrt") {
        this.skipSpaces();
        if (this.isSym("[")) {
          this.next();
          const idxNodes = this.parseSequence(
            (tok) => tok.type === "sym" && tok.value === "]",
          );
          if (this.isSym("]")) {
            this.next();
          }
          const radicand = this.parseGroupOrAtom();
          return el("mroot", [radicand, this.wrapRow(idxNodes)]);
        }
        const radicand = this.parseGroupOrAtom();
        return el("msqrt", [radicand]);
      }

      if (cmd === "left") {
        const openDelim = this.parseDelimiterToken();
        const inner = this.parseSequence(
          (tok) => tok.type === "cmd" && tok.value === "right",
        );
        let closeDelim = "";
        if (this.isCmd("right")) {
          this.next();
          closeDelim = this.parseDelimiterToken();
        }
        const children: MathHastNode[] = [];
        if (openDelim) {
          children.push(el("mo", [txt(openDelim)], { stretchy: "true" }));
        }
        children.push(...inner);
        if (closeDelim) {
          children.push(el("mo", [txt(closeDelim)], { stretchy: "true" }));
        }
        return el("mrow", children);
      }

      if (cmd === "begin") {
        const envName = this.consumeRawTextGroup().trim();
        return this.parseEnvironment(envName);
      }

      if (cmd === "text" || cmd === "mbox" || cmd === "operatorname") {
        const raw = this.consumeRawTextGroup();
        return el(cmd === "operatorname" ? "mo" : "mtext", [txt(raw)]);
      }

      if (cmd === "mathrm" || cmd === "mathbf" || cmd === "mathit" || cmd === "mathsf" || cmd === "mathcal") {
        const variantMap: Record<string, string> = {
          mathrm: "normal",
          mathbf: "bold",
          mathit: "italic",
          mathsf: "sans-serif",
          mathcal: "script",
        };
        const content = this.parseGroupOrAtom();
        return el("mrow", [content], { mathvariant: variantMap[cmd] });
      }

      if (cmd === "mathbb") {
        const raw = this.consumeRawTextGroup().trim();
        const mapped = [...raw]
          .map((c) => BLACKBOARD_MAP[c] ?? c)
          .join("");
        return el("mi", [txt(mapped)], { mathvariant: "double-struck" });
      }

      if (cmd === "underline") {
        const inner = this.parseGroupOrAtom();
        return el("munder", [inner, el("mo", [txt("_")], { stretchy: "true" })]);
      }

      if (ACCENT_MAP[cmd]) {
        const inner = this.parseGroupOrAtom();
        return el(
          "mover",
          [inner, el("mo", [txt(ACCENT_MAP[cmd]!)], { stretchy: "true" })],
          { accent: "true" },
        );
      }

      if (cmd === "quad" || cmd === "qquad" || cmd === "," || cmd === ";" || cmd === ":" || cmd === " ") {
        const widthMap: Record<string, string> = {
          ",": "0.17em",
          ":": "0.22em",
          ";": "0.28em",
          " ": "0.25em",
          quad: "1em",
          qquad: "2em",
        };
        return el("mspace", [], { width: widthMap[cmd] ?? "0.25em" });
      }

      if (cmd === "!" || cmd === "limits" || cmd === "nolimits" || cmd === "displaystyle" || cmd === "textstyle") {
        return el("mrow");
      }

      if (BIG_OPS[cmd]) {
        return el("mo", [txt(BIG_OPS[cmd]!)], {
          largeop: "true",
          movablelimits: "true",
          "data-bigop": "1",
        });
      }

      if (NAMED_FUNCS.has(cmd)) {
        return el("mi", [txt(cmd)], { mathvariant: "normal" });
      }

      if (GREEK_MAP[cmd]) {
        return el("mi", [txt(GREEK_MAP[cmd]!)]);
      }

      if (OPERATOR_MAP[cmd]) {
        return el("mo", [txt(OPERATOR_MAP[cmd]!)]);
      }

      if (cmd === "\\") {
        return el("mspace", [], { linebreak: "newline" });
      }

      // Unknown LaTeX command fallback: render cleanly as upright text
      return el("mi", [txt(cmd)], { mathvariant: "normal" });
    }

    return null;
  }
}

/**
 * Compiles a LaTeX math expression into a pure, XSS-safe MathML Core HAST node
 * (`<math xmlns="http://www.w3.org/1998/Math/MathML" display="inline|block">`).
 */
export function compileLatexToMathMlHast(
  expr: string,
  displayMode: boolean,
): MathHastNode {
  const clean = expr.trim();
  const tokens = tokenizeLatex(clean);
  const parser = new LatexParser(tokens, displayMode);
  const children = parser.parseSequence();

  return el("math", children.length === 1 ? children : [el("mrow", children)], {
    xmlns: "http://www.w3.org/1998/Math/MathML",
    display: displayMode ? "block" : "inline",
    "aria-label": clean,
  });
}
