import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  getDbCache,
  getGlobalSingleton,
  invalidateDbCache,
} from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { animeItem, animeSyncState, siteSetting } from "@/server/db/schema";
import { env, getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import {
  ANIME_MEDIA_TYPE_TO_BGM,
  ANIME_STATUSES,
  BGM_TO_ANIME_MEDIA_TYPE,
  DEFAULT_ANIME_PAGE_CONFIG,
  EMPTY_ANIME_STATS,
  animePageConfigSchema,
  animeStatsSchema,
  bangumiProfileSchema,
  buildBangumiSubjectUrl,
  buildBangumiUserUrl,
  normalizeBangumiUsername,
  updateAnimeAdminConfigSchema,
  updateAnimeItemAnnotationSchema,
  type AnimeAdminItemDto,
  type AnimeAdminOverview,
  type AnimeItemDto,
  type AnimeMediaType,
  type AnimeNowWatchingSnippet,
  type AnimePageConfig,
  type AnimePublicView,
  type AnimeStatsDto,
  type AnimeStatus,
  type AnimeSyncMetaDto,
  type UpdateAnimeAdminConfigInput,
  type UpdateAnimeItemAnnotationInput,
} from "./contracts";
import {
  fetchBangumiAnimeSnapshot,
  type BangumiSyncPayload,
} from "./bangumi-client";
import {
  buildBangumiTokenHint,
  decryptBangumiToken,
  encryptBangumiToken,
  normalizeBangumiTokenInput,
} from "./secrets";

const ANIME_CONFIG_KEY = "site.anime";
const ANIME_SECRET_KEY = "private.animeBangumiSecret";
const SYNC_STATE_ROW_ID = 1;

interface StoredBangumiSecret {
  tokenEnc: string;
  tokenHint: string;
  updatedAt: string;
}

export interface AnimeServiceOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function getInFlightSyncs(): Map<string, Promise<BangumiSyncPayload>> {
  return getGlobalSingleton(
    "anime.inFlightSyncs",
    () => new Map<string, Promise<BangumiSyncPayload>>(),
  );
}

function parseStoredSecret(raw: unknown): StoredBangumiSecret | null {
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.tokenEnc !== "string" || !obj.tokenEnc.trim()) return null;
  return {
    tokenEnc: obj.tokenEnc,
    tokenHint: typeof obj.tokenHint === "string" ? obj.tokenHint : "",
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : "",
  };
}

function isValidStatus(v: string): v is AnimeStatus {
  return (ANIME_STATUSES as readonly string[]).includes(v);
}

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function computeStats(
  items: ReadonlyArray<{
    subjectType: number;
    status: AnimeStatus;
    epStatus: number;
    volStatus?: number;
    userRate: number;
  }>,
): AnimeStatsDto {
  let watching = 0;
  let watched = 0;
  let wish = 0;
  let onHold = 0;
  let dropped = 0;
  let totalEpisodesWatched = 0;
  let totalVolumesRead = 0;
  let ratedCount = 0;
  let rateSum = 0;
  const mediaCounts = { anime: 0, book: 0, real: 0 };

  for (const item of items) {
    if (item.status === "watching") watching += 1;
    else if (item.status === "watched") watched += 1;
    else if (item.status === "wish") wish += 1;
    else if (item.status === "on_hold") onHold += 1;
    else if (item.status === "dropped") dropped += 1;

    const mediaType: AnimeMediaType =
      BGM_TO_ANIME_MEDIA_TYPE[item.subjectType] ?? "anime";
    mediaCounts[mediaType] += 1;

    totalEpisodesWatched += Math.max(0, item.epStatus);
    totalVolumesRead += Math.max(0, item.volStatus ?? 0);
    if (item.userRate > 0) {
      ratedCount += 1;
      rateSum += item.userRate;
    }
  }

  return {
    total: items.length,
    watching,
    watched,
    wish,
    onHold,
    dropped,
    totalEpisodesWatched,
    totalVolumesRead,
    ratedCount,
    averageUserRate:
      ratedCount > 0 ? Math.round((rateSum / ratedCount) * 10) / 10 : 0,
    mediaCounts,
  };
}

function buildEffectiveUserAgent(config: AnimePageConfig): string {
  const custom = config.userAgent.trim();
  if (custom) return custom;
  const siteUrl = getPublicSiteUrl();
  return `folio-blog/1.0 (${siteUrl})`;
}

type AnimeItemRow = typeof animeItem.$inferSelect;
type AnimeSyncStateRow = typeof animeSyncState.$inferSelect;

function mapRowToDto(
  row: AnimeItemRow,
  rewriteMedia: (url: string) => string,
): AnimeAdminItemDto {
  const status: AnimeStatus = isValidStatus(row.status) ? row.status : "watched";
  const customCoverUrl = row.customCoverUrl ? rewriteMedia(row.customCoverUrl) : "";
  const primaryBgmCover = row.coverCommon || row.coverLarge || row.coverMedium;
  const fallbackBgmCover =
    row.coverMedium && row.coverMedium !== primaryBgmCover
      ? row.coverMedium
      : row.coverLarge && row.coverLarge !== primaryBgmCover
        ? row.coverLarge
        : "";
  const coverUrl = customCoverUrl || primaryBgmCover;
  const coverFallbackUrl = customCoverUrl ? primaryBgmCover : fallbackBgmCover;
  const displayTitle = row.nameCn.trim() || row.name;
  const effectiveNote = row.customNote.trim() || row.userComment.trim();

  return {
    subjectId: row.subjectId,
    subjectType: row.subjectType,
    mediaType: BGM_TO_ANIME_MEDIA_TYPE[row.subjectType] ?? "anime",
    status,
    name: row.name,
    nameCn: row.nameCn,
    displayTitle,
    shortSummary: row.shortSummary,
    airDate: row.airDate,
    airYear: row.airYear ?? null,
    eps: row.eps,
    epStatus: row.epStatus,
    volumes: row.volumes,
    volStatus: row.volStatus,
    userRate: row.userRate,
    bgmScore: row.bgmScore,
    bgmRank: row.bgmRank,
    userComment: row.userComment,
    userTags: normalizeStringArray(row.userTagsJson),
    subjectTags: normalizeStringArray(row.subjectTagsJson),
    coverUrl,
    coverFallbackUrl,
    customCoverUrl,
    customNote: row.customNote,
    effectiveNote,
    badge: row.badge,
    pinned: Boolean(row.pinned),
    subjectUrl: buildBangumiSubjectUrl(row.subjectId),
    bgmUpdatedAt: row.bgmUpdatedAt.toISOString(),
    hidden: Boolean(row.hidden),
    isPrivate: Boolean(row.isPrivate),
    syncedAt: row.syncedAt.toISOString(),
  };
}

function stripAdminFields(item: AnimeAdminItemDto): AnimeItemDto {
  const { hidden: _hidden, isPrivate: _isPrivate, syncedAt: _syncedAt, ...pub } =
    item;
  return pub;
}

export function createAnimeService(
  db: AppDatabase,
  options: AnimeServiceOptions = {},
) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowFn = options.now ?? (() => Date.now());

  function getConfig(): AnimePageConfig {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, ANIME_CONFIG_KEY))
      .get();
    if (!row) return DEFAULT_ANIME_PAGE_CONFIG;
    const parsed = animePageConfigSchema.safeParse(row.valueJson);
    if (!parsed.success) return DEFAULT_ANIME_PAGE_CONFIG;
    return {
      ...parsed.data,
      updatedAt: parsed.data.updatedAt || row.updatedAt.toISOString(),
    };
  }

  function readStoredSecret(): StoredBangumiSecret | null {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, ANIME_SECRET_KEY))
      .get();
    if (!row) return null;
    return parseStoredSecret(row.valueJson);
  }

  function getRuntimeAccessToken(): string | null {
    const stored = readStoredSecret();
    if (!stored) return null;
    try {
      return decryptBangumiToken(stored.tokenEnc);
    } catch {
      return null;
    }
  }

  function readSyncState(): AnimeSyncStateRow | null {
    return (
      db
        .select()
        .from(animeSyncState)
        .where(eq(animeSyncState.id, SYNC_STATE_ROW_ID))
        .get() ?? null
    );
  }

  function parseSyncMeta(state: AnimeSyncStateRow | null): AnimeSyncMetaDto {
    if (!state) {
      return {
        status: "never",
        targetUsername: "",
        syncedAt: null,
        attemptedAt: null,
        lastError: null,
        profile: null,
        stats: EMPTY_ANIME_STATS,
      };
    }

    const profileParsed = state.profileJson
      ? bangumiProfileSchema.safeParse(state.profileJson)
      : null;
    const statsParsed = state.statsJson
      ? animeStatsSchema.safeParse(state.statsJson)
      : null;
    const status =
      state.status === "ok"
        ? "ok"
        : state.status === "error"
          ? "error"
          : "never";

    return {
      status,
      targetUsername: state.targetUsername,
      syncedAt: state.syncedAt ? state.syncedAt.toISOString() : null,
      attemptedAt: state.attemptedAt ? state.attemptedAt.toISOString() : null,
      lastError: state.lastError ?? null,
      profile: profileParsed?.success ? profileParsed.data : null,
      stats: statsParsed?.success ? statsParsed.data : EMPTY_ANIME_STATS,
    };
  }

  function isSyncFresh(
    state: AnimeSyncStateRow | null,
    targetUsername: string,
    ttlMinutes: number,
  ): boolean {
    if (!state || state.targetUsername !== targetUsername) return false;
    const refDate =
      state.status === "ok"
        ? (state.syncedAt ?? state.attemptedAt)
        : state.attemptedAt;
    if (!refDate) return false;
    const refMs = refDate.getTime();
    if (!Number.isFinite(refMs)) return false;
    const ttlMs =
      state.status === "error"
        ? Math.min(ttlMinutes, 5) * 60_000
        : ttlMinutes * 60_000;
    return nowFn() - refMs < ttlMs;
  }

  function persistSyncSuccess(
    targetUsername: string,
    payload: BangumiSyncPayload,
  ): void {
    const nowDate = new Date(nowFn());
    const stats = computeStats(payload.items);

    db.transaction(
      (tx) => {
        const prevState = tx
          .select()
          .from(animeSyncState)
          .where(eq(animeSyncState.id, SYNC_STATE_ROW_ID))
          .get();
        const accountSwitched =
          Boolean(prevState?.targetUsername) &&
          prevState?.targetUsername !== targetUsername;

        if (accountSwitched) {
          tx.delete(animeItem).run();
        }

      const syncedIds: number[] = [];
      for (const item of payload.items) {
        syncedIds.push(item.subjectId);
        const bgmUpdatedDate = new Date(item.bgmUpdatedAtMs);
        tx.insert(animeItem)
          .values({
            subjectId: item.subjectId,
            subjectType: item.subjectType,
            status: item.status,
            name: item.name,
            nameCn: item.nameCn,
            shortSummary: item.shortSummary,
            airDate: item.airDate,
            airYear: item.airYear,
            eps: item.eps,
            epStatus: item.epStatus,
            volumes: item.volumes,
            volStatus: item.volStatus,
            userRate: item.userRate,
            bgmScore: item.bgmScore,
            bgmRank: item.bgmRank,
            userComment: item.userComment,
            userTagsJson: item.userTags,
            subjectTagsJson: item.subjectTags,
            coverLarge: item.coverLarge,
            coverCommon: item.coverCommon,
            coverMedium: item.coverMedium,
            isPrivate: item.isPrivate,
            bgmUpdatedAt: bgmUpdatedDate,
            syncedAt: nowDate,
            createdAt: nowDate,
            updatedAt: nowDate,
          })
          .onConflictDoUpdate({
            target: animeItem.subjectId,
            set: {
              subjectType: item.subjectType,
              status: item.status,
              name: item.name,
              nameCn: item.nameCn,
              shortSummary: item.shortSummary,
              airDate: item.airDate,
              airYear: item.airYear,
              eps: item.eps,
              epStatus: item.epStatus,
              volumes: item.volumes,
              volStatus: item.volStatus,
              userRate: item.userRate,
              bgmScore: item.bgmScore,
              bgmRank: item.bgmRank,
              userComment: item.userComment,
              userTagsJson: item.userTags,
              subjectTagsJson: item.subjectTags,
              coverLarge: item.coverLarge,
              coverCommon: item.coverCommon,
              coverMedium: item.coverMedium,
              isPrivate: item.isPrivate,
              bgmUpdatedAt: bgmUpdatedDate,
              syncedAt: nowDate,
              updatedAt: nowDate,
            },
          })
          .run();
      }

      if (!accountSwitched) {
        if (syncedIds.length > 0) {
          // Prune stale rows via Set diff + chunked IN (...) so we never hit
          // SQLite's variable limit and work cleanly even under identical timestamps.
          const syncedSet = new Set(syncedIds);
          const staleIds = tx
            .select({ subjectId: animeItem.subjectId })
            .from(animeItem)
            .all()
            .map((r) => r.subjectId)
            .filter((id) => !syncedSet.has(id));
          for (let i = 0; i < staleIds.length; i += 500) {
            tx.delete(animeItem)
              .where(inArray(animeItem.subjectId, staleIds.slice(i, i + 500)))
              .run();
          }
        } else {
          tx.delete(animeItem).run();
        }
      }

      tx.insert(animeSyncState)
        .values({
          id: SYNC_STATE_ROW_ID,
          targetUsername,
          status: "ok",
          profileJson: payload.profile,
          statsJson: stats,
          lastError: null,
          syncedAt: nowDate,
          attemptedAt: nowDate,
          updatedAt: nowDate,
        })
        .onConflictDoUpdate({
          target: animeSyncState.id,
          set: {
            targetUsername,
            status: "ok",
            profileJson: payload.profile,
            statsJson: stats,
            lastError: null,
            syncedAt: nowDate,
            attemptedAt: nowDate,
          updatedAt: nowDate,
        },
      })
      .run();
    }, { behavior: "immediate" });
  }

  function persistSyncError(targetUsername: string, message: string): void {
    const nowDate = new Date(nowFn());
    const prev = readSyncState();
    const keepPreviousMeta = prev?.targetUsername === targetUsername;

    db.insert(animeSyncState)
      .values({
        id: SYNC_STATE_ROW_ID,
        targetUsername,
        status: "error",
        profileJson: keepPreviousMeta ? prev?.profileJson ?? null : null,
        statsJson: keepPreviousMeta ? prev?.statsJson ?? null : null,
        lastError: message.slice(0, 500),
        syncedAt: keepPreviousMeta ? prev?.syncedAt ?? null : null,
        attemptedAt: nowDate,
        updatedAt: nowDate,
      })
      .onConflictDoUpdate({
        target: animeSyncState.id,
        set: {
          targetUsername,
          status: "error",
          profileJson: keepPreviousMeta ? prev?.profileJson ?? null : null,
          statsJson: keepPreviousMeta ? prev?.statsJson ?? null : null,
          lastError: message.slice(0, 500),
          syncedAt: keepPreviousMeta ? prev?.syncedAt ?? null : null,
          attemptedAt: nowDate,
          updatedAt: nowDate,
        },
      })
      .run();
    invalidateDbCache(db, ["anime"]);
  }

  async function executeSync(params: {
    config: AnimePageConfig;
    throwOnError: boolean;
  }): Promise<BangumiSyncPayload | null> {
    const { config, throwOnError } = params;
    const targetUsername = normalizeBangumiUsername(config.username);

    if (!targetUsername) {
      if (throwOnError) {
        throw errors.validation(
          "请先填写有效的 Bangumi 用户名、UID 或主页链接（如 https://bgm.tv/user/xxx）",
        );
      }
      return null;
    }

    const inFlightSyncs = getInFlightSyncs();
    const accessToken = getRuntimeAccessToken();
    const lockKey = `${targetUsername}:${config.includePrivate ? "priv" : "pub"}:${accessToken ? "tok" : "anon"}:${config.syncMediaTypes.join(",")}:${config.syncStatuses.join(",")}:${config.maxPerStatus}`;
    let runPromise = inFlightSyncs.get(lockKey);

    if (!runPromise) {
      runPromise = (async (): Promise<BangumiSyncPayload> => {
        try {
          const payload = await fetchBangumiAnimeSnapshot({
            fetchImpl,
            username: targetUsername,
            accessToken,
            userAgent: buildEffectiveUserAgent(config),
            mediaTypes: config.syncMediaTypes,
            statuses: config.syncStatuses,
            includePrivate: config.includePrivate,
            maxPerStatus: config.maxPerStatus,
          });
          persistSyncSuccess(targetUsername, payload);
          invalidateDbCache(db, ["anime"]);
          return payload;
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "同步 Bangumi 动画数据失败";
          persistSyncError(targetUsername, message);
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
      return null;
    }
  }

  function listAdminItems(): AnimeAdminItemDto[] {
    const rewriteMedia = createPublicMediaRewriter(db);
    const rows = db
      .select()
      .from(animeItem)
      .orderBy(desc(animeItem.pinned), desc(animeItem.bgmUpdatedAt))
      .all();
    return rows.map((row) => mapRowToDto(row, rewriteMedia));
  }

  return {
    getConfig,

    saveConfig(input: UpdateAnimeAdminConfigInput): AnimePageConfig {
      const parsed = updateAnimeAdminConfigSchema.parse(input);
      const { accessToken, clearAccessToken, ...configFields } = parsed;
      const now = new Date(nowFn());

      if (configFields.username.trim() && !normalizeBangumiUsername(configFields.username)) {
        throw errors.validation(
          "Bangumi 用户名格式不正确，请填写用户名、数字 UID 或 bgm.tv/user/... 主页链接",
        );
      }

      const nextConfig: AnimePageConfig = {
        ...configFields,
        updatedAt: now.toISOString(),
      };

      db.transaction(
        (tx) => {
          tx.insert(siteSetting)
            .values({
              key: ANIME_CONFIG_KEY,
              valueJson: nextConfig,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: siteSetting.key,
              set: { valueJson: nextConfig, updatedAt: now },
            })
            .run();

          if (clearAccessToken) {
            tx.delete(siteSetting)
              .where(eq(siteSetting.key, ANIME_SECRET_KEY))
              .run();
          } else if (
            typeof accessToken === "string" &&
            accessToken.trim().length > 0
          ) {
            const normalizedToken = normalizeBangumiTokenInput(accessToken);
            if (normalizedToken) {
              const secretRecord: StoredBangumiSecret = {
                tokenEnc: encryptBangumiToken(normalizedToken),
                tokenHint: buildBangumiTokenHint(normalizedToken),
                updatedAt: now.toISOString(),
              };
              tx.insert(siteSetting)
                .values({
                  key: ANIME_SECRET_KEY,
                  valueJson: secretRecord,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: siteSetting.key,
                  set: { valueJson: secretRecord, updatedAt: now },
                })
                .run();
            }
          }
        },
        { behavior: "immediate" },
      );

      invalidateDbCache(db, ["anime"]);
      return nextConfig;
    },

    async syncNow(): Promise<AnimeAdminOverview> {
      const config = getConfig();
      await executeSync({ config, throwOnError: true });
      return this.getAdminOverview();
    },

    updateItemAnnotation(
      subjectId: number,
      input: UpdateAnimeItemAnnotationInput,
    ): AnimeAdminItemDto {
      const parsed = updateAnimeItemAnnotationSchema.parse(input);
      const existing = db
        .select()
        .from(animeItem)
        .where(eq(animeItem.subjectId, subjectId))
        .get();
      if (!existing) {
        throw errors.notFound("未找到对应的番剧条目，请先同步 Bangumi 数据");
      }

      const now = new Date(nowFn());
      db.update(animeItem)
        .set({
          pinned: parsed.pinned ?? existing.pinned,
          hidden: parsed.hidden ?? existing.hidden,
          badge: parsed.badge !== undefined ? parsed.badge.trim() : existing.badge,
          customNote:
            parsed.customNote !== undefined
              ? parsed.customNote.trim()
              : existing.customNote,
          customCoverUrl:
            parsed.customCoverUrl !== undefined
              ? parsed.customCoverUrl.trim()
              : existing.customCoverUrl,
          updatedAt: now,
        })
        .where(eq(animeItem.subjectId, subjectId))
        .run();
      invalidateDbCache(db, ["anime"]);

      const updated = db
        .select()
        .from(animeItem)
        .where(eq(animeItem.subjectId, subjectId))
        .get();
      if (!updated) {
        throw errors.notFound("番剧条目更新失败");
      }
      return mapRowToDto(updated, createPublicMediaRewriter(db));
    },

    async getPublicView(opts?: {
      allowSync?: boolean;
      ssrTimeoutMs?: number;
    }): Promise<AnimePublicView> {
      const config = getConfig();
      const resolvedUsername = normalizeBangumiUsername(config.username);
      const configured = config.enabled && Boolean(resolvedUsername);

      if (!configured) {
        return {
          config,
          profile: null,
          stats: EMPTY_ANIME_STATS,
          items: [],
          configured: false,
          resolvedUsername,
          syncedAt: null,
        };
      }

      let syncState = readSyncState();
      const hasMatchingSync =
        syncState?.targetUsername === resolvedUsername &&
        syncState.syncedAt !== null;

      const allowSync = (opts?.allowSync ?? true) && !env.SITE_READ_ONLY;
      if (allowSync && config.autoSync) {
        const fresh = isSyncFresh(
          syncState,
          resolvedUsername,
          config.cacheTtlMinutes,
        );
        if (!fresh) {
          if (hasMatchingSync) {
            void executeSync({ config, throwOnError: false }).catch(() => {});
          } else {
            const syncPromise = executeSync({
              config,
              throwOnError: false,
            }).catch(() => null);
            const budgetMs = opts?.ssrTimeoutMs;
            if (budgetMs && budgetMs > 0) {
              let timer: ReturnType<typeof setTimeout> | undefined;
              await Promise.race([
                syncPromise,
                new Promise<null>((resolve) => {
                  timer = setTimeout(() => resolve(null), budgetMs);
                }),
              ]);
              if (timer) clearTimeout(timer);
            } else {
              await syncPromise;
            }
            syncState = readSyncState();
          }
        }
      }

      return getDbCache(db).getOrCompute(
        ["anime", "media"],
        `anime:publicView:${resolvedUsername}:${syncState?.syncedAt?.getTime() ?? 0}`,
        () => {
          const syncMeta = parseSyncMeta(syncState);
          const belongsToCurrent = syncMeta.targetUsername === resolvedUsername;
          const rewriteMedia = createSiteMediaRewriter(db).rewrite;

          const allowedBgmTypes = config.syncMediaTypes.map(
            (m) => ANIME_MEDIA_TYPE_TO_BGM[m],
          );
          const conditions = [
            eq(animeItem.hidden, false),
            inArray(animeItem.subjectType, allowedBgmTypes),
          ];
          if (!config.includePrivate) {
            conditions.push(eq(animeItem.isPrivate, false));
          }

          const rows = belongsToCurrent
            ? db
                .select()
                .from(animeItem)
                .where(and(...conditions))
                .orderBy(desc(animeItem.pinned), desc(animeItem.bgmUpdatedAt))
                .all()
            : [];

          const filteredRows = config.showDroppedTab
            ? rows
            : rows.filter((r) => r.status !== "dropped");

          const items = filteredRows.map((row) =>
            stripAdminFields(mapRowToDto(row, rewriteMedia)),
          );
          const stats = computeStats(items);

          return {
            config,
            profile: belongsToCurrent ? syncMeta.profile : null,
            stats,
            items,
            configured: true,
            resolvedUsername,
            syncedAt: belongsToCurrent ? syncMeta.syncedAt : null,
          };
        },
      );
    },

    getNowWatchingSnippet(opts?: {
      allowSync?: boolean;
    }): AnimeNowWatchingSnippet {
      const config = getConfig();
      const resolvedUsername = normalizeBangumiUsername(config.username);

      if (!config.enabled || !config.showOnNowPage || !resolvedUsername) {
        return {
          enabled: false,
          username: resolvedUsername,
          profileUrl: resolvedUsername ? buildBangumiUserUrl(resolvedUsername) : "",
          syncedAt: null,
          totalWatching: 0,
          items: [],
        };
      }

      const syncState = readSyncState();
      const allowSync = (opts?.allowSync ?? true) && !env.SITE_READ_ONLY;
      if (
        allowSync &&
        config.autoSync &&
        !isSyncFresh(syncState, resolvedUsername, config.cacheTtlMinutes)
      ) {
        // Never block /now rendering on upstream network; refresh asynchronously.
        void executeSync({ config, throwOnError: false }).catch(() => {});
      }

      const syncMeta = parseSyncMeta(syncState);
      if (syncMeta.targetUsername !== resolvedUsername) {
        return {
          enabled: false,
          username: resolvedUsername,
          profileUrl: buildBangumiUserUrl(resolvedUsername),
          syncedAt: null,
          totalWatching: 0,
          items: [],
        };
      }

      const nowBgmTypes = config.nowMediaTypes.map(
        (m) => ANIME_MEDIA_TYPE_TO_BGM[m],
      );
      const conditions = [
        eq(animeItem.status, "watching"),
        eq(animeItem.hidden, false),
        inArray(animeItem.subjectType, nowBgmTypes),
      ];
      if (!config.includePrivate) {
        conditions.push(eq(animeItem.isPrivate, false));
      }

      const allWatching = db
        .select()
        .from(animeItem)
        .where(and(...conditions))
        .orderBy(desc(animeItem.pinned), desc(animeItem.bgmUpdatedAt))
        .all();

      const rewriteMedia = createSiteMediaRewriter(db).rewrite;
      const sliced = allWatching
        .slice(0, config.nowWatchingLimit)
        .map((row) => stripAdminFields(mapRowToDto(row, rewriteMedia)));

      return {
        enabled: sliced.length > 0,
        username: resolvedUsername,
        profileUrl: syncMeta.profile?.profileUrl ?? buildBangumiUserUrl(resolvedUsername),
        syncedAt: syncMeta.syncedAt,
        totalWatching: allWatching.length,
        items: sliced,
      };
    },

    getAdminOverview(): AnimeAdminOverview {
      const config = getConfig();
      const resolvedUsername = normalizeBangumiUsername(config.username);
      const secret = readStoredSecret();
      const syncMeta = parseSyncMeta(readSyncState());

      return {
        config,
        resolvedUsername,
        tokenConfigured: Boolean(secret?.tokenEnc),
        tokenHint: secret?.tokenHint ?? "",
        syncMeta,
        items: listAdminItems(),
      };
    },
  };
}
