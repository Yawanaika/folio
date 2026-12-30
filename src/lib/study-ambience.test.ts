import { describe, expect, it } from "vitest";
import {
  buildLunarLitPath,
  computeLunarPhase,
  DEFAULT_STUDY_AMBIENCE,
  generateCelestialStars,
  getStudyAmbienceOption,
  isStudyAmbienceMode,
  parseStudyAmbienceMode,
  STUDY_AMBIENCE_OPTIONS,
} from "./study-ambience";

describe("study-ambience utilities", () => {
  it("validates and parses retained ambience modes with safe fallback", () => {
    const expectedModes = [
      "off",
      "press",
      "calligraphy",
      "celestial",
      "botanical",
      "rain",
    ] as const;

    for (const mode of expectedModes) {
      expect(isStudyAmbienceMode(mode)).toBe(true);
      expect(parseStudyAmbienceMode(mode)).toBe(mode);
    }

    // Pruned or unknown modes safely fall back
    expect(isStudyAmbienceMode("music")).toBe(false);
    expect(isStudyAmbienceMode("windowlight")).toBe(false);
    expect(isStudyAmbienceMode("ripple")).toBe(false);
    expect(isStudyAmbienceMode(null)).toBe(false);
    expect(parseStudyAmbienceMode("music")).toBe(DEFAULT_STUDY_AMBIENCE);
    expect(parseStudyAmbienceMode(undefined, "off")).toBe("off");

    expect(STUDY_AMBIENCE_OPTIONS).toHaveLength(6);
    expect(getStudyAmbienceOption("press").label).toBe("精装书灯");
    expect(getStudyAmbienceOption("calligraphy").label).toBe("落墨水印");
    expect(getStudyAmbienceOption("botanical").label).toBe("植木窗影");
  });

  it("computes accurate astronomical lunar phases across the synodic cycle", () => {
    const newMoon = computeLunarPhase(new Date(Date.UTC(2000, 0, 6, 18, 14, 0)));
    expect(newMoon.phaseName).toBe("新月");
    expect(newMoon.illuminationPercent).toBe(0);

    const firstQuarter = computeLunarPhase(
      new Date(Date.UTC(2000, 0, 14, 3, 25, 0)),
    );
    expect(firstQuarter.phaseName).toBe("上弦月");
    expect(firstQuarter.illuminationPercent).toBeGreaterThanOrEqual(48);
    expect(firstQuarter.illuminationPercent).toBeLessThanOrEqual(52);
    expect(firstQuarter.waxing).toBe(true);

    const fullMoon = computeLunarPhase(
      new Date(Date.UTC(2000, 0, 21, 12, 36, 0)),
    );
    expect(fullMoon.phaseName).toBe("满月");
    expect(fullMoon.illuminationPercent).toBe(100);

    const lastQuarter = computeLunarPhase(
      new Date(Date.UTC(2000, 0, 28, 21, 47, 0)),
    );
    expect(lastQuarter.phaseName).toBe("下弦月");
    expect(lastQuarter.illuminationPercent).toBeGreaterThanOrEqual(48);
    expect(lastQuarter.illuminationPercent).toBeLessThanOrEqual(52);
    expect(lastQuarter.waxing).toBe(false);
  });

  it("builds valid SVG paths for new, quarter, crescent, gibbous, and full moons", () => {
    expect(buildLunarLitPath(0, 36, 36, 20)).toBe("");
    expect(buildLunarLitPath(0.999, 36, 36, 20)).toBe("");

    const fullPath = buildLunarLitPath(0.5, 36, 36, 20);
    expect(fullPath).toContain("A 20 20 0 1 1");

    const waxingCrescent = buildLunarLitPath(0.125, 36, 36, 20);
    expect(waxingCrescent).toMatch(/A 20 20 0 0 1 .* A .* 20 0 0 0/);

    const firstQuarter = buildLunarLitPath(0.25, 36, 36, 20);
    expect(firstQuarter).toContain("A 20 20 0 0 1 36 56 L 36 16 Z");

    const waxingGibbous = buildLunarLitPath(0.375, 36, 36, 20);
    expect(waxingGibbous).toMatch(/A 20 20 0 0 1 .* A .* 20 0 0 1/);

    const waningGibbous = buildLunarLitPath(0.625, 36, 36, 20);
    expect(waningGibbous).toMatch(/A 20 20 0 0 0 .* A .* 20 0 0 0/);

    const waningCrescent = buildLunarLitPath(0.875, 36, 36, 20);
    expect(waningCrescent).toMatch(/A 20 20 0 0 0 .* A .* 20 0 0 1/);
  });

  it("generates deterministic margin-biased star coordinates", () => {
    const starsA = generateCelestialStars(36);
    const starsB = generateCelestialStars(36);
    expect(starsA).toEqual(starsB);
    expect(starsA).toHaveLength(36);

    for (const star of starsA) {
      expect(star.x).toBeGreaterThanOrEqual(0);
      expect(star.x).toBeLessThanOrEqual(100);
      expect(star.y).toBeGreaterThanOrEqual(0);
      expect(star.y).toBeLessThanOrEqual(100);
      expect(star.durationSec).toBeGreaterThanOrEqual(6.5);
    }
  });
});
