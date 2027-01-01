import "server-only";
import { and, asc, count, desc, eq, isNull, or } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { isSqliteUniqueError } from "@/server/db/errors";
import { env } from "@/server/env";
import { musicPlaylist, musicTrack, siteSetting } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import {
  DEFAULT_MUSIC_CONFIG,
  musicConfigSchema,
  parseNeteaseIdList,
  type CreateMusicPlaylistInput,
  type CreateMusicTrackInput,
  type MusicConfig,
  type MusicPlaylistDto,
  type MusicTrackDto,
  type NeteaseAdminSettingsDto,
  type NeteaseTrialPolicy,
  type PlayableSong,
  type PlaylistResponse,
  type PublicPlaylistSummary,
  type UpdateMusicPlaylistInput,
  type UpdateMusicTrackInput,
  type UpdateNeteaseSettingsInput,
  updateNeteaseSettingsInput,
} from "./contracts";
import { clearNeteaseResolveCache, resolveNeteaseSongs } from "./netease";
import {
  buildNeteaseCookieHint,
  decryptMusicSecret,
  encryptMusicSecret,
  normalizeNeteaseCookieInput,
} from "./secrets";

const MUSIC_CONFIG_KEY = "music.config";
const MUSIC_NETEASE_SETTINGS_KEY = "private.musicNetease";

interface StoredNeteaseSettings {
  trialPolicy: NeteaseTrialPolicy;
  cookieEncrypted: string;
  cookieHint: string;
  updatedAt: string;
}

function slugifyPlaylist(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || `playlist-${Date.now().toString(36)}`;
}

function toPublicSummary(pl: MusicPlaylistDto): PublicPlaylistSummary {
  return {
    id: pl.id,
    slug: pl.slug,
    title: pl.title,
    description: pl.description,
    cover: pl.cover,
    sourceMode: pl.sourceMode,
    trackCount: pl.trackCount,
  };
}

export function createMusicService(db: AppDatabase) {
  function toTrackDto(
    row: typeof musicTrack.$inferSelect,
    rw = createPublicMediaRewriter(db),
  ): MusicTrackDto {
    return {
      id: row.id,
      playlistId: row.playlistId ?? null,
      title: row.title,
      artist: row.artist,
      album: row.album,
      cover: row.cover ? rw(row.cover) : "",
      audioUrl: rw(row.audioUrl),
      durationSeconds: row.durationSeconds,
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function toPlaylistDto(
    row: typeof musicPlaylist.$inferSelect,
    trackCount: number,
    rw = createPublicMediaRewriter(db),
  ): MusicPlaylistDto {
    return {
      id: row.id,
      title: row.title,
      slug: row.slug,
      description: row.description,
      cover: row.cover ? rw(row.cover) : "",
      sourceMode: row.sourceMode,
      neteasePlaylistId: row.neteasePlaylistId,
      neteaseSongIds: row.neteaseSongIds,
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      trackCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function readLegacyConfig(): MusicConfig {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, MUSIC_CONFIG_KEY))
      .get();
    if (!row) return DEFAULT_MUSIC_CONFIG;
    const parsed = musicConfigSchema.safeParse(row.valueJson);
    return parsed.success ? parsed.data : DEFAULT_MUSIC_CONFIG;
  }

  function readStoredNeteaseSettings(): StoredNeteaseSettings {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, MUSIC_NETEASE_SETTINGS_KEY))
      .get();
    if (!row || typeof row.valueJson !== "object" || row.valueJson === null) {
      return {
        trialPolicy: "skip",
        cookieEncrypted: "",
        cookieHint: "",
        updatedAt: "",
      };
    }
    const obj = row.valueJson as Record<string, unknown>;
    const trialPolicy: NeteaseTrialPolicy =
      obj.trialPolicy === "mark" ? "mark" : "skip";
    const cookieEncrypted =
      typeof obj.cookieEncrypted === "string" ? obj.cookieEncrypted : "";
    const cookieHint =
      typeof obj.cookieHint === "string" ? obj.cookieHint : "";
    const updatedAt =
      typeof obj.updatedAt === "string"
        ? obj.updatedAt
        : row.updatedAt.toISOString();
    return { trialPolicy, cookieEncrypted, cookieHint, updatedAt };
  }

  function resolveNeteaseRuntimeOptions(): {
    trialPolicy: NeteaseTrialPolicy;
    cookie?: string;
  } {
    const stored = readStoredNeteaseSettings();
    let cookie: string | undefined;
    if (stored.cookieEncrypted) {
      try {
        const decrypted = decryptMusicSecret(stored.cookieEncrypted);
        if (decrypted.trim()) cookie = decrypted.trim();
      } catch {
        // Gracefully degrade to anonymous playback if AUTH_SECRET changed.
      }
    }
    return {
      trialPolicy: stored.trialPolicy,
      ...(cookie ? { cookie } : {}),
    };
  }

  /**
   * Ensures at least one default playlist exists so legacy single-playlist
   * deployments and existing tracks seamlessly migrate to multi-playlist mode.
   */
  function ensureDefaultPlaylist(): typeof musicPlaylist.$inferSelect {
    const existing = db
      .select()
      .from(musicPlaylist)
      .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
      .limit(1)
      .get();
    if (existing) return existing;

    return db.transaction(
      (tx) => {
        const recheck = tx
          .select()
          .from(musicPlaylist)
          .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
          .limit(1)
          .get();
        if (recheck) return recheck;

        const legacy = readLegacyConfig();
        const now = new Date();
        const created = tx
          .insert(musicPlaylist)
          .values({
            title: "书房精选",
            slug: "default",
            description: "陪伴阅读与写作的默认书房歌单",
            cover: "",
            sourceMode: legacy.mode,
            neteasePlaylistId: legacy.neteasePlaylistId,
            neteaseSongIds: legacy.neteaseSongIds,
            sortOrder: 0,
            isVisible: true,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing()
          .returning()
          .get();

        const resolved =
          created ??
          tx
            .select()
            .from(musicPlaylist)
            .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
            .limit(1)
            .get();
        if (!resolved) throw errors.internal("初始化默认歌单失败");

        tx.update(musicTrack)
          .set({ playlistId: resolved.id })
          .where(isNull(musicTrack.playlistId))
          .run();

        return resolved;
      },
      { behavior: "immediate" },
    );
  }

  function countTracksByPlaylist(visibleOnly: boolean): Map<number, number> {
    const rows = visibleOnly
      ? db
          .select({
            playlistId: musicTrack.playlistId,
            total: count(),
          })
          .from(musicTrack)
          .where(eq(musicTrack.isVisible, true))
          .groupBy(musicTrack.playlistId)
          .all()
      : db
          .select({
            playlistId: musicTrack.playlistId,
            total: count(),
          })
          .from(musicTrack)
          .groupBy(musicTrack.playlistId)
          .all();

    const map = new Map<number, number>();
    for (const r of rows) {
      if (r.playlistId !== null) {
        map.set(r.playlistId, r.total);
      }
    }
    return map;
  }

  return {
    getNeteaseAdminSettings(): NeteaseAdminSettingsDto {
      const stored = readStoredNeteaseSettings();
      return {
        trialPolicy: stored.trialPolicy,
        hasCookie: Boolean(stored.cookieEncrypted),
        cookieHint: stored.cookieHint,
        updatedAt: stored.updatedAt || null,
      };
    },

    saveNeteaseSettings(
      input: UpdateNeteaseSettingsInput,
    ): NeteaseAdminSettingsDto {
      const parsed = updateNeteaseSettingsInput.parse(input);
      const existing = readStoredNeteaseSettings();
      const now = new Date();

      let nextEncrypted = existing.cookieEncrypted;
      let nextHint = existing.cookieHint;

      if (parsed.clearCookie) {
        nextEncrypted = "";
        nextHint = "";
      } else if (parsed.cookie !== undefined && parsed.cookie.trim() !== "") {
        const normalized = normalizeNeteaseCookieInput(parsed.cookie);
        nextEncrypted = encryptMusicSecret(normalized);
        nextHint = buildNeteaseCookieHint(normalized);
      }

      const nextStored: StoredNeteaseSettings = {
        trialPolicy: parsed.trialPolicy,
        cookieEncrypted: nextEncrypted,
        cookieHint: nextHint,
        updatedAt: now.toISOString(),
      };

      db.insert(siteSetting)
        .values({
          key: MUSIC_NETEASE_SETTINGS_KEY,
          valueJson: nextStored,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: siteSetting.key,
          set: { valueJson: nextStored, updatedAt: now },
        })
        .run();

      clearNeteaseResolveCache();
      invalidateDbCache(db, ["music"]);

      return {
        trialPolicy: nextStored.trialPolicy,
        hasCookie: Boolean(nextStored.cookieEncrypted),
        cookieHint: nextStored.cookieHint,
        updatedAt: nextStored.updatedAt,
      };
    },

    getConfig(): MusicConfig {
      const first = ensureDefaultPlaylist();
      return {
        mode: first.sourceMode,
        neteasePlaylistId: first.neteasePlaylistId,
        neteaseSongIds: first.neteaseSongIds,
      };
    },

    saveConfig(input: MusicConfig): MusicConfig {
      const parsed = musicConfigSchema.parse(input);
      const first = ensureDefaultPlaylist();
      const now = new Date();
      db.transaction((tx) => {
        tx.insert(siteSetting)
          .values({ key: MUSIC_CONFIG_KEY, valueJson: parsed, updatedAt: now })
          .onConflictDoUpdate({
            target: siteSetting.key,
            set: { valueJson: parsed, updatedAt: now },
          })
          .run();
        tx.update(musicPlaylist)
          .set({
            sourceMode: parsed.mode,
            neteasePlaylistId: parsed.neteasePlaylistId,
            neteaseSongIds: parsed.neteaseSongIds,
            updatedAt: now,
          })
          .where(eq(musicPlaylist.id, first.id))
          .run();
      }, { behavior: "immediate" });
      invalidateDbCache(db, ["music"]);
      return parsed;
    },

    listAdminPlaylists(): MusicPlaylistDto[] {
      ensureDefaultPlaylist();
      const counts = countTracksByPlaylist(false);
      const rw = createPublicMediaRewriter(db);
      return db
        .select()
        .from(musicPlaylist)
        .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
        .all()
        .map((row) => toPlaylistDto(row, counts.get(row.id) ?? 0, rw));
    },

    listPublicPlaylists(): MusicPlaylistDto[] {
      if (!env.SITE_READ_ONLY) {
        ensureDefaultPlaylist();
      }
      const counts = countTracksByPlaylist(true);
      const rw = createSiteMediaRewriter(db).rewrite;
      return db
        .select()
        .from(musicPlaylist)
        .where(eq(musicPlaylist.isVisible, true))
        .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
        .all()
        .map((row) => toPlaylistDto(row, counts.get(row.id) ?? 0, rw));
    },

    createPlaylist(input: CreateMusicPlaylistInput): MusicPlaylistDto {
      ensureDefaultPlaylist();
      const baseSlug = input.slug?.trim() || slugifyPlaylist(input.title);
      const dup = db
        .select({ id: musicPlaylist.id })
        .from(musicPlaylist)
        .where(eq(musicPlaylist.slug, baseSlug))
        .get();
      if (dup) throw errors.conflict("歌单 Slug 已存在，请更换");

      const now = new Date();
      let created: typeof musicPlaylist.$inferSelect | undefined;
      try {
        created = db
          .insert(musicPlaylist)
          .values({
            title: input.title,
            slug: baseSlug,
            description: input.description,
            cover: input.cover,
            sourceMode: input.sourceMode,
            neteasePlaylistId: input.neteasePlaylistId,
            neteaseSongIds: input.neteaseSongIds,
            sortOrder: input.sortOrder,
            isVisible: input.isVisible,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict("歌单 Slug 已存在，请更换");
        }
        throw error;
      }
      if (!created) throw errors.internal("创建歌单失败");
      invalidateDbCache(db, ["music"]);
      return toPlaylistDto(created, 0);
    },

    updatePlaylist(id: number, input: UpdateMusicPlaylistInput): MusicPlaylistDto {
      const existing = db
        .select()
        .from(musicPlaylist)
        .where(eq(musicPlaylist.id, id))
        .get();
      if (!existing) throw errors.notFound("歌单不存在");

      let nextSlug: string | undefined;
      if (input.slug !== undefined && input.slug.trim()) {
        nextSlug = input.slug.trim();
        if (nextSlug !== existing.slug) {
          const dup = db
            .select({ id: musicPlaylist.id })
            .from(musicPlaylist)
            .where(eq(musicPlaylist.slug, nextSlug))
            .get();
          if (dup) throw errors.conflict("歌单 Slug 已存在，请更换");
        }
      }

      let updated: typeof musicPlaylist.$inferSelect | undefined;
      try {
        updated = db
          .update(musicPlaylist)
          .set({
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
            ...(input.description !== undefined
              ? { description: input.description }
              : {}),
            ...(input.cover !== undefined ? { cover: input.cover } : {}),
            ...(input.sourceMode !== undefined
              ? { sourceMode: input.sourceMode }
              : {}),
            ...(input.neteasePlaylistId !== undefined
              ? { neteasePlaylistId: input.neteasePlaylistId }
              : {}),
            ...(input.neteaseSongIds !== undefined
              ? { neteaseSongIds: input.neteaseSongIds }
              : {}),
            ...(input.sortOrder !== undefined
              ? { sortOrder: input.sortOrder }
              : {}),
            ...(input.isVisible !== undefined
              ? { isVisible: input.isVisible }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(musicPlaylist.id, id))
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict("歌单 Slug 已存在，请更换");
        }
        throw error;
      }
      if (!updated) throw errors.notFound("歌单不存在");

      invalidateDbCache(db, ["music"]);
      const counts = countTracksByPlaylist(false);
      return toPlaylistDto(updated, counts.get(updated.id) ?? 0);
    },

    deletePlaylist(id: number): void {
      db.transaction(
        (tx) => {
          const all = tx
            .select({ id: musicPlaylist.id })
            .from(musicPlaylist)
            .all();
          if (all.length <= 1) {
            throw errors.badRequest("至少保留一个歌单，无法删除最后一个歌单");
          }
          const res = tx
            .delete(musicPlaylist)
            .where(eq(musicPlaylist.id, id))
            .run();
          if (res.changes === 0) throw errors.notFound("歌单不存在");
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["music"]);
    },

    listAdminTracks(playlistId?: number): MusicTrackDto[] {
      ensureDefaultPlaylist();
      const query = playlistId
        ? db
            .select()
            .from(musicTrack)
            .where(eq(musicTrack.playlistId, playlistId))
        : db.select().from(musicTrack);
      const rw = createPublicMediaRewriter(db);
      return query
        .orderBy(asc(musicTrack.sortOrder), desc(musicTrack.createdAt))
        .all()
        .map((row) => toTrackDto(row, rw));
    },

    listPublicTracks(playlistId?: number, includeUnassigned = false): MusicTrackDto[] {
      const whereClause = playlistId
        ? includeUnassigned
          ? and(
              eq(musicTrack.isVisible, true),
              or(
                eq(musicTrack.playlistId, playlistId),
                isNull(musicTrack.playlistId),
              ),
            )
          : and(
              eq(musicTrack.isVisible, true),
              eq(musicTrack.playlistId, playlistId),
            )
        : eq(musicTrack.isVisible, true);

      const rw = createSiteMediaRewriter(db).rewrite;
      return db
        .select()
        .from(musicTrack)
        .where(whereClause)
        .orderBy(asc(musicTrack.sortOrder), asc(musicTrack.id))
        .all()
        .map((row) => toTrackDto(row, rw));
    },

    createTrack(input: CreateMusicTrackInput): MusicTrackDto {
      const fallbackPlaylist = ensureDefaultPlaylist();
      let targetPlaylistId = input.playlistId ?? fallbackPlaylist.id;
      if (input.playlistId) {
        const found = db
          .select({ id: musicPlaylist.id })
          .from(musicPlaylist)
          .where(eq(musicPlaylist.id, input.playlistId))
          .get();
        if (!found) throw errors.notFound("所属歌单不存在");
        targetPlaylistId = found.id;
      }

      const now = new Date();
      const created = db
        .insert(musicTrack)
        .values({
          playlistId: targetPlaylistId,
          title: input.title,
          artist: input.artist,
          album: input.album,
          cover: input.cover,
          audioUrl: input.audioUrl,
          durationSeconds: input.durationSeconds,
          sortOrder: input.sortOrder,
          isVisible: input.isVisible,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("创建曲目失败");
      invalidateDbCache(db, ["music"]);
      return toTrackDto(created);
    },

    updateTrack(id: number, input: UpdateMusicTrackInput): MusicTrackDto {
      const existing = db
        .select()
        .from(musicTrack)
        .where(eq(musicTrack.id, id))
        .get();
      if (!existing) throw errors.notFound("曲目不存在");

      if (input.playlistId !== undefined && input.playlistId !== null) {
        const found = db
          .select({ id: musicPlaylist.id })
          .from(musicPlaylist)
          .where(eq(musicPlaylist.id, input.playlistId))
          .get();
        if (!found) throw errors.notFound("所属歌单不存在");
      }

      const updated = db
        .update(musicTrack)
        .set({
          ...(input.playlistId !== undefined
            ? { playlistId: input.playlistId }
            : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.artist !== undefined ? { artist: input.artist } : {}),
          ...(input.album !== undefined ? { album: input.album } : {}),
          ...(input.cover !== undefined ? { cover: input.cover } : {}),
          ...(input.audioUrl !== undefined ? { audioUrl: input.audioUrl } : {}),
          ...(input.durationSeconds !== undefined
            ? { durationSeconds: input.durationSeconds }
            : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          ...(input.isVisible !== undefined
            ? { isVisible: input.isVisible }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(musicTrack.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("曲目不存在");
      invalidateDbCache(db, ["music"]);
      return toTrackDto(updated);
    },

    deleteTrack(id: number): void {
      const res = db.delete(musicTrack).where(eq(musicTrack.id, id)).run();
      if (res.changes === 0) throw errors.notFound("曲目不存在");
      invalidateDbCache(db, ["music"]);
    },

    async getPlayablePlaylist(
      resolveNetease: typeof resolveNeteaseSongs = resolveNeteaseSongs,
      requestedPlaylist?: string | number | null,
    ): Promise<PlaylistResponse> {
      const publicPlaylists = this.listPublicPlaylists();
      const summaries = publicPlaylists.map(toPublicSummary);

      if (publicPlaylists.length === 0) {
        return {
          playlists: [],
          activePlaylist: null,
          songs: [],
          total: 0,
          skipped: 0,
          message: "暂无公开歌单。",
          mode: "tracks",
        };
      }

      let active = publicPlaylists[0]!;
      if (requestedPlaylist !== undefined && requestedPlaylist !== null && String(requestedPlaylist).trim() !== "") {
        const needle = String(requestedPlaylist).trim();
        const bySlugOrId = publicPlaylists.find(
          (pl) => pl.slug === needle || String(pl.id) === needle,
        );
        if (bySlugOrId) active = bySlugOrId;
      }

      const isFirst = active.id === publicPlaylists[0]!.id;
      const customSongs: PlayableSong[] =
        active.sourceMode === "tracks" || active.sourceMode === "both"
          ? this.listPublicTracks(active.id, isFirst).map((t) => ({
              id: `custom:${t.id}`,
              title: t.title,
              artist: t.artist,
              album: t.album,
              cover: t.cover || active.cover,
              src: t.audioUrl,
              source: "custom",
            }))
          : [];

      let neteaseSongs: PlayableSong[] = [];
      let neteaseTotal = 0;
      let skipped = 0;
      let trialSkipped = 0;
      let trialCount = 0;
      let message = "";

      if (active.sourceMode === "netease" || active.sourceMode === "both") {
        const playlistIds = parseNeteaseIdList(active.neteasePlaylistId, 10);
        const songIds = parseNeteaseIdList(active.neteaseSongIds, 40);
        const runtimeOpts = resolveNeteaseRuntimeOptions();
        const resolved = await resolveNetease({
          playlistIds: playlistIds.length > 0 ? playlistIds : undefined,
          songIds: playlistIds.length > 0 ? undefined : songIds,
          cookie: runtimeOpts.cookie,
          trialPolicy: runtimeOpts.trialPolicy,
        });
        neteaseSongs = resolved.songs;
        neteaseTotal = resolved.total;
        skipped = resolved.skipped;
        trialSkipped = resolved.trialSkipped ?? 0;
        trialCount = resolved.trialCount ?? 0;
        message = resolved.message;
      }

      const songs = [...customSongs, ...neteaseSongs];
      return {
        playlists: summaries,
        activePlaylist: toPublicSummary(active),
        songs,
        total: customSongs.length + neteaseTotal,
        skipped,
        trialSkipped,
        trialCount,
        message,
        mode: active.sourceMode,
      };
    },

    /**
     * Pure read-only SQLite check for whether any public music is configured,
     * safe to invoke during SSR without triggering writes or external HTTP calls.
     */
    getPublicMusicAvailability(): {
      available: boolean;
      playlistTitle: string;
    } {
      return getDbCache(db).getOrCompute(
        ["music", "settings"],
        "music:publicAvailability",
        () => {
          const playlists = db
            .select()
            .from(musicPlaylist)
            .where(eq(musicPlaylist.isVisible, true))
            .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
            .all();

          const visibleTracksRow = db
            .select({ total: count() })
            .from(musicTrack)
            .where(eq(musicTrack.isVisible, true))
            .get();
          const totalVisibleTracks = visibleTracksRow?.total ?? 0;

          if (playlists.length === 0) {
            if (totalVisibleTracks > 0) {
              return { available: true, playlistTitle: "书房精选" };
            }
            const legacy = readLegacyConfig();
            const hasLegacyNetease =
              (legacy.mode === "netease" || legacy.mode === "both") &&
              (parseNeteaseIdList(legacy.neteasePlaylistId, 10).length > 0 ||
                parseNeteaseIdList(legacy.neteaseSongIds, 40).length > 0);
            return {
              available: hasLegacyNetease,
              playlistTitle: hasLegacyNetease ? "书房精选" : "",
            };
          }

          const trackCounts = countTracksByPlaylist(true);
          const unassignedRow = db
            .select({ total: count() })
            .from(musicTrack)
            .where(
              and(eq(musicTrack.isVisible, true), isNull(musicTrack.playlistId)),
            )
            .get();
          const unassignedCount = unassignedRow?.total ?? 0;

          for (let i = 0; i < playlists.length; i += 1) {
            const pl = playlists[i]!;
            const ownTracks =
              (trackCounts.get(pl.id) ?? 0) + (i === 0 ? unassignedCount : 0);
            const hasCustom =
              (pl.sourceMode === "tracks" || pl.sourceMode === "both") &&
              ownTracks > 0;
            const hasNetease =
              (pl.sourceMode === "netease" || pl.sourceMode === "both") &&
              (parseNeteaseIdList(pl.neteasePlaylistId, 10).length > 0 ||
                parseNeteaseIdList(pl.neteaseSongIds, 40).length > 0);
            if (hasCustom || hasNetease) {
              return { available: true, playlistTitle: pl.title };
            }
          }

          return { available: false, playlistTitle: "" };
        },
      );
    },
  };
}
