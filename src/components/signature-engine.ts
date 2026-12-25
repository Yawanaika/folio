import type {
  HeroSignatureAccent,
  HeroSignatureConfig,
  HeroSignatureStyle,
} from "@/server/modules/settings/contracts";

export interface SignatureStroke {
  d: string;
  length: number;
  underline?: boolean;
}

export interface SignatureTextGlyph {
  text: string;
  x: number;
  y: number;
  fontSize: number;
}

export interface GeneratedSignature {
  viewWidth: number;
  viewHeight: number;
  strokes: SignatureStroke[];
  monogramStrokes: SignatureStroke[];
  monogramDotX: number;
  monogramDotY: number;
  accentDotX: number;
  accentDotY: number;
  sealX: number;
  sealY: number;
  sealInitial: string;
  fallbackText?: SignatureTextGlyph;
  monogramFallbackText?: SignatureTextGlyph;
}

const VIEW_HEIGHT = 112;

/**
 * Compute accurate arc length of an SVG path (M / L / C commands) via cubic subdivision.
 */
function cubicLength(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): number {
  let len = 0;
  let px = x0;
  let py = y0;
  const steps = 28;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x =
      u * u * u * x0 +
      3 * u * u * t * x1 +
      3 * u * t * t * x2 +
      t * t * t * x3;
    const y =
      u * u * u * y0 +
      3 * u * u * t * y1 +
      3 * u * t * t * y2 +
      t * t * t * y3;
    len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return len;
}

function measurePathLength(d: string): number {
  const tokens = d.match(/[MLC]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return 40;
  let i = 0;
  let cx = 0;
  let cy = 0;
  let total = 0;
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === "M") {
      cx = Number(tokens[i++]);
      cy = Number(tokens[i++]);
    } else if (cmd === "L") {
      const nx = Number(tokens[i++]);
      const ny = Number(tokens[i++]);
      total += Math.hypot(nx - cx, ny - cy);
      cx = nx;
      cy = ny;
    } else if (cmd === "C") {
      const x1 = Number(tokens[i++]);
      const y1 = Number(tokens[i++]);
      const x2 = Number(tokens[i++]);
      const y2 = Number(tokens[i++]);
      const x3 = Number(tokens[i++]);
      const y3 = Number(tokens[i++]);
      total += cubicLength(cx, cy, x1, y1, x2, y2, x3, y3);
      cx = x3;
      cy = y3;
    }
  }
  return Math.max(6, Math.ceil(total) + 4);
}

/**
 * Translate every coordinate pair in an absolute M/L/C path by (dx, dy) and optional horizontal/vertical scale.
 */
function transformPath(
  d: string,
  dx: number,
  dy = 0,
  sx = 1,
  sy = 1,
): string {
  const tokens = d.match(/[MLC]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return d;
  const out: string[] = [];
  let i = 0;
  const fmt = (n: number) => Number(n.toFixed(1));
  while (i < tokens.length) {
    const cmd = tokens[i++]!;
    out.push(cmd);
    const pairs = cmd === "C" ? 3 : 1;
    for (let p = 0; p < pairs; p++) {
      const x = Number(tokens[i++]) * sx + dx;
      const y = Number(tokens[i++]) * sy + dy;
      out.push(`${fmt(x)} ${fmt(y)}`);
    }
  }
  return out.join(" ");
}

/**
 * Bespoke hand-crafted Yawanaika preset paths (matches user reference workshop exactly)
 */
const YAWANAIKA_PRESET: Record<
  HeroSignatureStyle,
  {
    strokes: Array<{ d: string; underline?: boolean }>;
    monogramDotX: number;
    monogramDotY: number;
  }
> = {
  A: {
    strokes: [
      {
        d: "M 24 34 C 30 22, 36 22, 36 32 C 36 46, 38 56, 46 56 C 54 56, 62 40, 68 22 C 62 46, 54 74, 46 92 C 42 100, 32 100, 32 91 C 32 82, 46 74, 72 66",
      },
      {
        d: "M 105 53 C 101 46, 86 47, 81 59 C 77 69, 84 76, 94 74 C 101 72, 106 62, 108 51 C 105 62, 103 73, 108 75 C 112 76, 117 68, 122 54 C 120 65, 119 75, 125 75 C 131 75, 136 64, 140 53 C 138 64, 138 75, 145 75 C 152 75, 159 63, 163 51 C 161 56, 165 59, 173 57",
      },
      {
        d: "M 200 53 C 196 46, 181 47, 176 59 C 172 69, 179 76, 189 74 C 196 72, 201 62, 203 51 C 200 62, 198 73, 203 75 C 207 76, 212 67, 218 53 C 216 62, 214 70, 213 75 C 216 62, 224 49, 232 49 C 239 49, 239 58, 237 69 C 236 74, 239 76, 244 74 C 248 73, 252 67, 256 60",
      },
      {
        d: "M 280 53 C 276 46, 261 47, 256 59 C 252 69, 259 76, 269 74 C 276 72, 281 62, 283 51 C 280 62, 278 73, 283 75 C 288 76, 294 66, 300 53 C 298 63, 296 73, 301 75 C 306 76, 314 66, 323 48 C 331 35, 338 22, 333 19 C 328 17, 323 30, 320 48 L 314 75 C 317 64, 325 50, 333 50 C 338 50, 338 57, 329 61 C 325 63, 323 63, 325 64 C 331 66, 334 75, 340 75 C 344 75, 348 70, 352 64",
      },
      {
        d: "M 303 39 L 304.5 37.5",
      },
      {
        d: "M 377 53 C 373 46, 358 47, 353 59 C 349 69, 356 76, 366 74 C 373 72, 378 62, 380 51 C 377 62, 375 73, 381 75 C 387 76, 395 72, 404 65",
      },
    ],
    monogramDotX: 79,
    monogramDotY: 72,
  },
  B: {
    strokes: [
      {
        d: "M 26 20 C 33 34, 40 44, 46 50 C 54 37, 62 24, 70 14 C 58 40, 46 68, 36 92",
      },
      {
        d: "M 98 46 C 86 43, 75 56, 78 67 C 81 74, 93 66, 99 47 L 97 68 L 116 46 L 113 68 L 131 46 L 132 68 L 150 45",
      },
      {
        d: "M 180 46 C 168 43, 157 56, 160 67 C 163 74, 175 66, 181 47 L 179 68 L 198 46 L 194 68 C 201 53, 211 45, 217 47 L 215 68",
      },
      {
        d: "M 248 46 C 236 43, 225 56, 228 67 C 231 74, 243 66, 249 47 L 247 68 L 266 46 L 264 68 L 292 18 L 281 68",
      },
      {
        d: "M 285 55 L 306 44 M 291 52 L 306 68",
      },
      {
        d: "M 269 33 L 270.5 31.5",
      },
      {
        d: "M 340 46 C 328 43, 317 56, 320 67 C 323 74, 335 66, 341 47 L 339 68 C 346 70, 364 64, 394 58",
      },
      {
        d: "M 64 88 C 152 80, 266 78, 396 76",
        underline: true,
      },
    ],
    monogramDotX: 74,
    monogramDotY: 72,
  },
};

/**
 * Single-line calligraphic glyph table for dynamic Masthead titles.
 * Coordinates live in y ∈ [16..98] with baseline y = 74, x-height top y = 48.
 */
interface GlyphDef {
  w: number;
  paths: string[];
}

const CALLIGRAPHIC_GLYPHS: Record<string, GlyphDef> = {
  // Uppercase A–Z
  A: {
    w: 44,
    paths: [
      "M 4 74 C 12 52, 20 30, 26 20 C 28 38, 30 58, 36 74",
      "M 11 56 C 20 53, 29 52, 39 51",
    ],
  },
  B: {
    w: 42,
    paths: [
      "M 14 22 C 11 40, 8 58, 6 74",
      "M 10 26 C 24 19, 36 24, 34 36 C 32 45, 22 48, 12 48 C 26 47, 38 54, 35 66 C 32 75, 17 76, 6 73",
    ],
  },
  C: {
    w: 38,
    paths: [
      "M 34 29 C 28 19, 13 24, 8 44 C 3 64, 12 76, 26 74 C 31 73, 35 69, 38 65",
    ],
  },
  D: {
    w: 44,
    paths: [
      "M 14 22 C 11 40, 8 58, 6 74",
      "M 8 25 C 24 18, 40 28, 38 50 C 36 68, 22 76, 6 74",
    ],
  },
  E: {
    w: 38,
    paths: [
      "M 34 24 C 24 22, 14 24, 12 36 C 10 46, 20 48, 28 47 C 16 48, 6 56, 7 67 C 8 75, 22 76, 35 71",
    ],
  },
  F: {
    w: 40,
    paths: [
      "M 10 26 C 18 20, 31 19, 38 22",
      "M 22 22 C 17 44, 12 64, 6 82 C 4 88, 1 90, 0 88",
      "M 10 50 C 18 48, 26 47, 33 47",
    ],
  },
  G: {
    w: 42,
    paths: [
      "M 35 28 C 28 18, 12 24, 7 44 C 2 64, 12 76, 26 73 C 33 71, 37 62, 38 52 C 33 52, 27 53, 22 54",
      "M 36 53 C 33 68, 29 84, 24 94 C 20 100, 13 98, 15 91",
    ],
  },
  H: {
    w: 46,
    paths: [
      "M 14 22 C 11 40, 7 58, 4 74",
      "M 38 22 C 35 40, 31 58, 29 74 C 31 74, 36 72, 41 68",
      "M 9 50 C 19 48, 29 47, 39 46",
    ],
  },
  I: {
    w: 28,
    paths: [
      "M 8 24 C 15 21, 22 21, 26 23",
      "M 18 22 C 15 40, 12 58, 9 74",
      "M 3 74 C 10 74, 17 73, 24 70",
    ],
  },
  J: {
    w: 36,
    paths: [
      "M 12 23 C 20 21, 28 21, 33 23",
      "M 25 22 C 21 44, 17 68, 12 88 C 9 98, 1 98, 2 89 C 3 82, 12 76, 26 70",
    ],
  },
  K: {
    w: 44,
    paths: [
      "M 14 22 C 11 40, 8 58, 5 74",
      "M 36 24 C 27 36, 18 46, 11 52 C 20 55, 27 65, 34 74 C 37 75, 40 72, 42 69",
    ],
  },
  L: {
    w: 38,
    paths: [
      "M 18 22 C 14 40, 10 58, 6 72 C 12 75, 24 75, 36 71",
    ],
  },
  M: {
    w: 56,
    paths: [
      "M 4 74 C 10 52, 16 32, 20 22 C 21 38, 22 52, 24 62 C 30 48, 37 32, 42 22 C 42 40, 41 58, 43 73 C 45 75, 50 72, 54 67",
    ],
  },
  N: {
    w: 46,
    paths: [
      "M 5 74 C 10 52, 15 32, 19 22 C 22 40, 26 58, 30 73 C 34 54, 39 36, 43 22",
    ],
  },
  O: {
    w: 42,
    paths: [
      "M 28 23 C 16 20, 5 36, 5 55 C 5 71, 16 77, 27 72 C 37 67, 41 48, 37 32 C 35 25, 29 22, 23 24",
    ],
  },
  P: {
    w: 40,
    paths: [
      "M 14 22 C 11 40, 8 58, 5 74",
      "M 10 26 C 24 18, 38 24, 36 38 C 34 50, 21 54, 10 52",
    ],
  },
  Q: {
    w: 44,
    paths: [
      "M 28 23 C 16 20, 5 36, 5 55 C 5 71, 16 77, 27 72 C 37 67, 41 48, 37 32 C 35 25, 29 22, 23 24",
      "M 24 62 C 30 68, 36 74, 42 78",
    ],
  },
  R: {
    w: 44,
    paths: [
      "M 14 22 C 11 40, 8 58, 5 74",
      "M 10 26 C 24 18, 37 24, 35 37 C 33 47, 21 51, 11 50 C 20 53, 27 64, 33 73 C 36 75, 40 72, 42 68",
    ],
  },
  S: {
    w: 38,
    paths: [
      "M 34 27 C 28 19, 13 21, 12 32 C 11 42, 23 46, 30 53 C 37 60, 32 74, 18 75 C 10 75, 5 71, 4 66",
    ],
  },
  T: {
    w: 42,
    paths: [
      "M 4 25 C 16 21, 29 20, 40 22",
      "M 23 22 C 19 40, 15 58, 12 74",
    ],
  },
  U: {
    w: 44,
    paths: [
      "M 11 23 C 8 42, 6 60, 11 70 C 16 77, 27 73, 33 58 C 37 46, 40 34, 42 23 C 38 42, 35 60, 36 72 C 37 75, 41 73, 44 69",
    ],
  },
  V: {
    w: 42,
    paths: [
      "M 8 24 C 13 42, 17 60, 20 74 C 27 56, 34 38, 41 21",
    ],
  },
  W: {
    w: 58,
    paths: [
      "M 6 24 C 10 42, 13 60, 16 74 C 22 58, 27 42, 31 30 C 33 46, 35 60, 38 74 C 44 56, 50 38, 56 22",
    ],
  },
  X: {
    w: 42,
    paths: [
      "M 10 23 C 19 40, 28 58, 36 74",
      "M 38 23 C 27 40, 16 58, 6 74",
    ],
  },
  Y: {
    w: 48,
    paths: [
      "M 4 34 C 10 22, 16 22, 16 32 C 16 46, 18 56, 26 56 C 34 56, 42 40, 48 22 C 42 46, 34 74, 26 92 C 22 100, 12 100, 12 91 C 12 82, 26 74, 48 66",
    ],
  },
  Z: {
    w: 40,
    paths: [
      "M 8 25 C 18 22, 28 22, 36 24 C 26 42, 16 58, 6 73 C 16 74, 28 73, 38 70",
    ],
  },

  // Lowercase a–z (fluid cursive strokes)
  a: {
    w: 30,
    paths: [
      "M 24 53 C 20 46, 6 47, 2 59 C -1 69, 6 76, 15 74 C 21 72, 25 62, 27 51 C 24 62, 23 73, 28 75 C 30 75, 32 72, 34 68",
    ],
  },
  b: {
    w: 28,
    paths: [
      "M 6 48 C 12 36, 18 22, 14 19 C 10 17, 6 30, 4 50 L 1 73 C 7 76, 21 75, 24 63 C 26 54, 19 49, 12 52 C 8 54, 6 60, 6 66",
    ],
  },
  c: {
    w: 26,
    paths: [
      "M 23 53 C 19 46, 6 48, 3 60 C 0 70, 8 76, 18 74 C 22 73, 25 69, 28 65",
    ],
  },
  d: {
    w: 30,
    paths: [
      "M 24 53 C 20 46, 6 47, 2 59 C -1 69, 6 76, 15 74 C 21 72, 26 60, 30 34 C 32 23, 33 19, 31 20 C 28 34, 24 56, 23 72 C 23 75, 27 75, 32 70",
    ],
  },
  e: {
    w: 26,
    paths: [
      "M 4 63 C 12 61, 22 56, 22 50 C 22 46, 14 46, 8 53 C 2 60, 3 74, 14 75 C 20 75, 24 71, 28 66",
    ],
  },
  f: {
    w: 26,
    paths: [
      "M 24 23 C 20 18, 14 23, 12 38 C 9 56, 7 76, 4 92 C 2 98, -2 96, 1 88",
      "M 4 50 C 11 48, 19 47, 26 47",
    ],
  },
  g: {
    w: 30,
    paths: [
      "M 24 53 C 20 46, 6 47, 2 59 C -1 69, 6 76, 15 74 C 21 72, 25 62, 27 51 C 23 68, 19 85, 14 96 C 10 102, 2 100, 4 92 C 6 84, 17 77, 30 69",
    ],
  },
  h: {
    w: 30,
    paths: [
      "M 5 48 C 12 34, 18 22, 14 19 C 10 17, 6 32, 3 52 L 0 74 C 4 62, 12 49, 19 49 C 25 49, 25 58, 23 69 C 22 74, 26 75, 31 70",
    ],
  },
  i: {
    w: 18,
    paths: [
      "M 11 51 C 9 61, 7 71, 11 74 C 14 75, 17 71, 20 66",
      "M 13 38 L 14.5 36.5",
    ],
  },
  j: {
    w: 20,
    paths: [
      "M 13 51 C 10 66, 7 82, 3 94 C 0 100, -5 98, -3 91 C -1 84, 8 78, 19 71",
      "M 15 38 L 16.5 36.5",
    ],
  },
  k: {
    w: 30,
    paths: [
      "M 5 48 C 12 34, 18 22, 14 19 C 10 17, 6 32, 3 52 L 0 74 C 4 63, 12 50, 19 50 C 24 50, 24 57, 15 61 C 11 63, 10 63, 12 64 C 17 66, 20 74, 26 74 C 29 74, 31 71, 33 67",
    ],
  },
  l: {
    w: 18,
    paths: [
      "M 3 50 C 10 36, 17 22, 13 19 C 9 17, 5 32, 4 54 C 3 68, 5 75, 11 75 C 15 75, 18 71, 20 67",
    ],
  },
  m: {
    w: 44,
    paths: [
      "M 4 53 L 1 74 C 4 62, 10 50, 16 50 C 21 50, 20 60, 18 74 C 21 62, 28 50, 34 50 C 39 50, 39 59, 37 69 C 36 74, 40 75, 45 69",
    ],
  },
  n: {
    w: 30,
    paths: [
      "M 5 53 L 2 74 C 5 62, 13 49, 20 49 C 26 49, 26 58, 24 69 C 23 74, 27 75, 32 69",
    ],
  },
  o: {
    w: 28,
    paths: [
      "M 21 51 C 14 46, 4 51, 2 62 C 0 72, 9 77, 17 73 C 24 70, 27 59, 23 52 C 21 49, 17 50, 16 54 C 16 59, 22 61, 29 59",
    ],
  },
  p: {
    w: 28,
    paths: [
      "M 8 50 C 5 66, 2 82, 0 96",
      "M 7 54 C 14 46, 25 49, 25 60 C 25 70, 15 76, 6 73",
    ],
  },
  q: {
    w: 30,
    paths: [
      "M 24 53 C 20 46, 6 47, 2 59 C -1 69, 6 76, 15 74 C 21 72, 25 62, 27 51 C 24 68, 20 84, 18 97 C 21 94, 26 88, 30 82",
    ],
  },
  r: {
    w: 24,
    paths: [
      "M 5 53 L 2 74 C 5 62, 12 50, 19 49 C 22 49, 24 51, 24 54",
    ],
  },
  s: {
    w: 24,
    paths: [
      "M 21 51 C 17 47, 9 48, 8 54 C 7 60, 19 61, 20 68 C 21 74, 12 77, 4 73",
    ],
  },
  t: {
    w: 22,
    paths: [
      "M 13 30 C 10 46, 7 62, 8 72 C 9 76, 15 75, 22 69",
      "M 3 47 C 10 46, 17 45, 23 45",
    ],
  },
  u: {
    w: 30,
    paths: [
      "M 7 51 C 5 62, 4 74, 10 75 C 16 76, 22 65, 26 52 C 24 63, 23 73, 27 75 C 30 75, 32 72, 34 68",
    ],
  },
  v: {
    w: 28,
    paths: [
      "M 5 51 C 8 61, 10 71, 13 74 C 18 67, 23 58, 27 50 C 26 55, 28 57, 31 56",
    ],
  },
  w: {
    w: 40,
    paths: [
      "M 5 52 C 4 63, 4 74, 10 75 C 15 75, 20 64, 24 53 C 22 64, 22 75, 28 75 C 34 75, 40 63, 43 51 C 41 56, 44 58, 48 57",
    ],
  },
  x: {
    w: 28,
    paths: [
      "M 6 51 C 13 59, 20 67, 26 74",
      "M 26 51 C 18 59, 11 67, 4 74",
    ],
  },
  y: {
    w: 30,
    paths: [
      "M 7 51 C 5 62, 5 73, 11 74 C 17 74, 23 63, 27 51 C 23 68, 19 84, 14 96 C 10 102, 2 100, 4 92 C 6 84, 17 77, 30 69",
    ],
  },
  z: {
    w: 26,
    paths: [
      "M 5 52 C 12 50, 19 50, 24 51 C 17 60, 10 68, 4 74 C 11 74, 19 73, 26 70",
    ],
  },

  // Digits 0–9
  "0": {
    w: 28,
    paths: [
      "M 18 32 C 9 32, 4 46, 4 60 C 4 72, 11 76, 18 73 C 25 69, 28 53, 25 39 C 24 34, 21 32, 18 32",
    ],
  },
  "1": {
    w: 20,
    paths: ["M 7 38 L 15 30 L 11 74"],
  },
  "2": {
    w: 28,
    paths: [
      "M 7 38 C 12 29, 24 29, 25 39 C 26 50, 14 60, 4 73 C 12 73, 20 73, 27 72",
    ],
  },
  "3": {
    w: 28,
    paths: [
      "M 8 34 C 15 29, 25 32, 24 41 C 23 48, 16 51, 12 51 C 20 52, 26 58, 24 67 C 22 74, 12 76, 5 71",
    ],
  },
  "4": {
    w: 28,
    paths: ["M 21 30 L 4 59 L 27 59", "M 21 30 L 17 74"],
  },
  "5": {
    w: 28,
    paths: [
      "M 25 32 L 10 32 L 7 50 C 14 47, 25 50, 24 62 C 23 72, 13 76, 5 71",
    ],
  },
  "6": {
    w: 28,
    paths: [
      "M 24 33 C 16 30, 6 42, 5 60 C 4 72, 12 76, 20 73 C 26 70, 27 58, 20 53 C 14 50, 7 54, 6 62",
    ],
  },
  "7": {
    w: 26,
    paths: ["M 5 33 L 26 32 L 11 74"],
  },
  "8": {
    w: 28,
    paths: [
      "M 17 51 C 24 48, 26 39, 21 34 C 16 29, 8 33, 8 40 C 8 47, 16 50, 21 55 C 27 60, 25 73, 15 75 C 6 76, 3 66, 8 58 C 11 54, 14 52, 17 51",
    ],
  },
  "9": {
    w: 28,
    paths: [
      "M 24 46 C 23 35, 14 30, 8 36 C 3 41, 4 52, 12 54 C 18 55, 23 50, 25 43 C 23 56, 19 69, 12 75",
    ],
  },
  "-": {
    w: 20,
    paths: ["M 4 58 L 16 57"],
  },
  ".": {
    w: 14,
    paths: ["M 6 72 L 7.5 72"],
  },
  "&": {
    w: 36,
    paths: [
      "M 32 71 C 22 63, 10 50, 10 38 C 10 29, 17 24, 22 28 C 27 32, 23 42, 14 50 C 6 58, 5 70, 14 74 C 22 77, 30 68, 34 57",
    ],
  },
};

function hasNonLatinChars(text: string): boolean {
  return /[^\x20-\x7E]/.test(text);
}

const SIGNATURE_CACHE_MAX = 48;
const signatureCache = new Map<string, GeneratedSignature>();

/**
 * Generate a complete, dynamic calligraphic SVG signature from the current Masthead title.
 * - Uses the exact hand-crafted Yawanaika preset when title is "Yawanaika" (case-insensitive).
 * - Uses the connected single-line calligraphic glyph engine for any other Latin Masthead title.
 * - Gracefully handles CJK / Unicode Masthead titles with editorial italic SVG typography + flourish.
 * - Monogram strokes share the EXACT same coordinate space (viewBox height 112) & stroke origin as the full signature.
 */
export function generateSignatureFromTitle(
  rawTitle: string,
  style: HeroSignatureStyle,
  accent: HeroSignatureAccent,
): GeneratedSignature {
  const cacheKey = `${rawTitle}\0${style}\0${accent}`;
  const cached = signatureCache.get(cacheKey);
  if (cached) return cached;
  const generated = computeSignatureFromTitle(rawTitle, style, accent);
  if (signatureCache.size >= SIGNATURE_CACHE_MAX) {
    const oldest = signatureCache.keys().next().value;
    if (oldest !== undefined) signatureCache.delete(oldest);
  }
  signatureCache.set(cacheKey, generated);
  return generated;
}

function computeSignatureFromTitle(
  rawTitle: string,
  style: HeroSignatureStyle,
  accent: HeroSignatureAccent,
): GeneratedSignature {
  const cleaned = rawTitle.trim().replace(/\.+$/, "").trim() || "Folio";
  const normalizedLower = cleaned.toLowerCase();
  const sealInitial = cleaned.slice(0, 1).toUpperCase();

  // 1. Exact bespoke Yawanaika preset
  if (normalizedLower === "yawanaika") {
    const preset = YAWANAIKA_PRESET[style];
    const strokes: SignatureStroke[] = preset.strokes.map((s) => ({
      d: s.d,
      length: measurePathLength(s.d),
      underline: s.underline,
    }));
    const firstStroke = strokes[0]!;
    return {
      viewWidth: 430,
      viewHeight: VIEW_HEIGHT,
      strokes,
      monogramStrokes: [firstStroke],
      monogramDotX: preset.monogramDotX,
      monogramDotY: preset.monogramDotY,
      accentDotX: 412,
      accentDotY: 72,
      sealX: 404,
      sealY: 60,
      sealInitial: "Y",
    };
  }

  // 2. CJK / non-Latin Masthead title fallback (clean editorial serif SVG + subtle brush flourish)
  if (hasNonLatinChars(cleaned)) {
    const chars = Array.from(cleaned);
    const charWidth = 56;
    const textWidth = Math.max(120, chars.length * charWidth);
    const startX = 16;
    const endX = startX + textWidth;
    const flourishY = 88;
    const flourishPath = `M ${startX + 4} ${flourishY} C ${Math.round(startX + textWidth * 0.35)} ${flourishY - 6}, ${Math.round(startX + textWidth * 0.72)} ${flourishY - 7}, ${endX - 4} ${flourishY - 9}`;
    const viewWidth = Math.ceil(endX + (accent === "seal" ? 34 : 24));
    const firstChar = chars[0] ?? "F";

    return {
      viewWidth,
      viewHeight: VIEW_HEIGHT,
      strokes: [
        {
          d: flourishPath,
          length: measurePathLength(flourishPath),
          underline: true,
        },
      ],
      monogramStrokes: [],
      monogramDotX: startX + 60,
      monogramDotY: 72,
      accentDotX: endX + 8,
      accentDotY: 72,
      sealX: endX + 4,
      sealY: 58,
      sealInitial: firstChar,
      fallbackText: {
        text: cleaned,
        x: startX,
        y: 74,
        fontSize: 54,
      },
      monogramFallbackText: {
        text: firstChar,
        x: startX,
        y: 74,
        fontSize: 54,
      },
    };
  }

  // 3. Dynamic single-line calligraphic engine for any Latin Masthead title
  const styleScaleX = style === "B" ? 0.94 : 1.0;
  const styleScaleY = style === "B" ? 1.04 : 1.0;
  const styleOffsetY = style === "B" ? -3 : 0;

  let cursorX = 18;
  const strokes: SignatureStroke[] = [];
  let monogramStrokes: SignatureStroke[] = [];
  let monogramEndX = 64;

  const chars = Array.from(cleaned);
  chars.forEach((ch) => {
    if (ch === " ") {
      cursorX += 20;
      return;
    }

    const glyph =
      CALLIGRAPHIC_GLYPHS[ch] ??
      CALLIGRAPHIC_GLYPHS[ch.toLowerCase()] ??
      CALLIGRAPHIC_GLYPHS[ch.toUpperCase()];

    if (!glyph) {
      cursorX += 16;
      return;
    }

    const charStrokes: SignatureStroke[] = glyph.paths.map((p) => {
      const transformed = transformPath(
        p,
        cursorX,
        styleOffsetY,
        styleScaleX,
        styleScaleY,
      );
      return {
        d: transformed,
        length: measurePathLength(transformed),
      };
    });

    strokes.push(...charStrokes);

    if (monogramStrokes.length === 0) {
      monogramStrokes = charStrokes;
      monogramEndX = cursorX + glyph.w * styleScaleX;
    }

    cursorX += glyph.w * styleScaleX + (style === "B" ? 1.5 : 0.5);
  });

  // Add subtle tail flourish on the last stroke end / architectural underline in Style B
  const contentEndX = Math.max(80, cursorX + 6);
  if (style === "B" && contentEndX > 90) {
    const uStart = Math.min(54, Math.round(monogramEndX * 0.85));
    const uEnd = Math.round(contentEndX);
    const uMid1 = Math.round(uStart + (uEnd - uStart) * 0.34);
    const uMid2 = Math.round(uStart + (uEnd - uStart) * 0.7);
    const uPath = `M ${uStart} 89 C ${uMid1} 82, ${uMid2} 80, ${uEnd} 78`;
    strokes.push({
      d: uPath,
      length: measurePathLength(uPath),
      underline: true,
    });
  }

  const accentDotX = Math.round(contentEndX + 10);
  const accentDotY = 72;
  const sealX = Math.round(contentEndX + 4);
  const sealY = 60;
  const viewWidth = Math.ceil(
    accent === "seal" ? sealX + 24 : accentDotX + 14,
  );

  return {
    viewWidth: Math.max(120, viewWidth),
    viewHeight: VIEW_HEIGHT,
    strokes,
    monogramStrokes,
    monogramDotX: Math.round(monogramEndX + 8),
    monogramDotY: 72,
    accentDotX,
    accentDotY,
    sealX,
    sealY,
    sealInitial,
  };
}

export function getSignatureAspectRatio(
  title: string,
  config: HeroSignatureConfig,
): number {
  const gen = generateSignatureFromTitle(title, config.style, config.accent);
  return gen.viewWidth / gen.viewHeight;
}
