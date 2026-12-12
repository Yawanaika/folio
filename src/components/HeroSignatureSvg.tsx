import type { CSSProperties } from "react";
import type {
  HeroSignatureConfig,
  HeroSignatureStyle,
} from "@/server/modules/settings/contracts";
import {
  generateSignatureFromTitle,
  type SignatureStroke,
} from "./signature-engine";

export const HERO_SIGNATURE_STYLE_META: Record<
  HeroSignatureStyle,
  { name: string; description: string }
> = {
  A: {
    name: "钢笔连笔体",
    description: "流畅连写手写感，适配纸感书房主视觉",
  },
  B: {
    name: "极简签绘体",
    description: "修长几何线条配淡雅拖尾下划线",
  },
};

function computeTimings(strokes: SignatureStroke[]) {
  const totalLength = strokes.reduce((sum, s) => sum + s.length, 0) || 1;
  const totalDuration = 1.55;
  let currentDelay = 0.05;

  const items = strokes.map((stroke) => {
    const duration = Math.max(
      0.08,
      (stroke.length / totalLength) * totalDuration,
    );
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

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderSealGlyphMarkup(initial: string): string {
  if (initial.toUpperCase() === "Y") {
    return `    <path d="M 5.4 5.2 L 9 9.6 L 12.6 5.2 M 9 9.6 L 9 13.6" fill="none" stroke="#F7F4EE" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />`;
  }
  return `    <text x="9" y="13" text-anchor="middle" fill="#F7F4EE" font-family="Georgia, serif" font-size="11" font-weight="700">${escapeXml(initial)}</text>`;
}

/**
 * Generates clean, standalone SVG code for Copy / Download in the Admin Workshop
 * based on the current Masthead title.
 */
export function buildStandaloneSignatureSvg(
  config: HeroSignatureConfig,
  title = "Folio",
  includeAnim = config.animate,
): string {
  const displayLabel = title.trim() || "Folio";
  const gen = generateSignatureFromTitle(
    displayLabel,
    config.style,
    config.accent,
  );
  const { items, accentDelay } = computeTimings(gen.strokes);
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

  const fallbackLine = gen.fallbackText
    ? `  <text x="${gen.fallbackText.x}" y="${gen.fallbackText.y}" fill="currentColor" font-family="Georgia, 'Songti SC', serif" font-style="italic" font-weight="600" font-size="${gen.fallbackText.fontSize}">${escapeXml(gen.fallbackText.text)}</text>\n`
    : "";

  let accentMarkup = "";
  if (config.accent === "dot") {
    accentMarkup = `  <circle${includeAnim ? ' class="y-accent"' : ""} cx="${gen.accentDotX}" cy="${gen.accentDotY}" r="3.8" fill="#C23B2B" />`;
  } else if (config.accent === "seal") {
    accentMarkup = `  <g${includeAnim ? ' class="y-accent"' : ""} transform="translate(${gen.sealX}, ${gen.sealY})">\n    <rect x="0" y="0" width="18" height="18" rx="3" fill="#C23B2B" />\n${renderSealGlyphMarkup(gen.sealInitial)}\n  </g>`;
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

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${gen.viewWidth} ${gen.viewHeight}" width="${gen.viewWidth}" height="${gen.viewHeight}" role="img" aria-label="${escapeXml(displayLabel)}">\n${cssBlock}${fallbackLine}${pathLines.join("\n")}${accentSection}\n</svg>`;
}

export interface HeroSignatureSvgProps {
  text: string;
  config: HeroSignatureConfig;
  mode?: "full" | "monogram";
  strokeWidthOverride?: number;
  className?: string;
  style?: CSSProperties;
  replayKey?: number;
  animateOverride?: boolean;
  decorative?: boolean;
  onClick?: () => void;
  title?: string;
}

export function HeroSignatureSvg({
  text,
  config,
  mode = "full",
  strokeWidthOverride,
  className,
  style,
  replayKey = 0,
  animateOverride,
  decorative = true,
  onClick,
  title,
}: HeroSignatureSvgProps) {
  const displayLabel = text.trim() || "Folio";
  const gen = generateSignatureFromTitle(
    displayLabel,
    config.style,
    config.accent,
  );
  const sw = strokeWidthOverride ?? config.strokeWidth;

  // Monogram mode: uses the EXACT same viewBox & strokeWidth as full mode so the initial letter
  // overlaps pixel-for-pixel identically in size, position, and stroke weight.
  if (mode === "monogram") {
    return (
      <svg
        viewBox={`0 0 ${gen.viewWidth} ${gen.viewHeight}`}
        className={className}
        style={style}
        aria-hidden="true"
      >
        {gen.monogramFallbackText ? (
          <text
            x={gen.monogramFallbackText.x}
            y={gen.monogramFallbackText.y}
            fill="currentColor"
            fontFamily="var(--font-serif)"
            fontStyle="italic"
            fontWeight={600}
            fontSize={gen.monogramFallbackText.fontSize}
          >
            {gen.monogramFallbackText.text}
          </text>
        ) : null}
        <g>
          {gen.monogramStrokes.map((stroke, idx) => (
            <path
              key={idx}
              d={stroke.d}
              stroke="currentColor"
              strokeWidth={Number(sw.toFixed(2))}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ))}
        </g>
        <circle
          className="site-wordmark-monogram-dot"
          cx={gen.monogramDotX}
          cy={gen.monogramDotY}
          r={4.2}
          fill="var(--vermilion, #C23B2B)"
        />
      </svg>
    );
  }

  const { items, accentDelay } = computeTimings(gen.strokes);
  const shouldAnimate = animateOverride ?? config.animate;

  return (
    <svg
      key={`${displayLabel}-${config.style}-${config.accent}-${shouldAnimate ? "anim" : "static"}-${replayKey}`}
      viewBox={`0 0 ${gen.viewWidth} ${gen.viewHeight}`}
      className={className}
      style={style}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : displayLabel}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      {shouldAnimate ? (
        <style>{`
          @keyframes folioSigDraw { to { stroke-dashoffset: 0; } }
          @keyframes folioSigFade { to { opacity: 1; } }
          @media (prefers-reduced-motion: reduce) {
            .folio-sig-stroke { stroke-dashoffset: 0 !important; animation: none !important; }
            .folio-sig-accent { opacity: 1 !important; animation: none !important; }
          }
        `}</style>
      ) : null}

      {gen.fallbackText ? (
        <text
          x={gen.fallbackText.x}
          y={gen.fallbackText.y}
          fill="currentColor"
          fontFamily="var(--font-serif)"
          fontStyle="italic"
          fontWeight={600}
          fontSize={gen.fallbackText.fontSize}
        >
          {gen.fallbackText.text}
        </text>
      ) : null}

      <g>
        {items.map((stroke, idx) => {
          const pathSw = stroke.underline ? Math.max(1.2, sw * 0.58) : sw;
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
          cx={gen.accentDotX}
          cy={gen.accentDotY}
          r={3.8}
          fill="var(--vermilion, #C23B2B)"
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
          transform={`translate(${gen.sealX}, ${gen.sealY})`}
          style={
            shouldAnimate
              ? {
                  opacity: 0,
                  animation: `folioSigFade 0.35s ease ${accentDelay.toFixed(3)}s forwards`,
                }
              : undefined
          }
        >
          <rect
            x="0"
            y="0"
            width="18"
            height="18"
            rx="3"
            fill="var(--vermilion, #C23B2B)"
          />
          {gen.sealInitial.toUpperCase() === "Y" ? (
            <path
              d="M 5.4 5.2 L 9 9.6 L 12.6 5.2 M 9 9.6 L 9 13.6"
              fill="none"
              stroke="#F7F4EE"
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : (
            <text
              x="9"
              y="13"
              textAnchor="middle"
              fill="#F7F4EE"
              fontFamily="var(--font-serif)"
              fontSize="11"
              fontWeight="700"
            >
              {gen.sealInitial}
            </text>
          )}
        </g>
      ) : null}
    </svg>
  );
}
