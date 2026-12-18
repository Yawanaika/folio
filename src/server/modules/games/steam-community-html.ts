import "server-only";
import {
  buildSteamBadgeUrl,
  type SteamAchievementSummaryDto,
  type SteamGameBadgeDto,
} from "./contracts";

const COMMUNITY_HTML_TIMEOUT_MS = 7_000;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number.parseInt(code, 10);
      return Number.isInteger(n) && n > 0 && n <= 0x10ffff
        ? String.fromCodePoint(n)
        : "";
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function toHttpsUrl(raw: string): string {
  const s = decodeHtmlEntities(raw).trim();
  if (!s) return "";
  if (s.startsWith("https://")) return s;
  if (s.startsWith("http://")) return `https://${s.slice("http://".length)}`;
  if (s.startsWith("//")) return `https:${s}`;
  return "";
}

function parseIntLoose(raw: string | undefined): number {
  if (!raw) return 0;
  const n = Number.parseInt(raw.replace(/,/g, ""), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Parses a Steam Community gamecards page
 * (`https://steamcommunity.com/profiles/<id>/gamecards/<appid>/?l=schinese`)
 * to extract the player's crafted game badge (title, official PNG icon, level,
 * XP, and unlock text). Works with or without a Steam Web API key.
 */
export function parseSteamGamecardsHtml(
  html: string,
  steamId64: string,
  appId: number,
  isFoil = false,
): SteamGameBadgeDto | null {
  const startIdx = html.indexOf("badge_current");
  if (startIdx < 0) return null;

  // Slice just the current badge block before trading card grid starts
  const tail = html.slice(startIdx, startIdx + 4500);
  const stopMarkers = [
    "badge_cards",
    "badge_progress_info",
    "gamecards_inventorylink",
    "badge_detail_tasks",
  ];
  let endIdx = tail.length;
  for (const marker of stopMarkers) {
    const idx = tail.indexOf(marker);
    if (idx > 0 && idx < endIdx) {
      endIdx = idx;
    }
  }
  const section = tail.slice(0, endIdx);

  // Empty circle indicates the user has NOT crafted this badge yet
  if (section.includes("badge_empty_circle")) {
    return null;
  }

  const titleMatch = section.match(
    /<div[^>]*class="[^"]*badge_info_title[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
  );
  const name = titleMatch?.[1] ? stripTags(titleMatch[1]) : "";

  const unlockedMatch = section.match(
    /<div[^>]*class="[^"]*badge_info_unlocked[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
  );
  const unlockedText = unlockedMatch?.[1]
    ? stripTags(unlockedMatch[1])
        .replace(/^(?:解锁于[:：]?\s*|Unlocked\s+)/i, "")
        .replace(/\s*解锁$/, "")
        .trim()
    : "";

  const plainText = stripTags(section);

  const levelMatch =
    plainText.match(/等级\s*(\d+)/i) ??
    plainText.match(/Level\s*(\d+)/i) ??
    plainText.match(/(\d+)\s*级/);
  let level = parseIntLoose(levelMatch?.[1]);

  const xpMatch = plainText.match(/(\d[\d,]*)\s*(?:经验值|XP)/i);
  const xp = parseIntLoose(xpMatch?.[1]);

  if (level === 0) {
    if (isFoil && (xp > 0 || unlockedText)) {
      level = 1;
    } else if (xp >= 100 && xp <= 500) {
      level = Math.round(xp / 100);
    }
  }

  // Must have concrete evidence of a crafted badge
  if (level <= 0 && xp <= 0 && !unlockedText) {
    return null;
  }

  const iconMatch =
    section.match(
      /<img[^>]*class="[^"]*badge_icon[^"]*"[^>]*src="([^"]+)"/i,
    ) ??
    section.match(
      /<img[^>]*src="([^"]+)"[^>]*class="[^"]*badge_icon[^"]*"/i,
    );
  const iconUrl = iconMatch?.[1] ? toHttpsUrl(iconMatch[1]) : "";

  return {
    badgeId: 1,
    appId,
    name: name.slice(0, 120),
    iconUrl,
    level: Math.max(1, level),
    xp,
    isFoil,
    completionTime: null,
    unlockedText: unlockedText.slice(0, 80),
    scarcity: 0,
    badgeUrl: buildSteamBadgeUrl(steamId64, appId, isFoil),
  };
}

export interface SteamProfileHtmlGameData {
  appId: number;
  badge: SteamGameBadgeDto | null;
  achievements: SteamAchievementSummaryDto | null;
}

export interface SteamProfileHtmlEnrichment {
  steamLevel: number | null;
  badgesCount: number | null;
  totalGamesCount: number | null;
  currentGameName: string;
  recentByAppId: Map<number, SteamProfileHtmlGameData>;
}

/**
 * Parses Steam Community's public profile HTML (`/?l=schinese`) to extract
 * Steam level, total badges/games counts, current game name, and each recent
 * game's achievement progress bar, recent achievement icons, and badge info.
 */
export function parseSteamProfileHtml(
  html: string,
  steamId64: string,
): SteamProfileHtmlEnrichment {
  const levelMatch = html.match(
    /<span[^>]*class="[^"]*friendPlayerLevelNum[^"]*"[^>]*>\s*(\d+)\s*<\/span>/i,
  );
  const steamLevel = levelMatch?.[1] ? parseIntLoose(levelMatch[1]) : null;

  const badgesCountMatch = html.match(
    /\/badges\/?["'][^>]*>[\s\S]{0,400}?<span[^>]*class="[^"]*profile_count_link_total[^"]*"[^>]*>\s*([\d,]+)\s*<\/span>/i,
  );
  const badgesCount = badgesCountMatch?.[1]
    ? parseIntLoose(badgesCountMatch[1])
    : null;

  const gamesCountMatch = html.match(
    /\/games\/?\?tab=all["'][^>]*>[\s\S]{0,400}?<span[^>]*class="[^"]*profile_count_link_total[^"]*"[^>]*>\s*([\d,]+)\s*<\/span>/i,
  );
  const totalGamesCount = gamesCountMatch?.[1]
    ? parseIntLoose(gamesCountMatch[1])
    : null;

  const inGameMatch = html.match(
    /<div[^>]*class="[^"]*profile_in_game_name[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
  );
  const currentGameName = inGameMatch?.[1]
    ? stripTags(inGameMatch[1]).slice(0, 160)
    : "";

  const recentByAppId = new Map<number, SteamProfileHtmlGameData>();
  const parts = html.split(/<div\s+class="recent_game"\s*>/i);

  for (let i = 1; i < parts.length; i += 1) {
    const block = parts[i]!.slice(0, 8000);
    const appMatch = block.match(
      /https?:\/\/(?:store\.steampowered|steamcommunity)\.com\/app\/(\d+)/i,
    );
    const appId = parseIntLoose(appMatch?.[1]);
    if (appId <= 0) continue;

    // 1. Parse Achievement progress + icons inside recent_game block
    let achievements: SteamAchievementSummaryDto | null = null;
    const achSectionIdx = block.indexOf("game_info_achievements");
    if (achSectionIdx >= 0) {
      const achChunk = block.slice(achSectionIdx, achSectionIdx + 5000);
      // Take only the summary header before individual achievement tiles, then strip all HTML tags
      // so attribute URLs (e.g. apps/230410/19eb...) can never be matched as ratios.
      const firstTileIdx = achChunk.search(
        /<div[^>]*class="[^"]*game_info_achievement\b/i,
      );
      const summaryHtml =
        firstTileIdx > 0 ? achChunk.slice(0, firstTileIdx) : achChunk;
      const summaryPlainText = stripTags(summaryHtml);

      let unlocked = 0;
      let total = 0;

      // Simplified / Traditional Chinese format: "193 项中的 180 项" / "193 項中的 180 項"
      const zhRatioMatch = summaryPlainText.match(
        /(\d[\d,]*)\s*[项項个個]\s*中的\s*(\d[\d,]*)\s*[项項个個]?/,
      );
      if (zhRatioMatch?.[1] && zhRatioMatch?.[2]) {
        total = parseIntLoose(zhRatioMatch[1]);
        unlocked = parseIntLoose(zhRatioMatch[2]);
      } else {
        // English / Slash format: "180 of 193" or "180 / 193"
        const ratioMatch = summaryPlainText.match(
          /(\d[\d,]*)\s*(?:\/|of)\s*(\d[\d,]*)\b/i,
        );
        if (ratioMatch?.[1] && ratioMatch?.[2]) {
          unlocked = parseIntLoose(ratioMatch[1]);
          total = parseIntLoose(ratioMatch[2]);
        }
      }

      if (total > 0) {
        const recentUnlocked: SteamAchievementSummaryDto["recentUnlocked"] = [];
        const iconRe =
          /<div[^>]*class="[^"]*game_info_achievement[^"]*"[^>]*data-tooltip-text="([^"]*)"[^>]*>[\s\S]{0,400}?<img[^>]*src="([^"]+)"/gi;
        let m: RegExpExecArray | null;
        let idx = 0;
        while ((m = iconRe.exec(achChunk)) !== null && recentUnlocked.length < 6) {
          const tooltipRaw = decodeHtmlEntities(m[1] ?? "");
          const iconUrl = toHttpsUrl(m[2] ?? "");
          const lines = tooltipRaw
            .split(/<br\s*\/?>|\n/i)
            .map((line) => stripTags(line))
            .filter(Boolean);
          const achName = lines[0] ?? `成就 #${idx + 1}`;
          const achDesc = lines.slice(1).join(" · ");
          if (iconUrl || achName) {
            recentUnlocked.push({
              apiName: `html_${appId}_${idx}`,
              name: achName.slice(0, 160),
              description: achDesc.slice(0, 260),
              iconUrl,
              unlockedAt: null,
            });
            idx += 1;
          }
        }

        const clampedUnlocked = Math.min(unlocked, total);
        achievements = {
          unlocked: clampedUnlocked,
          total,
          percent: Math.round((clampedUnlocked / total) * 100),
          isPerfect: clampedUnlocked === total && total > 0,
          recentUnlocked,
        };
      }
    }

    // 2. Parse Game Badge inside recent_game block (game_info_badge)
    let badge: SteamGameBadgeDto | null = null;
    const badgeIdx = block.indexOf("game_info_badge");
    if (badgeIdx >= 0) {
      const badgeChunk = block.slice(badgeIdx, badgeIdx + 2000);
      const iconMatch = badgeChunk.match(/<img[^>]*src="([^"]+)"/i);
      const nameMatch = badgeChunk.match(
        /<div[^>]*class="[^"]*name[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
      );
      const xpMatch = badgeChunk.match(
        /<div[^>]*class="[^"]*xp[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
      );
      const isFoil = /border=1/i.test(badgeChunk);
      const xpText = xpMatch?.[1] ? stripTags(xpMatch[1]) : "";
      const xp = parseIntLoose(xpText.match(/(\d[\d,]*)/)?.[1]);
      const name = nameMatch?.[1] ? stripTags(nameMatch[1]) : "";
      const iconUrl = iconMatch?.[1] ? toHttpsUrl(iconMatch[1]) : "";
      const inferredLevel = isFoil
        ? 1
        : xp >= 100 && xp <= 500
          ? Math.round(xp / 100)
          : xp > 0
            ? 1
            : 0;

      if (inferredLevel > 0 || name) {
        badge = {
          badgeId: 1,
          appId,
          name: name.slice(0, 120),
          iconUrl,
          level: Math.max(1, inferredLevel),
          xp,
          isFoil,
          completionTime: null,
          unlockedText: "",
          scarcity: 0,
          badgeUrl: buildSteamBadgeUrl(steamId64, appId, isFoil),
        };
      }
    }

    recentByAppId.set(appId, { appId, badge, achievements });
  }

  return {
    steamLevel,
    badgesCount,
    totalGamesCount,
    currentGameName,
    recentByAppId,
  };
}

async function fetchCommunityHtml(
  fetchImpl: typeof fetch,
  url: string,
): Promise<string | null> {
  try {
    const res = await fetchImpl(url, {
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "User-Agent": "Folio-Steam-Showcase/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(COMMUNITY_HTML_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export async function fetchSteamProfileHtmlEnrichment(
  fetchImpl: typeof fetch,
  steamId64: string,
): Promise<SteamProfileHtmlEnrichment | null> {
  const html = await fetchCommunityHtml(
    fetchImpl,
    `https://steamcommunity.com/profiles/${steamId64}/?l=schinese`,
  );
  if (!html) return null;
  return parseSteamProfileHtml(html, steamId64);
}

/**
 * Fetches crafted standard & foil game badge details directly from Steam
 * Community's public gamecards pages so badge title, exact level, XP, and
 * official badge PNG artwork are available in both Web API and public modes.
 */
export async function fetchSteamGamecardsBadges(
  fetchImpl: typeof fetch,
  steamId64: string,
  appId: number,
): Promise<SteamGameBadgeDto[]> {
  const [normalHtml, foilHtml] = await Promise.all([
    fetchCommunityHtml(
      fetchImpl,
      `https://steamcommunity.com/profiles/${steamId64}/gamecards/${appId}/?l=schinese`,
    ),
    fetchCommunityHtml(
      fetchImpl,
      `https://steamcommunity.com/profiles/${steamId64}/gamecards/${appId}/?border=1&l=schinese`,
    ),
  ]);

  const badges: SteamGameBadgeDto[] = [];
  if (foilHtml) {
    const foil = parseSteamGamecardsHtml(foilHtml, steamId64, appId, true);
    if (foil) badges.push(foil);
  }
  if (normalHtml) {
    const normal = parseSteamGamecardsHtml(normalHtml, steamId64, appId, false);
    if (normal) badges.push(normal);
  }
  return badges;
}

/**
 * Merges badge records from Web API (`GetBadges/v1`) and Steam Community HTML
 * (`gamecards` / profile page), keeping Web API timestamps & scarcity while
 * enriching official badge PNG icons, localized names, and missing badges.
 */
export function mergeSteamGameBadges(
  primary: SteamGameBadgeDto[],
  enrichment: SteamGameBadgeDto[],
): SteamGameBadgeDto[] {
  const byVariant = new Map<string, SteamGameBadgeDto>();

  for (const b of primary) {
    byVariant.set(b.isFoil ? "foil" : "std", { ...b });
  }

  for (const extra of enrichment) {
    const key = extra.isFoil ? "foil" : "std";
    const existing = byVariant.get(key);
    if (existing) {
      byVariant.set(key, {
        ...existing,
        name: existing.name || extra.name,
        iconUrl: existing.iconUrl || extra.iconUrl,
        level: Math.max(existing.level, extra.level),
        xp: Math.max(existing.xp, extra.xp),
        unlockedText: existing.unlockedText || extra.unlockedText,
        badgeUrl: existing.badgeUrl || extra.badgeUrl,
      });
    } else {
      byVariant.set(key, { ...extra });
    }
  }

  return Array.from(byVariant.values()).sort((a, b) => {
    if (a.isFoil !== b.isFoil) return a.isFoil ? -1 : 1;
    return b.level - a.level;
  });
}
