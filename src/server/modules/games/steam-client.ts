import "server-only";
import { errors } from "@/server/http/errors";
import {
  buildSteamBadgeUrl,
  buildSteamFallbackHeaderUrl,
  buildSteamHeaderUrl,
  buildSteamIconUrl,
  buildSteamStoreUrl,
  type NormalizedSteamIdentifier,
  type SteamAchievementSummaryDto,
  type SteamGameBadgeDto,
  type SteamGameItemDto,
  type SteamOnlineState,
  type SteamProfileDto,
  type SteamSnapshotDto,
} from "./contracts";
import {
  fetchSteamGamecardsBadges,
  fetchSteamProfileHtmlEnrichment,
  mergeSteamGameBadges,
} from "./steam-community-html";

const STEAM_API_TIMEOUT_MS = 10_000;
const ENRICH_TIMEOUT_MS = 6_000;
const STEAM_ASSET_CDN_BASE =
  "https://shared.fastly.steamstatic.com/store_item_assets/";

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function asString(v: unknown, maxLen = 400): string {
  return typeof v === "string" ? v.trim().slice(0, maxLen) : "";
}

function asNonNegInt(v: unknown): number {
  const num = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

function epochSecondsToIso(sec: unknown): string | null {
  const n = asNonNegInt(sec);
  if (n <= 0) return null;
  const d = new Date(n * 1000);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function safeHttpsUrl(v: unknown): string {
  const s = asString(v, 1024);
  if (!s) return "";
  if (s.startsWith("https://")) return s;
  if (s.startsWith("http://")) return `https://${s.slice("http://".length)}`;
  return "";
}

function mapPersonaState(
  personaState: number,
  currentGameName: string,
): { onlineState: SteamOnlineState; statusLabel: string } {
  if (currentGameName) {
    return {
      onlineState: "in-game",
      statusLabel: `正在游玩 ${currentGameName}`,
    };
  }
  switch (personaState) {
    case 1:
      return { onlineState: "online", statusLabel: "在线" };
    case 2:
      return { onlineState: "away", statusLabel: "忙碌" };
    case 3:
      return { onlineState: "away", statusLabel: "离开" };
    case 4:
      return { onlineState: "away", statusLabel: "打盹" };
    case 5:
      return { onlineState: "online", statusLabel: "想交易" };
    case 6:
      return { onlineState: "online", statusLabel: "想玩游戏" };
    default:
      return { onlineState: "offline", statusLabel: "离线" };
  }
}

async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs = STEAM_API_TIMEOUT_MS,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Folio-Steam-Showcase/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw errors.upstream("无法连接 Steam Web API，请稍后再试");
  }

  if (res.status === 401 || res.status === 403) {
    throw errors.upstream(
      "Steam Web API Key 无效或无权访问，请检查后台 Steam OAuth 配置",
    );
  }
  if (!res.ok) {
    throw errors.upstream(`Steam Web API 返回错误（HTTP ${res.status}）`);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw errors.upstream("Steam Web API 返回了无效的 JSON 响应");
  }

  const record = asRecord(data);
  if (!record) {
    throw errors.upstream("Steam Web API 响应结构异常");
  }
  return record;
}

async function resolveVanityUrl(
  fetchImpl: typeof fetch,
  apiKey: string,
  vanity: string,
): Promise<string> {
  const url = new URL(
    "https://api.steampowered.com/ISteamUser/ResolveVanityURL/v0001/",
  );
  url.searchParams.set("key", apiKey);
  url.searchParams.set("vanityurl", vanity);

  const payload = await fetchJson(fetchImpl, url.toString());
  const resp = asRecord(payload.response);
  const success = asNonNegInt(resp?.success);
  const steamId64 = asString(resp?.steamid, 32);

  if (success !== 1 || !/^\d{17}$/.test(steamId64)) {
    throw errors.notFound(
      `未能解析 Steam 自定义 ID「${vanity}」，请确认该 Steam ID 是否正确`,
    );
  }
  return steamId64;
}

function buildGameItem(params: {
  appId: number;
  name: string;
  playtimeForeverMinutes: number;
  playtime2WeeksMinutes?: number;
  lastPlayedAt?: string | null;
  iconHash?: string;
}): SteamGameItemDto {
  const appId = params.appId;
  return {
    appId,
    name: params.name.trim() || `App #${appId}`,
    playtimeForeverMinutes: Math.max(
      0,
      Math.floor(params.playtimeForeverMinutes),
    ),
    playtime2WeeksMinutes: Math.max(
      0,
      Math.floor(params.playtime2WeeksMinutes ?? 0),
    ),
    lastPlayedAt: params.lastPlayedAt ?? null,
    iconUrl: params.iconHash ? buildSteamIconUrl(appId, params.iconHash) : "",
    headerUrl: buildSteamHeaderUrl(appId),
    fallbackHeaderUrl: buildSteamFallbackHeaderUrl(appId),
    storeUrl: buildSteamStoreUrl(appId),
    badges: [],
    achievements: null,
  };
}

/**
 * Resolves the latest official Steam Store header artwork URLs (including
 * content-hashed assets for live-service games such as Warframe) via:
 * 1. `IStoreBrowseService/GetItems/v1` (single batched request, no API key needed)
 * 2. Fallback to `store.steampowered.com/api/appdetails` for any unresolved AppID
 */
async function fetchLatestStoreHeaderImages(
  fetchImpl: typeof fetch,
  appIds: number[],
): Promise<Map<number, { headerUrl: string; localizedName?: string }>> {
  const result = new Map<number, { headerUrl: string; localizedName?: string }>();
  const uniqueIds = Array.from(new Set(appIds.filter((id) => id > 0))).slice(
    0,
    12,
  );
  if (uniqueIds.length === 0) return result;

  // 1. Batched IStoreBrowseService/GetItems/v1 — returns live hashed header paths
  try {
    const inputJson = JSON.stringify({
      ids: uniqueIds.map((appid) => ({ appid })),
      context: {
        language: "schinese",
        country_code: "CN",
      },
      data_request: {
        include_assets: true,
      },
    });
    const browseUrl = new URL(
      "https://api.steampowered.com/IStoreBrowseService/GetItems/v1/",
    );
    browseUrl.searchParams.set("input_json", inputJson);

    const res = await fetchImpl(browseUrl.toString(), {
      headers: {
        Accept: "application/json",
        "User-Agent": "Folio-Steam-Showcase/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(ENRICH_TIMEOUT_MS),
    });

    if (res.ok) {
      const payload = asRecord(await res.json().catch(() => null));
      const response = asRecord(payload?.response);
      const storeItems = Array.isArray(response?.store_items)
        ? response.store_items
        : [];

      for (const rawItem of storeItems) {
        const item = asRecord(rawItem);
        if (!item) continue;
        const appId = asNonNegInt(item.appid);
        if (appId <= 0) continue;

        const assets = asRecord(item.assets);
        const format = asString(assets?.asset_url_format, 400);
        const headerFile =
          asString(assets?.header, 300) ||
          asString(assets?.main_capsule, 300) ||
          asString(assets?.small_capsule, 300);

        if (format && headerFile) {
          const relativePath = format.includes("${FILENAME}")
            ? format.replace("${FILENAME}", headerFile)
            : `${format.replace(/\/+$/, "")}/${headerFile.replace(/^\/+/, "")}`;
          const fullUrl = relativePath.startsWith("http")
            ? safeHttpsUrl(relativePath)
            : `${STEAM_ASSET_CDN_BASE}${relativePath.replace(/^\/+/, "")}`;
          if (fullUrl) {
            result.set(appId, {
              headerUrl: fullUrl,
              localizedName: asString(item.name, 160) || undefined,
            });
          }
        }
      }
    }
  } catch {
    // Fall through to appdetails fallback for unresolved apps
  }

  // 2. Fallback via Store appdetails for any AppID not resolved above
  const missingIds = uniqueIds.filter((id) => !result.has(id)).slice(0, 6);
  if (missingIds.length > 0) {
    await Promise.allSettled(
      missingIds.map(async (appId) => {
        try {
          const detailUrl = new URL(
            "https://store.steampowered.com/api/appdetails",
          );
          detailUrl.searchParams.set("appids", String(appId));
          detailUrl.searchParams.set("filters", "basic");
          detailUrl.searchParams.set("l", "schinese");

          const res = await fetchImpl(detailUrl.toString(), {
            headers: {
              Accept: "application/json",
              "User-Agent": "Folio-Steam-Showcase/1.0",
            },
            cache: "no-store",
            signal: AbortSignal.timeout(ENRICH_TIMEOUT_MS),
          });
          if (!res.ok) return;
          const payload = asRecord(await res.json().catch(() => null));
          const entry = asRecord(payload?.[String(appId)]);
          if (!entry || entry.success !== true) return;
          const data = asRecord(entry.data);
          const headerImage = safeHttpsUrl(data?.header_image);
          if (headerImage) {
            result.set(appId, {
              headerUrl: headerImage,
              localizedName: asString(data?.name, 160) || undefined,
            });
          }
        } catch {
          // Keep static fallback URL
        }
      }),
    );
  }

  return result;
}

interface AchievementSchemaEntry {
  displayName: string;
  description: string;
  iconUrl: string;
}

async function fetchGameAchievementSchema(
  fetchImpl: typeof fetch,
  apiKey: string,
  appId: number,
): Promise<Map<string, AchievementSchemaEntry>> {
  const map = new Map<string, AchievementSchemaEntry>();
  const url = new URL(
    "https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/",
  );
  url.searchParams.set("key", apiKey);
  url.searchParams.set("appid", String(appId));
  url.searchParams.set("l", "schinese");

  try {
    const res = await fetchImpl(url.toString(), {
      headers: {
        Accept: "application/json",
        "User-Agent": "Folio-Steam-Showcase/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(ENRICH_TIMEOUT_MS),
    });
    if (!res.ok) return map;

    const payload = asRecord(await res.json().catch(() => null));
    const game = asRecord(payload?.game);
    const stats = asRecord(game?.availableGameStats);
    const achievements = Array.isArray(stats?.achievements)
      ? stats.achievements
      : [];

    for (const raw of achievements) {
      const a = asRecord(raw);
      if (!a) continue;
      const apiName = asString(a.name, 120);
      if (!apiName) continue;
      map.set(apiName, {
        displayName: asString(a.displayName, 160) || apiName,
        description: asString(a.description, 260),
        iconUrl: safeHttpsUrl(a.icon),
      });
    }
  } catch {
    // Best-effort schema lookup
  }

  return map;
}

async function fetchGameAchievements(
  fetchImpl: typeof fetch,
  apiKey: string,
  steamId64: string,
  appId: number,
): Promise<SteamAchievementSummaryDto | null> {
  const url = new URL(
    "https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v0001/",
  );
  url.searchParams.set("key", apiKey);
  url.searchParams.set("steamid", steamId64);
  url.searchParams.set("appid", String(appId));
  url.searchParams.set("l", "schinese");

  try {
    const [playerRes, schemaMap] = await Promise.all([
      fetchImpl(url.toString(), {
        headers: {
          Accept: "application/json",
          "User-Agent": "Folio-Steam-Showcase/1.0",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(ENRICH_TIMEOUT_MS),
      }),
      fetchGameAchievementSchema(fetchImpl, apiKey, appId),
    ]);

    if (!playerRes.ok) return null;

    const payload = asRecord(await playerRes.json().catch(() => null));
    const playerstats = asRecord(payload?.playerstats);
    if (!playerstats || playerstats.success !== true) return null;
    if (!Array.isArray(playerstats.achievements)) return null;

    const list = playerstats.achievements
      .map((entry) => asRecord(entry))
      .filter((entry): entry is Record<string, unknown> => entry !== null);

    const total = list.length;
    if (total === 0) return null;

    const unlockedItems = list.filter(
      (item) => asNonNegInt(item.achieved) === 1,
    );
    const unlocked = unlockedItems.length;
    const percent = Math.round((unlocked / total) * 100);

    const recentUnlocked = unlockedItems
      .slice()
      .sort((a, b) => asNonNegInt(b.unlocktime) - asNonNegInt(a.unlocktime))
      .slice(0, 6)
      .map((item) => {
        const apiName = asString(item.apiname, 120);
        const schema = schemaMap.get(apiName);
        return {
          apiName,
          name:
            asString(item.name, 160) || schema?.displayName || apiName,
          description:
            asString(item.description, 260) || schema?.description || "",
          iconUrl: schema?.iconUrl ?? "",
          unlockedAt: epochSecondsToIso(item.unlocktime),
        };
      })
      .filter((item) => Boolean(item.name));

    return {
      unlocked,
      total,
      percent,
      isPerfect: unlocked === total && total > 0,
      recentUnlocked,
    };
  } catch {
    return null;
  }
}

export async function fetchSteamSnapshotViaWebApi(params: {
  fetchImpl: typeof fetch;
  apiKey: string;
  identifier: NormalizedSteamIdentifier;
  includeAchievements: boolean;
  includeBadges: boolean;
  recentGamesLimit: number;
}): Promise<SteamSnapshotDto> {
  const {
    fetchImpl,
    apiKey,
    identifier,
    includeAchievements,
    includeBadges,
    recentGamesLimit,
  } = params;

  const steamId64 =
    identifier.kind === "steamid64"
      ? identifier.value
      : await resolveVanityUrl(fetchImpl, apiKey, identifier.value);

  const summaryUrl = new URL(
    "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/",
  );
  summaryUrl.searchParams.set("key", apiKey);
  summaryUrl.searchParams.set("steamids", steamId64);

  const badgesUrl = new URL(
    "https://api.steampowered.com/IPlayerService/GetBadges/v1/",
  );
  badgesUrl.searchParams.set("key", apiKey);
  badgesUrl.searchParams.set("steamid", steamId64);

  const recentUrl = new URL(
    "https://api.steampowered.com/IPlayerService/GetRecentlyPlayedGames/v0001/",
  );
  recentUrl.searchParams.set("key", apiKey);
  recentUrl.searchParams.set("steamid", steamId64);
  recentUrl.searchParams.set("count", String(Math.max(6, recentGamesLimit)));

  const ownedUrl = new URL(
    "https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/",
  );
  ownedUrl.searchParams.set("key", apiKey);
  ownedUrl.searchParams.set("steamid", steamId64);
  ownedUrl.searchParams.set("include_appinfo", "1");
  ownedUrl.searchParams.set("include_played_free_games", "1");

  const [summaryRes, badgesRes, recentRes, ownedRes] = await Promise.allSettled([
    fetchJson(fetchImpl, summaryUrl.toString()),
    fetchJson(fetchImpl, badgesUrl.toString()),
    fetchJson(fetchImpl, recentUrl.toString()),
    fetchJson(fetchImpl, ownedUrl.toString()),
  ]);

  if (summaryRes.status === "rejected") {
    throw summaryRes.reason;
  }

  const summaryResponse = asRecord(summaryRes.value.response);
  const players = Array.isArray(summaryResponse?.players)
    ? summaryResponse.players
    : [];
  const player = asRecord(players[0]);
  if (!player) {
    throw errors.notFound("未找到对应的 Steam 玩家档案，请检查 Steam ID");
  }

  const profileUrl =
    safeHttpsUrl(player.profileurl) ||
    `https://steamcommunity.com/profiles/${steamId64}`;
  const vanityMatch = profileUrl.match(
    /^https?:\/\/steamcommunity\.com\/id\/([^/?#]+)/i,
  );
  let vanityId = identifier.kind === "vanity" ? identifier.value : "";
  if (vanityMatch?.[1]) {
    try {
      vanityId = decodeURIComponent(vanityMatch[1]);
    } catch {
      vanityId = vanityMatch[1];
    }
  }

  const currentGameName = asString(player.gameextrainfo, 160);
  const currentGameIdRaw = asNonNegInt(player.gameid);
  const currentGameId = currentGameIdRaw > 0 ? currentGameIdRaw : null;
  const personaState = Math.min(6, asNonNegInt(player.personastate));
  const { onlineState, statusLabel } = mapPersonaState(
    personaState,
    currentGameName,
  );

  // Parse Steam Level, XP, and Game Badges from GetBadges/v1
  let steamLevel: number | null = null;
  let playerXp: number | null = null;
  let totalBadgesCount = 0;
  const badgesByAppId = new Map<number, SteamGameBadgeDto[]>();

  if (badgesRes.status === "fulfilled") {
    const badgesObj = asRecord(badgesRes.value.response);
    if (badgesObj) {
      if (typeof badgesObj.player_level === "number") {
        steamLevel = Math.max(0, Math.floor(badgesObj.player_level));
      }
      if (typeof badgesObj.player_xp === "number") {
        playerXp = Math.max(0, Math.floor(badgesObj.player_xp));
      }
      const rawBadges = Array.isArray(badgesObj.badges) ? badgesObj.badges : [];
      totalBadgesCount = rawBadges.length;

      for (const raw of rawBadges) {
        const b = asRecord(raw);
        if (!b) continue;
        const appId = asNonNegInt(b.appid);
        if (appId <= 0) continue;
        const isFoil = asNonNegInt(b.border_color) === 1;
        const dto: SteamGameBadgeDto = {
          badgeId: asNonNegInt(b.badgeid),
          appId,
          name: "",
          iconUrl: "",
          level: asNonNegInt(b.level),
          xp: asNonNegInt(b.xp),
          isFoil,
          completionTime: epochSecondsToIso(b.completion_time),
          unlockedText: "",
          scarcity: asNonNegInt(b.scarcity),
          badgeUrl: buildSteamBadgeUrl(steamId64, appId, isFoil),
        };
        const existing = badgesByAppId.get(appId);
        if (existing) {
          existing.push(dto);
        } else {
          badgesByAppId.set(appId, [dto]);
        }
      }

      // Foil badges first, then highest level
      for (const list of badgesByAppId.values()) {
        list.sort((a, b) => {
          if (a.isFoil !== b.isFoil) return a.isFoil ? -1 : 1;
          return b.level - a.level;
        });
      }
    }
  }

  const profile: SteamProfileDto = {
    steamId64,
    vanityId,
    personaName: asString(player.personaname, 120) || vanityId || steamId64,
    avatar:
      safeHttpsUrl(player.avatarfull) ||
      safeHttpsUrl(player.avatarmedium) ||
      safeHttpsUrl(player.avatar),
    profileUrl,
    personaState,
    onlineState,
    statusLabel,
    currentGameName,
    currentGameId,
    steamLevel,
    playerXp,
    badgesCount: totalBadgesCount,
    countryCode: asString(player.loccountrycode, 8),
    memberSince: epochSecondsToIso(player.timecreated),
    lastLogoffAt: epochSecondsToIso(player.lastlogoff),
  };

  // Parse owned games only to compute aggregate profile stats + lastPlayedAt metadata
  const ownedMap = new Map<number, SteamGameItemDto>();
  let totalGamesCount = 0;

  if (ownedRes.status === "fulfilled") {
    const ownedResp = asRecord(ownedRes.value.response);
    const rawGames = Array.isArray(ownedResp?.games) ? ownedResp.games : [];
    totalGamesCount = Math.max(
      asNonNegInt(ownedResp?.game_count),
      rawGames.length,
    );

    for (const raw of rawGames) {
      const g = asRecord(raw);
      if (!g) continue;
      const appId = asNonNegInt(g.appid);
      if (appId <= 0) continue;
      ownedMap.set(
        appId,
        buildGameItem({
          appId,
          name: asString(g.name, 160),
          playtimeForeverMinutes: asNonNegInt(g.playtime_forever),
          playtime2WeeksMinutes: asNonNegInt(g.playtime_2weeks),
          lastPlayedAt: epochSecondsToIso(g.rtime_last_played),
          iconHash: asString(g.img_icon_url, 120),
        }),
      );
    }
  }

  // Parse recent 2-week activity and enrich with owned metadata
  const recentGames: SteamGameItemDto[] = [];
  if (recentRes.status === "fulfilled") {
    const recentResp = asRecord(recentRes.value.response);
    const rawRecent = Array.isArray(recentResp?.games) ? recentResp.games : [];
    for (const raw of rawRecent) {
      const g = asRecord(raw);
      if (!g) continue;
      const appId = asNonNegInt(g.appid);
      if (appId <= 0) continue;
      const owned = ownedMap.get(appId);
      const item = buildGameItem({
        appId,
        name: asString(g.name, 160) || owned?.name || "",
        playtimeForeverMinutes: Math.max(
          asNonNegInt(g.playtime_forever),
          owned?.playtimeForeverMinutes ?? 0,
        ),
        playtime2WeeksMinutes: Math.max(
          asNonNegInt(g.playtime_2weeks),
          owned?.playtime2WeeksMinutes ?? 0,
        ),
        lastPlayedAt: owned?.lastPlayedAt ?? null,
        iconHash: asString(g.img_icon_url, 120),
      });
      if (!item.iconUrl && owned?.iconUrl) {
        item.iconUrl = owned.iconUrl;
      }
      recentGames.push(item);
      if (!ownedMap.has(appId)) {
        ownedMap.set(appId, item);
      }
    }
  }

  const allOwned = Array.from(ownedMap.values());
  const limit = Math.max(1, Math.min(12, recentGamesLimit));

  // If 2-week activity is empty, fall back to most recently played games by rtime_last_played
  const displayRecent = (
    recentGames.length > 0
      ? recentGames.sort(
          (a, b) => b.playtime2WeeksMinutes - a.playtime2WeeksMinutes,
        )
      : allOwned
          .filter((g) => g.lastPlayedAt !== null || g.playtimeForeverMinutes > 0)
          .sort((a, b) => {
            const ta = a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0;
            const tb = b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0;
            if (tb !== ta) return tb - ta;
            return b.playtimeForeverMinutes - a.playtimeForeverMinutes;
          })
  ).slice(0, limit);

  // Attach game badges matched by appId
  if (includeBadges) {
    for (const game of displayRecent) {
      game.badges = badgesByAppId.get(game.appId) ?? [];
    }
  }

  // Enrich latest Store header artwork (fixes stale unhashed headers like Warframe),
  // game badge artwork/names from gamecards, AND achievements with bounded concurrency
  // to avoid hammering Steam with 40+ simultaneous requests.
  const recentAppIds = displayRecent.map((g) => g.appId);

  const runBounded = async <T, R>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<R>,
  ): Promise<PromiseSettledResult<R>[]> => {
    const results: PromiseSettledResult<R>[] = new Array(items.length);
    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(concurrency, items.length) },
      async () => {
        while (cursor < items.length) {
          const idx = cursor++;
          try {
            const value = await worker(items[idx]!);
            results[idx] = { status: "fulfilled", value };
          } catch (reason) {
            results[idx] = { status: "rejected", reason };
          }
        }
      },
    );
    await Promise.all(workers);
    return results;
  };

  const [headerAssetMap, achResults, badgeCardResults] = await Promise.all([
    fetchLatestStoreHeaderImages(fetchImpl, recentAppIds),
    includeAchievements
      ? runBounded(recentAppIds, 5, async (appId) => ({
          appId,
          summary: await fetchGameAchievements(
            fetchImpl,
            apiKey,
            steamId64,
            appId,
          ),
        }))
      : Promise.resolve([]),
    includeBadges
      ? runBounded(recentAppIds, 4, async (appId) => ({
          appId,
          badges: await fetchSteamGamecardsBadges(fetchImpl, steamId64, appId),
        }))
      : Promise.resolve([]),
  ]);

  const achMap = new Map<number, SteamAchievementSummaryDto>();
  for (const r of achResults) {
    if (r.status === "fulfilled" && r.value.summary) {
      achMap.set(r.value.appId, r.value.summary);
    }
  }

  const cardBadgeMap = new Map<number, SteamGameBadgeDto[]>();
  for (const r of badgeCardResults) {
    if (r.status === "fulfilled" && r.value.badges.length > 0) {
      cardBadgeMap.set(r.value.appId, r.value.badges);
    }
  }

  for (const game of displayRecent) {
    const freshAsset = headerAssetMap.get(game.appId);
    if (freshAsset?.headerUrl) {
      game.fallbackHeaderUrl = game.headerUrl;
      game.headerUrl = freshAsset.headerUrl;
    }
    const ach = achMap.get(game.appId);
    if (ach) {
      game.achievements = ach;
    }
    if (includeBadges) {
      const htmlBadges = cardBadgeMap.get(game.appId) ?? [];
      if (htmlBadges.length > 0) {
        game.badges = mergeSteamGameBadges(game.badges, htmlBadges);
      }
    }
  }

  const totalPlaytimeMinutes = allOwned.reduce(
    (sum, g) => sum + g.playtimeForeverMinutes,
    0,
  );
  const recent2WeeksMinutes = recentGames.reduce(
    (sum, g) => sum + g.playtime2WeeksMinutes,
    0,
  );
  const playedGames = allOwned.filter(
    (g) => g.playtimeForeverMinutes > 0,
  ).length;
  const perfectRecentCount = displayRecent.filter(
    (g) => g.achievements?.isPerfect,
  ).length;

  return {
    dataSource: "web_api",
    profile,
    stats: {
      totalGames: Math.max(totalGamesCount, allOwned.length),
      playedGames,
      totalPlaytimeMinutes,
      recent2WeeksMinutes,
      badgesCount: totalBadgesCount,
      perfectRecentCount,
    },
    recentGames: displayRecent,
    syncedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Public Steam Community XML Fallback (no API key required)
// ---------------------------------------------------------------------------

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)]]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function extractXmlTag(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = xml.match(re);
  return m?.[1] ? decodeXmlEntities(m[1]) : "";
}

function extractXmlBlocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "gi");
  const blocks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    if (match[1]) blocks.push(match[1]);
  }
  return blocks;
}

function parseHoursToMinutes(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 60);
}

function extractAppIdFromUrl(url: string): number {
  const m = url.match(/\/app\/(\d+)/i);
  return m?.[1] ? Number.parseInt(m[1], 10) : 0;
}

export async function fetchSteamSnapshotViaPublicXml(params: {
  fetchImpl: typeof fetch;
  identifier: NormalizedSteamIdentifier;
  recentGamesLimit: number;
  includeBadges?: boolean;
  includeAchievements?: boolean;
}): Promise<SteamSnapshotDto> {
  const {
    fetchImpl,
    identifier,
    recentGamesLimit,
    includeBadges = true,
    includeAchievements = true,
  } = params;
  const baseProfileUrl =
    identifier.kind === "steamid64"
      ? `https://steamcommunity.com/profiles/${identifier.value}`
      : `https://steamcommunity.com/id/${encodeURIComponent(identifier.value)}`;

  let profileRes: Response;
  try {
    profileRes = await fetchImpl(`${baseProfileUrl}?xml=1`, {
      headers: {
        Accept: "application/xml, text/xml;q=0.9",
        "User-Agent": "Folio-Steam-Showcase/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(STEAM_API_TIMEOUT_MS),
    });
  } catch {
    throw errors.upstream("无法连接 Steam 社区页面，请稍后再试");
  }

  if (!profileRes.ok) {
    throw errors.upstream(
      `Steam 社区档案请求失败（HTTP ${profileRes.status}）`,
    );
  }

  const profileXml = await profileRes.text();
  const xmlError = extractXmlTag(profileXml, "error");
  if (xmlError) {
    throw errors.notFound(`Steam 档案拉取失败：${xmlError}`);
  }

  const steamId64 = extractXmlTag(profileXml, "steamID64");
  if (!/^\d{17}$/.test(steamId64)) {
    throw errors.upstream("未能从 Steam 公开档案解析到有效的 SteamID64");
  }

  const personaName =
    extractXmlTag(profileXml, "steamID") || identifier.value;
  const avatar =
    safeHttpsUrl(extractXmlTag(profileXml, "avatarFull")) ||
    safeHttpsUrl(extractXmlTag(profileXml, "avatarMedium"));
  const customUrl = extractXmlTag(profileXml, "customURL");
  const onlineStateRaw = extractXmlTag(profileXml, "onlineState").toLowerCase();
  const inGameBlock = extractXmlTag(profileXml, "inGameInfo");
  const currentGameName = inGameBlock
    ? extractXmlTag(inGameBlock, "gameName")
    : "";
  const currentGameLink = inGameBlock
    ? extractXmlTag(inGameBlock, "gameLink")
    : "";
  const currentGameIdRaw = currentGameLink
    ? extractAppIdFromUrl(currentGameLink)
    : 0;

  let onlineState: SteamOnlineState = "offline";
  let statusLabel = "离线";
  if (onlineStateRaw === "in-game" || currentGameName) {
    onlineState = "in-game";
    statusLabel = currentGameName ? `正在游玩 ${currentGameName}` : "游戏中";
  } else if (onlineStateRaw === "online") {
    onlineState = "online";
    statusLabel = "在线";
  }

  const recent2WeeksFromProfile = parseHoursToMinutes(
    extractXmlTag(profileXml, "hoursPlayed2Wk"),
  );

  // Parse recent games from profile XML <mostPlayedGame>
  const recentMap = new Map<number, SteamGameItemDto>();
  for (const block of extractXmlBlocks(profileXml, "mostPlayedGame")) {
    const name = extractXmlTag(block, "gameName");
    const link = extractXmlTag(block, "gameLink");
    const appId = extractAppIdFromUrl(link);
    if (appId <= 0) continue;
    const hours2Wk = parseHoursToMinutes(extractXmlTag(block, "hoursPlayed"));
    const hoursTotal = parseHoursToMinutes(
      extractXmlTag(block, "hoursOnRecord"),
    );
    recentMap.set(
      appId,
      buildGameItem({
        appId,
        name,
        playtimeForeverMinutes: Math.max(hoursTotal, hours2Wk),
        playtime2WeeksMinutes: hours2Wk,
      }),
    );
  }

  // Best-effort fetch full public games XML for accurate totals
  const ownedMap = new Map<number, SteamGameItemDto>(recentMap);
  try {
    const gamesRes = await fetchImpl(
      `https://steamcommunity.com/profiles/${steamId64}/games?tab=all&xml=1`,
      {
        headers: {
          Accept: "application/xml, text/xml;q=0.9",
          "User-Agent": "Folio-Steam-Showcase/1.0",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (gamesRes.ok) {
      const gamesXml = await gamesRes.text();
      for (const block of extractXmlBlocks(gamesXml, "game")) {
        const appId = asNonNegInt(extractXmlTag(block, "appID"));
        if (appId <= 0) continue;
        const name = extractXmlTag(block, "name");
        const forever = parseHoursToMinutes(
          extractXmlTag(block, "hoursOnRecord"),
        );
        const recent = parseHoursToMinutes(
          extractXmlTag(block, "hoursLast2Weeks"),
        );
        const existing = ownedMap.get(appId);
        const item = buildGameItem({
          appId,
          name: name || existing?.name || "",
          playtimeForeverMinutes: Math.max(
            forever,
            existing?.playtimeForeverMinutes ?? 0,
          ),
          playtime2WeeksMinutes: Math.max(
            recent,
            existing?.playtime2WeeksMinutes ?? 0,
          ),
        });
        ownedMap.set(appId, item);
        if (recent > 0) {
          recentMap.set(appId, item);
        }
      }
    }
  } catch {
    // Public games list may be private or rate-limited; keep profile XML games
  }

  const allOwned = Array.from(ownedMap.values()).sort(
    (a, b) => b.playtimeForeverMinutes - a.playtimeForeverMinutes,
  );
  const limit = Math.max(1, Math.min(12, recentGamesLimit));
  const recentGames = Array.from(recentMap.values())
    .sort((a, b) => b.playtime2WeeksMinutes - a.playtime2WeeksMinutes)
    .slice(0, limit);

  // Resolve latest Store header art, public profile HTML (Steam level, badges count,
  // achievements & icons), and per-game gamecards badges (exact level, XP, official badge PNG)
  const recentAppIds = recentGames.map((g) => g.appId);
  const [headerAssetMap, profileHtmlData, badgeCardResults] = await Promise.all([
    fetchLatestStoreHeaderImages(fetchImpl, recentAppIds),
    fetchSteamProfileHtmlEnrichment(fetchImpl, steamId64),
    includeBadges
      ? Promise.allSettled(
          recentAppIds.map(async (appId) => ({
            appId,
            badges: await fetchSteamGamecardsBadges(
              fetchImpl,
              steamId64,
              appId,
            ),
          })),
        )
      : Promise.resolve([]),
  ]);

  const cardBadgeMap = new Map<number, SteamGameBadgeDto[]>();
  for (const r of badgeCardResults) {
    if (r.status === "fulfilled" && r.value.badges.length > 0) {
      cardBadgeMap.set(r.value.appId, r.value.badges);
    }
  }

  for (const game of recentGames) {
    const freshAsset = headerAssetMap.get(game.appId);
    if (freshAsset?.headerUrl) {
      game.fallbackHeaderUrl = game.headerUrl;
      game.headerUrl = freshAsset.headerUrl;
    }

    const htmlGame = profileHtmlData?.recentByAppId.get(game.appId);
    if (includeBadges) {
      const fromCards = cardBadgeMap.get(game.appId) ?? [];
      const fromProfile = htmlGame?.badge ? [htmlGame.badge] : [];
      game.badges = mergeSteamGameBadges(fromCards, fromProfile);
    }
    if (includeAchievements && htmlGame?.achievements) {
      game.achievements = htmlGame.achievements;
    }
  }

  const resolvedCurrentGameName =
    currentGameName || profileHtmlData?.currentGameName || "";
  if (onlineState === "in-game" && resolvedCurrentGameName) {
    statusLabel = `正在游玩 ${resolvedCurrentGameName}`;
  }

  const totalPlaytimeMinutes = allOwned.reduce(
    (sum, g) => sum + g.playtimeForeverMinutes,
    0,
  );
  const recent2WeeksMinutes = Math.max(
    recent2WeeksFromProfile,
    recentGames.reduce((sum, g) => sum + g.playtime2WeeksMinutes, 0),
  );
  const totalBadgesCount = Math.max(
    profileHtmlData?.badgesCount ?? 0,
    recentGames.reduce((sum, g) => sum + g.badges.length, 0),
  );
  const totalGamesCount = Math.max(
    allOwned.length,
    profileHtmlData?.totalGamesCount ?? 0,
  );
  const perfectRecentCount = recentGames.filter(
    (g) => g.achievements?.isPerfect,
  ).length;

  const profile: SteamProfileDto = {
    steamId64,
    vanityId:
      customUrl || (identifier.kind === "vanity" ? identifier.value : ""),
    personaName,
    avatar,
    profileUrl: customUrl
      ? `https://steamcommunity.com/id/${encodeURIComponent(customUrl)}`
      : `https://steamcommunity.com/profiles/${steamId64}`,
    personaState: onlineState === "offline" ? 0 : 1,
    onlineState,
    statusLabel,
    currentGameName: resolvedCurrentGameName,
    currentGameId: currentGameIdRaw > 0 ? currentGameIdRaw : null,
    steamLevel: profileHtmlData?.steamLevel ?? null,
    playerXp: null,
    badgesCount: totalBadgesCount,
    countryCode: "",
    memberSince: null,
    lastLogoffAt: null,
  };

  return {
    dataSource: "public_xml",
    profile,
    stats: {
      totalGames: totalGamesCount,
      playedGames: allOwned.filter((g) => g.playtimeForeverMinutes > 0).length,
      totalPlaytimeMinutes,
      recent2WeeksMinutes,
      badgesCount: totalBadgesCount,
      perfectRecentCount,
    },
    recentGames,
    syncedAt: new Date().toISOString(),
  };
}
