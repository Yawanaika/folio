import type { CSSProperties } from "react";
import type {
  HeroSignatureConfig,
  HeroSignatureStyle,
} from "@/server/modules/settings/contracts";

interface SignatureStrokeDef {
  d: string;
  length: number;
  underline?: boolean;
}

export interface SignatureStyleDef {
  name: string;
  description: string;
  strokes: SignatureStrokeDef[];
}

export const HERO_SIGNATURE_DEFINITIONS: Record<
  HeroSignatureStyle,
  SignatureStyleDef
> = {
  A: {
    name: "钢笔连笔体",
    description: "流畅连写手写感，适配纸感书房主视觉",
    strokes: [
      {
        // Y
        d: "M 24 34 C 30 22, 36 22, 36 32 C 36 46, 38 56, 46 56 C 54 56, 62 40, 68 22 C 62 46, 54 74, 46 92 C 42 100, 32 100, 32 91 C 32 82, 46 74, 72 66",
        length: 242,
      },
      {
        // aw
        d: "M 105 53 C 101 46, 86 47, 81 59 C 77 69, 84 76, 94 74 C 101 72, 106 62, 108 51 C 105 62, 103 73, 108 75 C 112 76, 117 68, 122 54 C 120 65, 119 75, 125 75 C 131 75, 136 64, 140 53 C 138 64, 138 75, 145 75 C 152 75, 159 63, 163 51 C 161 56, 165 59, 173 57",
        length: 264,
      },
      {
        // an
        d: "M 200 53 C 196 46, 181 47, 176 59 C 172 69, 179 76, 189 74 C 196 72, 201 62, 203 51 C 200 62, 198 73, 203 75 C 207 76, 212 67, 218 53 C 216 62, 214 70, 213 75 C 216 62, 224 49, 232 49 C 239 49, 239 58, 237 69 C 236 74, 239 76, 244 74 C 248 73, 252 67, 256 60",
        length: 252,
      },
      {
        // aik
        d: "M 280 53 C 276 46, 261 47, 256 59 C 252 69, 259 76, 269 74 C 276 72, 281 62, 283 51 C 280 62, 278 73, 283 75 C 288 76, 294 66, 300 53 C 298 63, 296 73, 301 75 C 306 76, 314 66, 323 48 C 331 35, 338 22, 333 19 C 328 17, 323 30, 320 48 L 314 75 C 317 64, 325 50, 333 50 C 338 50, 338 57, 329 61 C 325 63, 323 63, 325 64 C 331 66, 334 75, 340 75 C 344 75, 348 70, 352 64",
        length: 388,
      },
      {
        // i-dot
        d: "M 303 39 L 304.5 37.5",
        length: 6,
      },
      {
        // final a + tail
        d: "M 377 53 C 373 46, 358 47, 353 59 C 349 69, 356 76, 366 74 C 373 72, 378 62, 380 51 C 377 62, 375 73, 381 75 C 387 76, 395 72, 404 65",
        length: 140,
      },
    ],
  },
  B: {
    name: "极简签绘体",
    description: "修长几何线条配淡雅拖尾下划线",
    strokes: [
      {
        // Tall sharp architectural Y
        d: "M 26 20 C 33 34, 40 44, 46 50 C 54 37, 62 24, 70 14 C 58 40, 46 68, 36 92",
        length: 170,
      },
      {
        // Sleek aw
        d: "M 98 46 C 86 43, 75 56, 78 67 C 81 74, 93 66, 99 47 L 97 68 L 116 46 L 113 68 L 131 46 L 132 68 L 150 45",
        length: 226,
      },
      {
        // Sleek an
        d: "M 180 46 C 168 43, 157 56, 160 67 C 163 74, 175 66, 181 47 L 179 68 L 198 46 L 194 68 C 201 53, 211 45, 217 47 L 215 68",
        length: 200,
      },
      {
        // Sleek aik
        d: "M 248 46 C 236 43, 225 56, 228 67 C 231 74, 243 66, 249 47 L 247 68 L 266 46 L 264 68 L 292 18 L 281 68",
        length: 254,
      },
      {
        // k leg
        d: "M 285 55 L 306 44 M 291 52 L 306 68",
        length: 50,
      },
      {
        // i-dot
        d: "M 269 33 L 270.5 31.5",
        length: 6,
      },
      {
        // final a
        d: "M 340 46 C 328 43, 317 56, 320 67 C 323 74, 335 66, 341 47 L 339 68 C 346 70, 364 64, 394 58",
        length: 150,
      },
      {
        // subtle architectural underline flourish
        d: "M 64 88 C 152 80, 266 78, 396 76",
        length: 338,
        underline: true,
      },
    ],
  },
};

function computeTimings(strokes: SignatureStrokeDef[]) {
  const totalLength = strokes.reduce((sum, s) => sum + s.length, 0) || 1;
  const totalDuration = 1.55;
  let currentDelay = 0.05;

  const items = strokes.map((stroke) => {
    const duration = Math.max(0.08, (stroke.length / totalLength) * totalDuration);
    const delay = currentDelay;
    currentDelay += duration * 0.92;
    return {
      ...stroke,
      duration,
      delay,
    };
  });

  return {
    items,
    accentDelay: currentDelay + 0.04,
  };
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Generates clean, standalone SVG code for Copy / Download in the Admin Workshop
 */
export function buildStandaloneSignatureSvg(
  config: HeroSignatureConfig,
  label = "Yawanaika.",
  includeAnim = config.animate,
): string {
  const def = HERO_SIGNATURE_DEFINITIONS[config.style];
  const { items, accentDelay } = computeTimings(def.strokes);
  const sw = config.strokeWidth;

  let styleRules = "";
  const pathLines = items.map((stroke, idx) => {
    const pathSw = stroke.underline
      ? Math.max(1.2, sw * 0.58).toFixed(2)
      : sw.toFixed(1);
    const opacityAttr = stroke.underline ? ' opacity="0.65"' : "";
    if (includeAnim) {
      styleRules += `    .y-s${idx} { stroke-dasharray: ${stroke.length}; stroke-dashoffset: ${stroke.length}; animation: y-draw ${stroke.duration.toFixed(2)}s cubic-bezier(0.35, 0.05, 0.25, 1) ${stroke.delay.toFixed(2)}s forwards; }\n`;
      return `  <path class="y-stroke y-s${idx}" d="${stroke.d}" stroke="currentColor" stroke-width="${pathSw}" stroke-linecap="round" stroke-linejoin="round" fill="none"${opacityAttr} />`;
    }
    return `  <path d="${stroke.d}" stroke="currentColor" stroke-width="${pathSw}" stroke-linecap="round" stroke-linejoin="round" fill="none"${opacityAttr} />`;
  });

  let accentMarkup = "";
  if (config.accent === "dot") {
    accentMarkup = `  <circle${includeAnim ? ' class="y-accent"' : ""} cx="412" cy="72" r="3.8" fill="#C23B2B" />`;
  } else if (config.accent === "seal") {
    accentMarkup = `  <g${includeAnim ? ' class="y-accent"' : ""} transform="translate(404, 60)">\n    <rect x="0" y="0" width="18" height="18" rx="3" fill="#C23B2B" />\n    <path d="M 5.4 5.2 L 9 9.6 L 12.6 5.2 M 9 9.6 L 9 13.6" fill="none" stroke="#F7F4EE" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />\n  </g>`;
  }

  const cssBlock = includeAnim
    ? `  <style>
    @keyframes y-draw { to { stroke-dashoffset: 0; } }
    @keyframes y-fade { to { opacity: 1; } }
${styleRules}    .y-accent { opacity: 0; animation: y-fade 0.35s ease ${accentDelay.toFixed(2)}s forwards; }
    @media (prefers-reduced-motion: reduce) {
      .y-stroke { stroke-dashoffset: 0 !important; animation: none !important; }
      .y-accent { opacity: 1 !important; animation: none !important; }
    }
  </style>\n`
    : "";

  const accentSection = accentMarkup ? `\n${accentMarkup}` : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 430 112" width="430" height="112" role="img" aria-label="${escapeXmlAttr(label)}">\n${cssBlock}${pathLines.join("\n")}${accentSection}\n</svg>`;
}

export interface HeroSignatureSvgProps {
  config: HeroSignatureConfig;
  className?: string;
  style?: CSSProperties;
  replayKey?: number;
  animateOverride?: boolean;
  decorative?: boolean;
  label?: string;
  onClick?: () => void;
  title?: string;
}

export function HeroSignatureSvg({
  config,
  className,
  style,
  replayKey = 0,
  animateOverride,
  decorative = true,
  label = "Yawanaika.",
  onClick,
  title,
}: HeroSignatureSvgProps) {
  const def = HERO_SIGNATURE_DEFINITIONS[config.style];
  const { items, accentDelay } = computeTimings(def.strokes);
  const shouldAnimate = animateOverride ?? config.animate;
  const sw = config.strokeWidth;

  return (
    <svg
      key={`${config.style}-${config.accent}-${shouldAnimate ? "anim" : "static"}-${replayKey}`}
      viewBox="0 0 430 112"
      className={className}
      style={style}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : label}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <style>{`
        @keyframes folioSigDraw { to { stroke-dashoffset: 0; } }
        @keyframes folioSigFade { to { opacity: 1; } }
        @media (prefers-reduced-motion: reduce) {
          .folio-sig-stroke { stroke-dashoffset: 0 !important; animation: none !important; }
          .folio-sig-accent { opacity: 1 !important; animation: none !important; }
        }
      `}</style>
      <g>
        {items.map((stroke, idx) => {
          const pathSw = stroke.underline
            ? Math.max(1.2, sw * 0.58)
            : sw;
          const strokeStyle: CSSProperties | undefined = shouldAnimate
            ? {
                strokeDasharray: stroke.length,
                strokeDashoffset: stroke.length,
                animation: `folioSigDraw ${stroke.duration.toFixed(3)}s cubic-bezier(0.35, 0.05, 0.25, 1) ${stroke.delay.toFixed(3)}s forwards`,
              }
            : undefined;

          return (
            <path
              key={idx}
              className="folio-sig-stroke"
              d={stroke.d}
              stroke="currentColor"
              strokeWidth={Number(pathSw.toFixed(2))}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              opacity={stroke.underline ? 0.65 : undefined}
              style={strokeStyle}
            />
          );
        })}
      </g>

      {config.accent === "dot" ? (
        <circle
          className="folio-sig-accent"
          cx="412"
          cy="72"
          r="3.8"
          fill="#C23B2B"
          style={
            shouldAnimate
              ? {
                  opacity: 0,
                  animation: `folioSigFade 0.35s ease ${accentDelay.toFixed(3)}s forwards`,
                }
              : undefined
          }
        />
      ) : null}

      {config.accent === "seal" ? (
        <g
          className="folio-sig-accent"
          transform="translate(404, 60)"
          style={
            shouldAnimate
              ? {
                  opacity: 0,
                  animation: `folioSigFade 0.35s ease ${accentDelay.toFixed(3)}s forwards`,
                }
              : undefined
          }
        >
          <rect x="0" y="0" width="18" height="18" rx="3" fill="#C23B2B" />
          <path
            d="M 5.4 5.2 L 9 9.6 L 12.6 5.2 M 9 9.6 L 9 13.6"
            fill="none"
            stroke="#F7F4EE"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ) : null}
    </svg>
  );
}
