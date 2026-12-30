export type StudyAmbienceMode =
  | "off"
  | "press"
  | "calligraphy"
  | "celestial"
  | "botanical"
  | "rain";

export type StudyAmbienceGroup = "none" | "editorial" | "story";

export interface StudyAmbienceOption {
  id: StudyAmbienceMode;
  group: StudyAmbienceGroup;
  label: string;
  shortLabel: string;
  description: string;
}

export const STUDY_AMBIENCE_STORAGE_KEY = "folio-ambience";
export const DEFAULT_STUDY_AMBIENCE: StudyAmbienceMode = "press";

export const STUDY_AMBIENCE_OPTIONS: readonly StudyAmbienceOption[] = [
  {
    id: "off",
    group: "none",
    label: "静谧纸面",
    shortLabel: "关闭",
    description: "纯净纸面，关闭额外动态",
  },
  {
    id: "press",
    group: "editorial",
    label: "精装书灯",
    shortLabel: "精装书灯",
    description: "滚动印刷套准标尺 · 书灯柔光追随",
  },
  {
    id: "calligraphy",
    group: "editorial",
    label: "落墨水印",
    shortLabel: "落墨水印",
    description: "站点手写签名慢绘 · 落笔即定格",
  },
  {
    id: "celestial",
    group: "story",
    label: "星夜月相",
    shortLabel: "星夜月相",
    description: "当日真实月相 · 夜空极淡星尘",
  },
  {
    id: "botanical",
    group: "story",
    label: "植木窗影",
    shortLabel: "植木窗影",
    description: "页角水墨枝叶 · 轻风窗影微摆",
  },
  {
    id: "rain",
    group: "story",
    label: "页边细雨",
    shortLabel: "页边细雨",
    description: "两侧留白斜雨 · 纸底落地微漪",
  },
] as const;

const VALID_MODES = new Set<string>(STUDY_AMBIENCE_OPTIONS.map((o) => o.id));

export function isStudyAmbienceMode(value: unknown): value is StudyAmbienceMode {
  return typeof value === "string" && VALID_MODES.has(value);
}

export function parseStudyAmbienceMode(
  value: unknown,
  fallback: StudyAmbienceMode = DEFAULT_STUDY_AMBIENCE,
): StudyAmbienceMode {
  return isStudyAmbienceMode(value) ? value : fallback;
}

export function getStudyAmbienceOption(
  mode: StudyAmbienceMode,
): StudyAmbienceOption {
  const found = STUDY_AMBIENCE_OPTIONS.find((item) => item.id === mode);
  return found ?? STUDY_AMBIENCE_OPTIONS[1]!;
}

/**
 * Astronomical synodic month calculation anchored to known New Moon:
 * 2000-01-06 18:14 UTC (JD 2451550.25972)
 */
const SYNODIC_MONTH_DAYS = 29.530588853;
const KNOWN_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14, 0);
const MS_PER_DAY = 86_400_000;

export interface LunarPhaseInfo {
  /** Normalized lunar cycle in [0, 1): 0=New, 0.25=First Quarter, 0.5=Full, 0.75=Last Quarter */
  cycle: number;
  /** Days elapsed since New Moon */
  ageDays: number;
  /** Illuminated fraction in [0, 1] */
  illumination: number;
  /** Rounded illumination percentage 0..100 */
  illuminationPercent: number;
  /** Chinese 8-phase astronomical name */
  phaseName: string;
  /** Whether moon is waxing (0 <= cycle < 0.5) */
  waxing: boolean;
}

export function computeLunarPhase(date: Date = new Date()): LunarPhaseInfo {
  const daysSinceRef = (date.getTime() - KNOWN_NEW_MOON_MS) / MS_PER_DAY;
  const rawCycles = daysSinceRef / SYNODIC_MONTH_DAYS;
  const cycle = ((rawCycles % 1) + 1) % 1;
  const ageDays = cycle * SYNODIC_MONTH_DAYS;
  const illumination = (1 - Math.cos(2 * Math.PI * cycle)) / 2;
  const illuminationPercent = Math.round(illumination * 100);
  const waxing = cycle < 0.5;

  let phaseName: string;
  if (cycle < 0.03 || cycle >= 0.97) {
    phaseName = "新月";
  } else if (cycle < 0.22) {
    phaseName = "蛾眉月";
  } else if (cycle < 0.28) {
    phaseName = "上弦月";
  } else if (cycle < 0.47) {
    phaseName = "盈凸月";
  } else if (cycle < 0.53) {
    phaseName = "满月";
  } else if (cycle < 0.72) {
    phaseName = "亏凸月";
  } else if (cycle < 0.78) {
    phaseName = "下弦月";
  } else {
    phaseName = "残月";
  }

  return {
    cycle,
    ageDays,
    illumination,
    illuminationPercent,
    phaseName,
    waxing,
  };
}

/**
 * Generates an SVG path representing the illuminated portion of the moon
 * as seen from the Northern Hemisphere (right limb lit while waxing).
 */
export function buildLunarLitPath(
  cycle: number,
  cx: number,
  cy: number,
  r: number,
): string {
  const normalized = ((cycle % 1) + 1) % 1;
  const cosVal = Math.cos(2 * Math.PI * normalized);
  const illumination = (1 - cosVal) / 2;

  const fmt = (n: number) => Number(n.toFixed(2));
  const topY = fmt(cy - r);
  const bottomY = fmt(cy + r);
  const cxF = fmt(cx);
  const rF = fmt(r);

  if (illumination < 0.015) {
    return "";
  }
  if (illumination > 0.985) {
    return `M ${cxF} ${topY} A ${rF} ${rF} 0 1 1 ${cxF} ${bottomY} A ${rF} ${rF} 0 1 1 ${cxF} ${topY} Z`;
  }

  const waxing = normalized < 0.5;
  const outerSweep = waxing ? 1 : 0;
  const rx = fmt(Math.abs(cosVal) * r);

  if (rx < 0.25) {
    return `M ${cxF} ${topY} A ${rF} ${rF} 0 0 ${outerSweep} ${cxF} ${bottomY} L ${cxF} ${topY} Z`;
  }

  let innerSweep: 0 | 1;
  if (waxing) {
    innerSweep = cosVal > 0 ? 0 : 1;
  } else {
    innerSweep = cosVal < 0 ? 0 : 1;
  }

  return `M ${cxF} ${topY} A ${rF} ${rF} 0 0 ${outerSweep} ${cxF} ${bottomY} A ${rx} ${rF} 0 0 ${innerSweep} ${cxF} ${topY} Z`;
}

export interface CelestialStar {
  id: number;
  x: number;
  y: number;
  size: number;
  opacity: number;
  twinkle: boolean;
  sparkle: boolean;
  durationSec: number;
  delaySec: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic starfield biased toward the upper canopy and outer side margins
 * so stars frame the reading column without crowding body typography.
 */
export function generateCelestialStars(count = 36): CelestialStar[] {
  const rand = mulberry32(20260719);
  const stars: CelestialStar[] = [];

  for (let i = 0; i < count; i++) {
    let x: number;
    let y: number;

    if (i < Math.round(count * 0.52)) {
      x = 3 + rand() * 82;
      y = 5 + rand() * 27;
      if (x > 74 && y < 24) {
        x -= 26;
      }
    } else if (i % 2 === 0) {
      x = 1.5 + rand() * 14.5;
      y = 26 + rand() * 64;
    } else {
      x = 84 + rand() * 14.5;
      y = 28 + rand() * 62;
    }

    const size = Number((1.1 + rand() * 1.4).toFixed(2));
    const opacity = Number((0.26 + rand() * 0.52).toFixed(2));
    const twinkle = rand() > 0.42;
    const sparkle = i === 2 || i === 9 || i === 18 || i === 29;
    const durationSec = Number((6.5 + rand() * 7).toFixed(1));
    const delaySec = Number((rand() * 8.5).toFixed(1));

    stars.push({
      id: i,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      size: sparkle ? Math.max(size, 2.2) : size,
      opacity: sparkle ? Math.min(0.86, opacity + 0.14) : opacity,
      twinkle,
      sparkle,
      durationSec,
      delaySec,
    });
  }

  return stars;
}
