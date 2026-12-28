import "server-only";
import { eq } from "drizzle-orm";
import {
  getDbCache,
  getGlobalSingleton,
  invalidateDbCache,
} from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { env } from "@/server/env";
import { siteSetting } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import { createOAuthService } from "@/server/modules/oauth/service";
import {
  DEFAULT_GAMES_PAGE_CONFIG,
  PLATFORM_GAME_STATUS_LABELS,
  gamesPageConfigSchema,
  normalizeSteamIdentifier,
  steamSnapshotSchema,
  type GamesAdminOverview,
  type GamesPageConfig,
  type GamesPageConfigInput,
  type GamesPublicView,
  type NormalizedSteamIdentifier,
  type SteamSnapshotDto,
} from "./contracts";
import {
  fetchSteamSnapshotViaPublicXml,
  fetchSteamSnapshotViaWebApi,
} from "./steam-client";

const GAMES_CONFIG_KEY = "site.games";
const GAMES_STEAM_CACHE_KEY = "private.gamesSteamCache";

interface StoredSteamCache {
  status: "ok" | "error";
  targetKey: string;
  snapshot: SteamSnapshotDto | null;
  lastError: string | null;
  attemptedAt: string;
}

export interface GamesServiceOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function getInFlightSyncs(): Map<string, Promise<SteamSnapshotDto>> {
  return getGlobalSingleton(
    "games.inFlightSyncs",
    () => new Map<string, Promise<SteamSnapshotDto>>(),
  );
}

function parseStoredCache(raw: unknown): StoredSteamCache | null {
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const status =
    obj.status === "ok" ? "ok" : obj.status === "error" ? "error" : null;
  if (!status) return null;
  const snapshotParsed =
    obj.snapshot !== null && obj.snapshot !== undefined
      ? steamSnapshotSchema.safeParse(obj.snapshot)
      : null;
  return {
    status,
    targetKey: typeof obj.targetKey === "string" ? obj.targetKey : "",
    snapshot: snapshotParsed?.success ? snapshotParsed.data : null,
    lastError: typeof obj.lastError === "string" ? obj.lastError : null,
    attemptedAt:
      typeof obj.attemptedAt === "string"
        ? obj.attemptedAt
        : new Date(0).toISOString(),
  };
}

export function createGamesService(
  db: AppDatabase,
  options: GamesServiceOptions = {},
) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowFn = options.now ?? (() => Date.now());
  const oauth = createOAuthService(db, { fetchImpl });

  function getConfig(): GamesPageConfig {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, GAMES_CONFIG_KEY))
      .get();
    if (!row) return DEFAULT_GAMES_PAGE_CONFIG;
    const parsed = gamesPageConfigSchema.safeParse(row.valueJson);
    if (!parsed.success) return DEFAULT_GAMES_PAGE_CONFIG;
    return {
      ...parsed.data,
      updatedAt: parsed.data.updatedAt || row.updatedAt.toISOString(),
    };
  }

  function readCache(): StoredSteamCache | null {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, GAMES_STEAM_CACHE_KEY))
      .get();
    if (!row) return null;
    return parseStoredCache(row.valueJson);
  }

  function writeCache(next: StoredSteamCache): void {
    const now = new Date(nowFn());
    db.insert(siteSetting)
      .values({
        key: GAMES_STEAM_CACHE_KEY,
        valueJson: next,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteSetting.key,
        set: { valueJson: next, updatedAt: now },
      })
      .run();
    invalidateDbCache(db, ["games"]);
  }

  function resolveTarget(config: GamesPageConfig): {
    identifier: NormalizedSteamIdentifier | null;
    targetKey: string;
    displayHandle: string;
    apiKey: string | null;
    steamLoginEnabled: boolean;
    boundAccount: ReturnType<
      typeof oauth.getSteamRuntimeCredential
    >["boundAccount"];
  } {
    const cred = oauth.getSteamRuntimeCredential();

    let identifier: NormalizedSteamIdentifier | null = null;
    let displayHandle = "";

    if (config.steamSource === "bound" && cred.boundAccount) {
      identifier = normalizeSteamIdentifier(cred.boundAccount.providerUserId);
      displayHandle =
        cred.boundAccount.username || cred.boundAccount.providerUserId;
    }

    if (!identifier) {
      identifier = normalizeSteamIdentifier(config.customSteamId);
      displayHandle = identifier?.value ?? config.customSteamId.trim();
    }

    const targetKey = identifier ? `${identifier.kind}:${identifier.value}` : "";
    return {
      identifier,
      targetKey,
      displayHandle,
      apiKey: cred.apiKey,
      steamLoginEnabled: cred.steamLoginEnabled,
      boundAccount: cred.boundAccount,
    };
  }

  async function executeSync(params: {
    config: GamesPageConfig;
    throwOnError: boolean;
  }): Promise<SteamSnapshotDto | null> {
    const { config, throwOnError } = params;
    const target = resolveTarget(config);

    if (!target.identifier) {
      if (throwOnError) {
        throw errors.validation(
          "请先绑定 Steam 账号或在下方填写有效的 Steam ID / 自定义 URL",
        );
      }
      return null;
    }

    const inFlightSyncs = getInFlightSyncs();
    const lockKey = `${target.targetKey}:${target.apiKey ? "api" : "xml"}`;
    const prevCache = readCache();
    let runPromise = inFlightSyncs.get(lockKey);

    if (!runPromise) {
      runPromise = (async (): Promise<SteamSnapshotDto> => {
        try {
          const snapshot = target.apiKey
            ? await fetchSteamSnapshotViaWebApi({
                fetchImpl,
                apiKey: target.apiKey,
                identifier: target.identifier!,
                includeAchievements: config.showAchievements,
                includeBadges: config.showBadges,
                recentGamesLimit: config.recentGamesLimit,
              })
            : await fetchSteamSnapshotViaPublicXml({
                fetchImpl,
                identifier: target.identifier!,
                recentGamesLimit: config.recentGamesLimit,
                includeBadges: config.showBadges,
                includeAchievements: config.showAchievements,
              });

          writeCache({
            status: "ok",
            targetKey: target.targetKey,
            snapshot,
            lastError: null,
            attemptedAt: new Date(nowFn()).toISOString(),
          });
          return snapshot;
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "同步 Steam 游戏动态失败";
          writeCache({
            status: "error",
            targetKey: target.targetKey,
            snapshot:
              prevCache?.targetKey === target.targetKey
                ? prevCache.snapshot
                : null,
            lastError: message.slice(0, 500),
            attemptedAt: new Date(nowFn()).toISOString(),
          });
          throw err;
        } finally {
          inFlightSyncs.delete(lockKey);
        }
      })();

      inFlightSyncs.set(lockKey, runPromise);
    }

    try {
      return await runPromise;
    } catch (err) {
      if (throwOnError) {
        throw err;
      }
      return prevCache?.targetKey === target.targetKey
        ? prevCache.snapshot
        : null;
    }
  }

  function isCacheFresh(
    cache: StoredSteamCache | null,
    targetKey: string,
    ttlMinutes: number,
  ): boolean {
    if (!cache || cache.targetKey !== targetKey) return false;
    const refIso =
      cache.status === "ok"
        ? (cache.snapshot?.syncedAt ?? cache.attemptedAt)
        : cache.attemptedAt;
    const refMs = Date.parse(refIso);
    if (!Number.isFinite(refMs)) return false;
    const ttlMs =
      cache.status === "error"
        ? Math.min(ttlMinutes, 5) * 60_000
        : ttlMinutes * 60_000;
    return nowFn() - refMs < ttlMs;
  }

  return {
    getConfig,

    saveConfig(input: GamesPageConfigInput): GamesPageConfig {
      const now = new Date(nowFn());
      const parsed = gamesPageConfigSchema.parse(input);
      const cachedGames = readCache()?.snapshot?.recentGames ?? [];
      const nameByAppId = new Map<number, string>(
        cachedGames.map((g) => [g.appId, g.name]),
      );
      const next: GamesPageConfig = {
        ...parsed,
        gameNotes: parsed.gameNotes.map((entry) => ({
          ...entry,
          gameName:
            entry.gameName.trim() || nameByAppId.get(entry.appId) || "",
        })),
        updatedAt: now.toISOString(),
      };
      db.insert(siteSetting)
        .values({ key: GAMES_CONFIG_KEY, valueJson: next, updatedAt: now })
        .onConflictDoUpdate({
          target: siteSetting.key,
          set: { valueJson: next, updatedAt: now },
        })
        .run();
      invalidateDbCache(db, ["games"]);
      return next;
    },

    async syncNow(): Promise<{
      snapshot: SteamSnapshotDto;
      overview: GamesAdminOverview;
    }> {
      const config = getConfig();
      const snapshot = await executeSync({ config, throwOnError: true });
      if (!snapshot) {
        throw errors.upstream("未能获取到 Steam 游戏数据，请检查配置后重试");
      }
      return {
        snapshot,
        overview: this.getAdminOverview(),
      };
    },

    async getPublicView(opts?: {
      allowSync?: boolean;
      ssrTimeoutMs?: number;
    }): Promise<GamesPublicView> {
      const allowSync = (opts?.allowSync ?? true) && !env.SITE_READ_ONLY;
      if (!allowSync) {
        return getDbCache(db).getOrCompute(
          ["games", "media", "settings"],
          "games:publicView:noSync",
          () => {
            const rawConfig = getConfig();
            const rewriteMedia = createSiteMediaRewriter(db).rewrite;
            const config: GamesPageConfig = {
              ...rawConfig,
              gameNotes: rawConfig.gameNotes.map((n) => ({
                ...n,
                coverUrl: n.coverUrl ? rewriteMedia(n.coverUrl) : "",
              })),
              games: rawConfig.games
                .filter((g) => g.visible)
                .map((g) => ({
                  ...g,
                  coverUrl: g.coverUrl ? rewriteMedia(g.coverUrl) : "",
                })),
            };
            const target = resolveTarget(rawConfig);
            const cache = rawConfig.steamEnabled ? readCache() : null;
            const snapshot =
              cache?.targetKey === target.targetKey && cache.snapshot !== null
                ? cache.snapshot
                : null;
            return {
              config,
              steam: snapshot,
              steamConfigured:
                rawConfig.steamEnabled && Boolean(target.identifier),
              resolvedHandle: target.displayHandle,
            };
          },
        );
      }

      const rawConfig = getConfig();
      const rewriteMedia = createSiteMediaRewriter(db).rewrite;

      const config: GamesPageConfig = {
        ...rawConfig,
        gameNotes: rawConfig.gameNotes.map((n) => ({
          ...n,
          coverUrl: n.coverUrl ? rewriteMedia(n.coverUrl) : "",
        })),
        games: rawConfig.games
          .filter((g) => g.visible)
          .map((g) => ({
            ...g,
            coverUrl: g.coverUrl ? rewriteMedia(g.coverUrl) : "",
          })),
      };

      const target = resolveTarget(rawConfig);
      let snapshot: SteamSnapshotDto | null = null;

      if (rawConfig.steamEnabled) {
        const cache = readCache();
        const hasMatchingSnapshot =
          cache?.targetKey === target.targetKey && cache.snapshot !== null;

        snapshot = hasMatchingSnapshot ? cache.snapshot : null;

        if (rawConfig.autoSync && target.identifier) {
          const fresh = isCacheFresh(
            cache,
            target.targetKey,
            rawConfig.cacheTtlMinutes,
          );
          if (!fresh) {
            if (snapshot) {
              void executeSync({ config: rawConfig, throwOnError: false }).catch(
                () => {},
              );
            } else {
              const syncPromise = executeSync({
                config: rawConfig,
                throwOnError: false,
              }).catch(() => null);
              const budgetMs = opts?.ssrTimeoutMs;
              if (budgetMs && budgetMs > 0) {
                let timer: ReturnType<typeof setTimeout> | undefined;
                snapshot = await Promise.race([
                  syncPromise,
                  new Promise<null>((resolve) => {
                    timer = setTimeout(() => resolve(null), budgetMs);
                  }),
                ]);
                if (timer) clearTimeout(timer);
              } else {
                snapshot = await syncPromise;
              }
            }
          }
        }
      }

      return {
        config,
        steam: snapshot,
        steamConfigured: rawConfig.steamEnabled && Boolean(target.identifier),
        resolvedHandle: target.displayHandle,
      };
    },

    getNowPlayingSnippet(limit = 4): {
      items: Array<{
        id: string;
        title: string;
        platformLabel: string;
        statusLabel: string;
        hoursText: string;
        coverUrl: string;
        note: string;
        url: string;
      }>;
      syncedAt: string | null;
    } {
      const safeLimit = Math.min(12, Math.max(1, limit));
      return getDbCache(db).getOrCompute(
        ["games", "media", "settings"],
        `games:nowPlaying:${safeLimit}`,
        () => {
          const rawConfig = getConfig();
          const rewriteMedia = createSiteMediaRewriter(db).rewrite;
          const noteByAppId = new Map(
            rawConfig.gameNotes.map((n) => [n.appId, n]),
          );
          const out: Array<{
            id: string;
            title: string;
            platformLabel: string;
            statusLabel: string;
            hoursText: string;
            coverUrl: string;
            note: string;
            url: string;
          }> = [];
          const seenTitles = new Set<string>();

          const target = resolveTarget(rawConfig);
          const cache = rawConfig.steamEnabled ? readCache() : null;
          const snap =
            cache?.targetKey === target.targetKey && cache.snapshot !== null
              ? cache.snapshot
              : null;

          if (snap) {
            const steamRecent = [...snap.recentGames].sort(
              (a, b) =>
                b.playtime2WeeksMinutes - a.playtime2WeeksMinutes ||
                b.playtimeForeverMinutes - a.playtimeForeverMinutes,
            );
            for (const g of steamRecent) {
              if (out.length >= safeLimit) break;
              const customNote = noteByAppId.get(g.appId);
              const twoWeeksHrs = (g.playtime2WeeksMinutes / 60).toFixed(1);
              const foreverHrs = (g.playtimeForeverMinutes / 60).toFixed(1);
              out.push({
                id: `steam-${g.appId}`,
                title: g.name,
                platformLabel: "Steam",
                statusLabel:
                  customNote?.badge ||
                  (g.playtime2WeeksMinutes > 0
                    ? `近两周 ${twoWeeksHrs}h`
                    : "近期游玩"),
                hoursText: `累计 ${foreverHrs}h`,
                coverUrl: customNote?.coverUrl
                  ? rewriteMedia(customNote.coverUrl)
                  : g.headerUrl,
                note: customNote?.note || "",
                url: "/games",
              });
              seenTitles.add(g.name.trim().toLowerCase());
            }
          }

          const manualActive = rawConfig.games
            .filter(
              (g) =>
                g.visible &&
                (g.status === "playing" || g.status === "daily" || g.pinned),
            )
            .sort((a, b) => Number(b.pinned) - Number(a.pinned));

          for (const g of manualActive) {
            if (out.length >= safeLimit) break;
            if (seenTitles.has(g.title.trim().toLowerCase())) continue;
            out.push({
              id: `custom-${g.id}`,
              title: g.title,
              platformLabel: g.platformLabel || "多平台",
              statusLabel:
                g.badges[0] ||
                PLATFORM_GAME_STATUS_LABELS[g.status] ||
                "正在游玩",
              hoursText: g.progress || g.hoursPlayed || "",
              coverUrl: g.coverUrl ? rewriteMedia(g.coverUrl) : "",
              note: g.note,
              url: g.url || "/games",
            });
            seenTitles.add(g.title.trim().toLowerCase());
          }

          return {
            items: out,
            syncedAt: snap?.syncedAt ?? null,
          };
        },
      );
    },

    getAdminOverview(): GamesAdminOverview {
      const config = getConfig();
      const target = resolveTarget(config);
      const cache = readCache();
      const snap = cache?.snapshot ?? null;

      return {
        config,
        steamApiKeyConfigured: Boolean(target.apiKey),
        steamLoginEnabled: target.steamLoginEnabled,
        boundSteamAccount: target.boundAccount
          ? {
              providerUserId: target.boundAccount.providerUserId,
              username: target.boundAccount.username,
              displayName: target.boundAccount.displayName,
              avatar: target.boundAccount.avatar,
              profileUrl: target.boundAccount.profileUrl,
            }
          : null,
        effectiveTarget: target.displayHandle,
        snapshotMeta: {
          status: cache ? cache.status : "never",
          dataSource: snap?.dataSource ?? null,
          syncedAt: snap?.syncedAt ?? null,
          lastError: cache?.lastError ?? null,
          personaName: snap?.profile.personaName ?? null,
          steamId64: snap?.profile.steamId64 ?? null,
          steamLevel: snap?.profile.steamLevel ?? null,
          totalGames: snap?.stats.totalGames ?? 0,
          recentGamesCount: snap?.recentGames.length ?? 0,
          badgesCount: snap?.stats.badgesCount ?? 0,
          totalPlaytimeMinutes: snap?.stats.totalPlaytimeMinutes ?? 0,
        },
        recentGameChoices: (snap?.recentGames ?? []).map((g) => ({
          appId: g.appId,
          name: g.name,
          playtimeForeverMinutes: g.playtimeForeverMinutes,
          headerUrl: g.headerUrl,
        })),
      };
    },
  };
}
