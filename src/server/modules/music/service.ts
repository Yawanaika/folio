import "server-only";
import { and, asc, count, desc, eq, isNull, or } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { musicPlaylist, musicTrack, siteSetting } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import {
  DEFAULT_MUSIC_CONFIG,
  musicConfigSchema,
  parseNeteaseIdList,
  type CreateMusicPlaylistInput,
  type CreateMusicTrackInput,
  type MusicConfig,
  type MusicPlaylistDto,
  type MusicTrackDto,
  type PlayableSong,
  type PlaylistResponse,
  type PublicPlaylistSummary,
  type UpdateMusicPlaylistInput,
  type UpdateMusicTrackInput,
} from "./contracts";
import { resolveNeteaseSongs } from "./netease";

const MUSIC_CONFIG_KEY = "music.config";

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
  function toTrackDto(row: typeof musicTrack.$inferSelect): MusicTrackDto {
    const rw = createPublicMediaRewriter(db);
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
  ): MusicPlaylistDto {
    const rw = createPublicMediaRewriter(db);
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

    const legacy = readLegacyConfig();
    const now = new Date();
    const created = db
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
      .returning()
      .get();
    if (!created) throw errors.internal("初始化默认歌单失败");

    // Attach any legacy tracks without playlistId to the default playlist
    db.update(musicTrack)
      .set({ playlistId: created.id })
      .where(isNull(musicTrack.playlistId))
      .run();

    return created;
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
      });
      return parsed;
    },

    listAdminPlaylists(): MusicPlaylistDto[] {
      ensureDefaultPlaylist();
      const counts = countTracksByPlaylist(false);
      return db
        .select()
        .from(musicPlaylist)
        .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
        .all()
        .map((row) => toPlaylistDto(row, counts.get(row.id) ?? 0));
    },

    listPublicPlaylists(): MusicPlaylistDto[] {
      ensureDefaultPlaylist();
      const counts = countTracksByPlaylist(true);
      return db
        .select()
        .from(musicPlaylist)
        .where(eq(musicPlaylist.isVisible, true))
        .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
        .all()
        .map((row) => toPlaylistDto(row, counts.get(row.id) ?? 0));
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
      const created = db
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
      if (!created) throw errors.internal("创建歌单失败");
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

      const updated = db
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
      if (!updated) throw errors.notFound("歌单不存在");

      const counts = countTracksByPlaylist(false);
      return toPlaylistDto(updated, counts.get(updated.id) ?? 0);
    },

    deletePlaylist(id: number): void {
      const all = db
        .select({ id: musicPlaylist.id })
        .from(musicPlaylist)
        .all();
      if (all.length <= 1) {
        throw errors.badRequest("至少保留一个歌单，无法删除最后一个歌单");
      }
      const res = db
        .delete(musicPlaylist)
        .where(eq(musicPlaylist.id, id))
        .run();
      if (res.changes === 0) throw errors.notFound("歌单不存在");
    },

    listAdminTracks(playlistId?: number): MusicTrackDto[] {
      ensureDefaultPlaylist();
      const query = playlistId
        ? db
            .select()
            .from(musicTrack)
            .where(eq(musicTrack.playlistId, playlistId))
        : db.select().from(musicTrack);
      return query
        .orderBy(asc(musicTrack.sortOrder), desc(musicTrack.createdAt))
        .all()
        .map(toTrackDto);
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

      return db
        .select()
        .from(musicTrack)
        .where(whereClause)
        .orderBy(asc(musicTrack.sortOrder), asc(musicTrack.id))
        .all()
        .map(toTrackDto);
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
      return toTrackDto(updated);
    },

    deleteTrack(id: number): void {
      const res = db.delete(musicTrack).where(eq(musicTrack.id, id)).run();
      if (res.changes === 0) throw errors.notFound("曲目不存在");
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
      let message = "";

      if (active.sourceMode === "netease" || active.sourceMode === "both") {
        const playlistIds = parseNeteaseIdList(active.neteasePlaylistId, 10);
        const songIds = parseNeteaseIdList(active.neteaseSongIds, 40);
        const resolved = await resolveNetease({
          playlistId: playlistIds.length > 0 ? playlistIds.join(",") : undefined,
          playlistIds: playlistIds.length > 0 ? playlistIds : undefined,
          songIds: playlistIds.length > 0 ? undefined : songIds,
        });
        neteaseSongs = resolved.songs;
        neteaseTotal = resolved.total;
        skipped = resolved.skipped;
        message = resolved.message;
      }

      const songs = [...customSongs, ...neteaseSongs];
      return {
        playlists: summaries,
        activePlaylist: toPublicSummary(active),
        songs,
        total: customSongs.length + neteaseTotal,
        skipped,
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
        .where(and(eq(musicTrack.isVisible, true), isNull(musicTrack.playlistId)))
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
  };
}
