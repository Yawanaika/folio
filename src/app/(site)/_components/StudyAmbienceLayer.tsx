"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { generateSignatureFromTitle } from "@/components/signature-engine";
import {
  buildLunarLitPath,
  computeLunarPhase,
  generateCelestialStars,
} from "@/lib/study-ambience";
import type { HeroSignatureStyle } from "@/server/modules/settings/contracts";
import { useStudyAmbience } from "./StudyAmbienceContext";

const CELESTIAL_STARS = generateCelestialStars(36);

function useEnvironmentPauseState(): {
  reducedMotion: boolean;
  readingFocus: boolean;
  tabHidden: boolean;
} {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [readingFocus, setReadingFocus] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const syncMotion = () => setReducedMotion(Boolean(mq?.matches));
    syncMotion();
    mq?.addEventListener("change", syncMotion);

    const syncFocus = () => {
      setReadingFocus(document.documentElement.dataset.readingFocus === "true");
    };
    syncFocus();
    const observer = new MutationObserver(syncFocus);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-reading-focus"],
    });

    const syncVisibility = () => {
      setTabHidden(document.visibilityState === "hidden");
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);

    return () => {
      mq?.removeEventListener("change", syncMotion);
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  return { reducedMotion, readingFocus, tabHidden };
}

/**
 * Fallback scroll progress updater used ONLY when CSS Scroll-Driven Animations
 * (`animation-timeline: scroll()`) are not supported by the browser.
 */
function useScrollProgressFallback(
  targetRef: React.RefObject<HTMLElement | null>,
  cssVarName: string,
  disabled: boolean,
) {
  useEffect(() => {
    if (disabled) return;
    const supportsScrollTimeline =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("animation-timeline", "scroll()");
    if (supportsScrollTimeline) return;

    const el = targetRef.current;
    if (!el) return;

    let rafId = 0;
    const updateScroll = () => {
      rafId = 0;
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      el.style.setProperty(cssVarName, ratio.toFixed(4));
    };

    const schedule = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(updateScroll);
    };

    updateScroll();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [targetRef, cssVarName, disabled]);
}

/**
 * 精装书灯：滚动印刷套准标尺 + 书灯柔光追随
 */
function PressDeskLampAmbience({
  reducedMotion,
  readingFocus,
  tabHidden,
}: {
  reducedMotion: boolean;
  readingFocus: boolean;
  tabHidden: boolean;
}) {
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const lampRef = useRef<HTMLDivElement | null>(null);

  useScrollProgressFallback(
    rulerRef,
    "--press-scroll",
    reducedMotion || readingFocus,
  );

  useEffect(() => {
    const lampEl = lampRef.current;
    if (!lampEl) return;

    if (reducedMotion || readingFocus || tabHidden) {
      lampEl.style.opacity = "0";
      return;
    }

    const canHoverFine = window.matchMedia?.(
      "(hover: hover) and (pointer: fine)",
    ).matches;
    if (!canHoverFine) {
      lampEl.style.opacity = "0";
      return;
    }

    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.32;
    let currentX = targetX;
    let currentY = targetY;
    let active = false;
    let rafId = 0;

    const render = () => {
      rafId = 0;
      const dx = targetX - currentX;
      const dy = targetY - currentY;

      if (Math.abs(dx) < 0.35 && Math.abs(dy) < 0.35) {
        currentX = targetX;
        currentY = targetY;
        lampEl.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;
        return;
      }

      currentX += dx * 0.095;
      currentY += dy * 0.095;
      lampEl.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;
      rafId = window.requestAnimationFrame(render);
    };

    const scheduleRender = () => {
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (
        event.pointerType &&
        event.pointerType !== "mouse" &&
        event.pointerType !== "pen"
      ) {
        return;
      }
      targetX = event.clientX;
      targetY = event.clientY;
      if (!active) {
        active = true;
        currentX = targetX;
        currentY = targetY;
        lampEl.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;
        lampEl.style.opacity = "1";
        return;
      }
      scheduleRender();
    };

    const onPointerLeave = () => {
      active = false;
      lampEl.style.opacity = "0";
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("blur", onPointerLeave);

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener(
        "pointerleave",
        onPointerLeave,
      );
      window.removeEventListener("blur", onPointerLeave);
    };
  }, [reducedMotion, readingFocus, tabHidden]);

  return (
    <div className="ambience-layer ambience-press">
      <div ref={lampRef} className="ambience-desk-lamp" />

      <svg
        className="ambience-press-corner ambience-press-corner--tl"
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="none"
      >
        <path d="M1 11V1H11" stroke="currentColor" strokeWidth="1" />
        <circle
          cx="15"
          cy="15"
          r="3.2"
          stroke="currentColor"
          strokeWidth="0.9"
        />
        <path
          d="M15 9.5V20.5M9.5 15H20.5"
          stroke="currentColor"
          strokeWidth="0.85"
        />
      </svg>
      <svg
        className="ambience-press-corner ambience-press-corner--tr"
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="none"
      >
        <path d="M15 1H25V11" stroke="currentColor" strokeWidth="1" />
        <circle
          cx="11"
          cy="15"
          r="3.2"
          stroke="currentColor"
          strokeWidth="0.9"
        />
        <path
          d="M11 9.5V20.5M5.5 15H16.5"
          stroke="currentColor"
          strokeWidth="0.85"
        />
      </svg>
      <svg
        className="ambience-press-corner ambience-press-corner--bl"
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="none"
      >
        <path d="M1 15V25H11" stroke="currentColor" strokeWidth="1" />
        <path d="M14 21H21" stroke="currentColor" strokeWidth="0.85" />
      </svg>
      <svg
        className="ambience-press-corner ambience-press-corner--br"
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="none"
      >
        <path d="M25 15V25H15" stroke="currentColor" strokeWidth="1" />
        <path d="M5 21H12" stroke="currentColor" strokeWidth="0.85" />
      </svg>

      <div ref={rulerRef} className="ambience-press-ruler">
        <span className="ambience-press-plate-tag">REG · I</span>
        <div className="ambience-press-track">
          <div className="ambience-press-ticks" />
          <div className="ambience-press-vernier">
            <span className="ambience-press-vernier-line" />
            <span className="ambience-press-vernier-dot" />
          </div>
        </div>
        <span className="ambience-press-plate-tag">FOLIO</span>
      </div>
    </div>
  );
}

function buildCalligraphyWatermarkArt(
  siteTitle: string,
  signatureStyle: HeroSignatureStyle,
) {
  const label = siteTitle.trim() || "Folio";
  const generated = generateSignatureFromTitle(label, signatureStyle, "none");
  const totalLength =
    generated.strokes.reduce((sum, s) => sum + s.length, 0) || 1;
  const totalDuration = 3.4;
  let delayCursor = 0.15;
  const strokes = [];

  for (const stroke of generated.strokes) {
    const duration = Math.max(
      0.18,
      (stroke.length / totalLength) * totalDuration,
    );
    const delay = delayCursor;
    delayCursor += duration * 0.88;
    strokes.push({ ...stroke, duration, delay });
  }

  return {
    viewWidth: generated.viewWidth,
    viewHeight: generated.viewHeight,
    strokes,
    fallbackText: generated.fallbackText,
  };
}

/**
 * 落墨水印：站点手写签名慢绘一次后永久定格
 */
function CalligraphyWatermarkAmbience({
  siteTitle,
  signatureStyle,
}: {
  siteTitle: string;
  signatureStyle: HeroSignatureStyle;
}) {
  const art = useMemo(
    () => buildCalligraphyWatermarkArt(siteTitle, signatureStyle),
    [siteTitle, signatureStyle],
  );

  return (
    <div className="ambience-layer ambience-calligraphy">
      <svg
        className="ambience-calligraphy-svg"
        viewBox={`0 0 ${art.viewWidth} ${art.viewHeight}`}
        fill="none"
      >
        {art.fallbackText ? (
          <text
            x={art.fallbackText.x}
            y={art.fallbackText.y}
            fill="currentColor"
            className="ambience-calligraphy-fallback"
            fontSize={art.fallbackText.fontSize}
          >
            {art.fallbackText.text}
          </text>
        ) : null}
        {art.strokes.map((stroke, idx) => (
          <path
            key={idx}
            d={stroke.d}
            className="ambience-calligraphy-stroke"
            stroke="currentColor"
            strokeWidth={stroke.underline ? 2 : 3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              ["--sig-len" as string]: `${Math.ceil(stroke.length)}`,
              ["--sig-dur" as string]: `${stroke.duration.toFixed(2)}s`,
              ["--sig-delay" as string]: `${stroke.delay.toFixed(2)}s`,
            }}
          />
        ))}
      </svg>
    </div>
  );
}

/**
 * 星夜月相：当日真实月相 + 极淡星尘
 */
function CelestialMoonAmbience() {
  const moon = useMemo(() => {
    const info = computeLunarPhase(new Date());
    const litPath = buildLunarLitPath(info.cycle, 36, 36, 20);
    return { info, litPath };
  }, []);

  return (
    <div className="ambience-layer ambience-celestial">
      <div className="ambience-starfield">
        {CELESTIAL_STARS.map((star) => (
          <span
            key={star.id}
            className={
              star.sparkle
                ? "ambience-star ambience-star--sparkle"
                : star.twinkle
                  ? "ambience-star ambience-star--twinkle"
                  : "ambience-star"
            }
            style={{
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              ["--star-opacity" as string]: String(star.opacity),
              ["--star-dur" as string]: `${star.durationSec}s`,
              ["--star-delay" as string]: `-${star.delaySec}s`,
            }}
          />
        ))}
      </div>

      <div className="ambience-moon-plate">
        <svg
          className="ambience-moon-svg"
          width="72"
          height="72"
          viewBox="0 0 72 72"
          fill="none"
        >
          <circle
            cx="36"
            cy="36"
            r="30"
            className="ambience-moon-orbit"
            strokeDasharray="2 3.5"
          />
          <path
            d="M36 3V7M36 65V69M3 36H7M65 36H69"
            className="ambience-moon-ticks"
          />
          <circle cx="36" cy="36" r="20" className="ambience-moon-disc" />
          {moon.litPath ? (
            <path d={moon.litPath} className="ambience-moon-lit" />
          ) : null}
        </svg>
        <span className="ambience-moon-caption">
          {moon.info.phaseName} · {moon.info.illuminationPercent}%
        </span>
      </div>
    </div>
  );
}

/**
 * 植木窗影：页角水墨银杏与竹叶剪影随风微摆
 */
function BotanicalShadowAmbience() {
  return (
    <div className="ambience-layer ambience-botanical">
      <svg
        className="ambience-botanical-sprig ambience-botanical-sprig--br"
        viewBox="0 0 340 380"
        fill="none"
      >
        <g
          className="ambience-botanical-shadow-copy"
          transform="translate(10, 12)"
        >
          <g className="ambience-botanical-sway-a">
            <path
              d="M332 374 C296 314 268 258 228 196 C198 148 166 106 126 62"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M236 208 C210 198 182 184 156 170"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <path
              d="M186 138 C176 112 174 86 178 58"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <path
              d="M128 64 C96 60 72 40 74 20 C88 22 98 30 106 36 C108 24 114 14 128 12 C142 26 144 46 128 64 Z"
              fill="currentColor"
            />
            <path
              d="M158 171 C132 186 100 182 88 160 C102 154 114 156 124 158 C118 146 120 132 132 124 C148 134 160 152 158 171 Z"
              fill="currentColor"
            />
            <path
              d="M178 60 C166 36 172 10 194 4 C198 16 196 28 194 36 C204 28 216 24 228 30 C222 48 202 60 178 60 Z"
              fill="currentColor"
            />
            <path
              d="M266 254 C244 268 214 266 202 246 C214 240 226 242 234 244 C230 232 232 220 242 214 C256 222 266 238 266 254 Z"
              fill="currentColor"
            />
          </g>
        </g>

        <g className="ambience-botanical-sway-a">
          <path
            d="M332 374 C296 314 268 258 228 196 C198 148 166 106 126 62"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M236 208 C210 198 182 184 156 170"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
          <path
            d="M186 138 C176 112 174 86 178 58"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <path
            d="M276 276 C296 246 310 218 320 184"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <path
            d="M128 64 C96 60 72 40 74 20 C88 22 98 30 106 36 C108 24 114 14 128 12 C142 26 144 46 128 64 Z"
            fill="currentColor"
          />
          <path
            d="M158 171 C132 186 100 182 88 160 C102 154 114 156 124 158 C118 146 120 132 132 124 C148 134 160 152 158 171 Z"
            fill="currentColor"
          />
          <path
            d="M178 60 C166 36 172 10 194 4 C198 16 196 28 194 36 C204 28 216 24 228 30 C222 48 202 60 178 60 Z"
            fill="currentColor"
          />
          <path
            d="M266 254 C244 268 214 266 202 246 C214 240 226 242 234 244 C230 232 232 220 242 214 C256 222 266 238 266 254 Z"
            fill="currentColor"
          />
        </g>

        <g className="ambience-botanical-sway-b">
          <path
            d="M336 336 C308 310 292 276 286 234"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <path
            d="M288 238 C266 224 248 200 244 176 C264 188 282 210 288 238 Z"
            fill="currentColor"
          />
          <path
            d="M294 268 C272 266 250 256 238 242 C258 240 278 250 294 268 Z"
            fill="currentColor"
          />
          <path
            d="M318 186 C304 166 300 144 306 124 C320 142 324 164 318 186 Z"
            fill="currentColor"
          />
        </g>
      </svg>

      <svg
        className="ambience-botanical-sprig ambience-botanical-sprig--tr"
        viewBox="0 0 240 220"
        fill="none"
      >
        <g className="ambience-botanical-sway-c">
          <path
            d="M236 6 C198 34 168 68 134 114 C116 138 98 158 76 176"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M170 66 C144 68 118 80 100 96 C126 98 152 88 170 66 Z"
            fill="currentColor"
          />
          <path
            d="M138 108 C114 102 90 104 70 116 C92 124 118 122 138 108 Z"
            fill="currentColor"
          />
          <path
            d="M114 140 C104 162 92 182 72 194 C78 170 92 152 114 140 Z"
            fill="currentColor"
          />
          <path
            d="M192 42 C180 62 174 82 174 102 C192 86 198 64 192 42 Z"
            fill="currentColor"
          />
        </g>
      </svg>
    </div>
  );
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  side: "left" | "right";
}

interface RainRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}

/**
 * 页边细雨：两侧留白斜雨 + 纸底微漪
 */
function MarginRainAmbience({
  reducedMotion,
  readingFocus,
  tabHidden,
}: {
  reducedMotion: boolean;
  readingFocus: boolean;
  tabHidden: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let isDark = document.documentElement.dataset.theme === "dark";

    const getMarginBounds = (w: number): { leftMax: number; rightMin: number } => {
      const contentWidth = Math.min(1080, w - 64);
      const rawMargin = Math.max(0, (w - contentWidth) / 2);
      if (rawMargin >= 72) {
        return { leftMax: rawMargin - 12, rightMin: w - rawMargin + 12 };
      }
      const edge = Math.max(28, Math.round(w * 0.12));
      return { leftMax: edge, rightMin: w - edge };
    };

    const spawnDrop = (
      side: "left" | "right",
      randomY: boolean,
    ): RainDrop => {
      const { leftMax, rightMin } = getMarginBounds(width);
      const span = Math.max(18, leftMax);
      const x =
        side === "left"
          ? Math.random() * span
          : rightMin + Math.random() * Math.max(18, width - rightMin);
      const depth = Math.random();
      return {
        x,
        y: randomY ? Math.random() * height : -20 - Math.random() * 90,
        len: 14 + depth * 22,
        speed: 5.4 + depth * 4.8,
        alpha: 0.08 + depth * 0.13,
        side,
      };
    };

    let drops: RainDrop[] = [];
    const ripples: RainRipple[] = [];

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const wide = width >= 1160;
      const countPerSide = wide ? 18 : 7;
      drops = [];
      for (let i = 0; i < countPerSide; i++) {
        drops.push(spawnDrop("left", true));
        drops.push(spawnDrop("right", true));
      }
      ripples.length = 0;
    };

    resize();

    const drawFrame = (advance: boolean) => {
      ctx.clearRect(0, 0, width, height);
      const { leftMax, rightMin } = getMarginBounds(width);
      const inkRgb = isDark ? "232, 226, 216" : "48, 45, 40";
      const slantRatio = 0.17;
      const narrowScale = width < 1160 ? 0.65 : 1;

      ctx.lineCap = "round";
      ctx.lineWidth = 1;

      for (let i = 0; i < drops.length; i++) {
        const d = drops[i]!;
        if (advance) {
          d.y += d.speed;
          d.x -= d.speed * slantRatio;
          if (d.y > height - 10) {
            if (ripples.length < 10 && Math.random() < 0.32) {
              ripples.push({
                x: d.x,
                y: height - 12 - Math.random() * 14,
                radius: 1.5,
                maxRadius: 11 + Math.random() * 10,
                alpha: (isDark ? 0.18 : 0.15) * narrowScale,
              });
            }
            drops[i] = spawnDrop(d.side, false);
            continue;
          }
          if (d.side === "left" && d.x < -12) {
            d.x = leftMax - 4;
          } else if (d.side === "right" && d.x < rightMin - 4) {
            drops[i] = spawnDrop("right", false);
            continue;
          }
        }

        const distToColumn =
          d.side === "left"
            ? Math.max(0, leftMax - d.x) / Math.max(1, leftMax)
            : Math.max(0, d.x - rightMin) / Math.max(1, width - rightMin);
        const edgeFade = Math.min(1, 0.25 + distToColumn * 0.95);
        const alpha = d.alpha * edgeFade * narrowScale;

        ctx.strokeStyle = `rgba(${inkRgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.len * slantRatio, d.y + d.len);
        ctx.stroke();
      }

      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i]!;
        if (advance) {
          rp.radius += 0.42;
          rp.alpha *= 0.93;
          if (rp.radius >= rp.maxRadius || rp.alpha < 0.01) {
            ripples.splice(i, 1);
            continue;
          }
        }
        ctx.strokeStyle = `rgba(${inkRgb}, ${rp.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rp.radius, rp.radius * 0.3, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    const themeObserver = new MutationObserver(() => {
      isDark = document.documentElement.dataset.theme === "dark";
      if (reducedMotion && !readingFocus && !tabHidden) {
        drawFrame(false);
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const onResize = () => {
      resize();
      if (reducedMotion && !readingFocus && !tabHidden) {
        drawFrame(false);
      }
    };

    window.addEventListener("resize", onResize, { passive: true });

    if (readingFocus || tabHidden) {
      ctx.clearRect(0, 0, width, height);
      return () => {
        themeObserver.disconnect();
        window.removeEventListener("resize", onResize);
      };
    }

    if (reducedMotion) {
      drawFrame(false);
      return () => {
        themeObserver.disconnect();
        window.removeEventListener("resize", onResize);
      };
    }

    let rafId = 0;
    let lastTick = 0;
    const FRAME_MS = 33;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (now - lastTick < FRAME_MS) return;
      lastTick = now;
      drawFrame(true);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      themeObserver.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [reducedMotion, readingFocus, tabHidden]);

  return (
    <div className="ambience-layer ambience-rain">
      <canvas ref={canvasRef} className="ambience-rain-canvas" />
    </div>
  );
}

export function StudyAmbienceLayer({
  siteTitle = "Folio",
  signatureStyle = "A",
}: {
  siteTitle?: string;
  signatureStyle?: HeroSignatureStyle;
}) {
  const { mode, mounted } = useStudyAmbience();
  const env = useEnvironmentPauseState();

  if (!mounted || mode === "off") {
    return null;
  }

  return (
    <div
      className="study-ambience-root"
      data-ambience-mode={mode}
      aria-hidden="true"
    >
      {mode === "press" ? (
        <PressDeskLampAmbience
          reducedMotion={env.reducedMotion}
          readingFocus={env.readingFocus}
          tabHidden={env.tabHidden}
        />
      ) : null}
      {mode === "calligraphy" ? (
        <CalligraphyWatermarkAmbience
          siteTitle={siteTitle}
          signatureStyle={signatureStyle}
        />
      ) : null}
      {mode === "celestial" ? <CelestialMoonAmbience /> : null}
      {mode === "botanical" ? <BotanicalShadowAmbience /> : null}
      {mode === "rain" ? (
        <MarginRainAmbience
          reducedMotion={env.reducedMotion}
          readingFocus={env.readingFocus}
          tabHidden={env.tabHidden}
        />
      ) : null}
    </div>
  );
}
