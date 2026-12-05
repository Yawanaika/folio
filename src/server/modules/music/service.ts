import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { musicTrack, siteSetting } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import {
  DEFAULT_MUSIC_CONFIG,
  musicConfigSchema,
  type CreateMusicTrackInput,
  type MusicConfig,
  type MusicTrackDto,
  type PlayableSong,
  type PlaylistResponse,
  type UpdateMusicTrackInput,
} from "./contracts";
import { resolveNeteaseSongs } from "./netease";

const MUSIC_CONFIG_KEY = "music.config";

function toDto(row: typeof musicTrack.$inferSelect): MusicTrackDto {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    album: row.album,
    cover: row.cover,
    audioUrl: row.audioUrl,
    durationSeconds: row.durationSeconds,
    sortOrder: row.sortOrder,
    isVisible: row.isVisible,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createMusicService(db: AppDatabase) {
  return {
    getConfig(): MusicConfig {
      const row = db
        .select()
        .from(siteSetting)
        .where(eq(siteSetting.key, MUSIC_CONFIG_KEY))
        .get();
      if (!row) return DEFAULT_MUSIC_CONFIG;
      const parsed = musicConfigSchema.safeParse(row.valueJson);
      return parsed.success ? parsed.data : DEFAULT_MUSIC_CONFIG;
    },

    saveConfig(input: MusicConfig): MusicConfig {
      const parsed = musicConfigSchema.parse(input);
      const now = new Date();
      db.insert(siteSetting)
        .values({ key: MUSIC_CONFIG_KEY, valueJson: parsed, updatedAt: now })
        .onConflictDoUpdate({
          target: siteSetting.key,
          set: { valueJson: parsed, updatedAt: now },
        })
        .run();
      return parsed;
    },

    listAdminTracks(): MusicTrackDto[] {
      return db
        .select()
        .from(musicTrack)
        .orderBy(asc(musicTrack.sortOrder), desc(musicTrack.createdAt))
        .all()
        .map(toDto);
    },

    listPublicTracks(): MusicTrackDto[] {
      return db
        .select()
        .from(musicTrack)
        .where(eq(musicTrack.isVisible, true))
        .orderBy(asc(musicTrack.sortOrder), asc(musicTrack.id))
        .all()
        .map(toDto);
    },

    createTrack(input: CreateMusicTrackInput): MusicTrackDto {
      const now = new Date();
      const created = db
        .insert(musicTrack)
        .values({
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
      return toDto(created);
    },

    updateTrack(id: number, input: UpdateMusicTrackInput): MusicTrackDto {
      const existing = db
        .select()
        .from(musicTrack)
        .where(eq(musicTrack.id, id))
        .get();
      if (!existing) throw errors.notFound("曲目不存在");

      const updated = db
        .update(musicTrack)
        .set({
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
      return toDto(updated);
    },

    deleteTrack(id: number): void {
      const res = db.delete(musicTrack).where(eq(musicTrack.id, id)).run();
      if (res.changes === 0) throw errors.notFound("曲目不存在");
    },

    async getPlayablePlaylist(
      resolveNetease: typeof resolveNeteaseSongs = resolveNeteaseSongs,
    ): Promise<PlaylistResponse> {
      const config = this.getConfig();
      const customSongs: PlayableSong[] =
        config.mode === "tracks" || config.mode === "both"
          ? this.listPublicTracks().map((t) => ({
              id: `custom:${t.id}`,
              title: t.title,
              artist: t.artist,
              album: t.album,
              cover: t.cover,
              src: t.audioUrl,
              source: "custom",
            }))
          : [];

      let neteaseSongs: PlayableSong[] = [];
      let neteaseTotal = 0;
      let skipped = 0;
      let message = "";

      if (config.mode === "netease" || config.mode === "both") {
        const songIds = config.neteaseSongIds
          ? config.neteaseSongIds
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
        const resolved = await resolveNetease({
          playlistId: config.neteasePlaylistId || undefined,
          songIds: config.neteasePlaylistId ? undefined : songIds,
        });
        neteaseSongs = resolved.songs;
        neteaseTotal = resolved.total;
        skipped = resolved.skipped;
        message = resolved.message;
      }

      const songs = [...customSongs, ...neteaseSongs];
      return {
        songs,
        total: customSongs.length + neteaseTotal,
        skipped,
        message,
        mode: config.mode,
      };
    },
  };
}
