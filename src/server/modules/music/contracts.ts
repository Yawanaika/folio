import { z } from "zod";

const mediaUrlSchema = z
  .string()
  .trim()
  .min(1, "音频地址不能为空")
  .max(2048)
  .refine(
    (v) =>
      v.startsWith("/") || v.startsWith("https://") || v.startsWith("http://"),
    "音频地址必须以 / 或 http(s):// 开头",
  );

const optionalCoverSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) =>
      v === "" ||
      v.startsWith("/") ||
      v.startsWith("https://") ||
      v.startsWith("http://"),
    "封面地址必须以 / 或 http(s):// 开头",
  );

export const musicSourceModeSchema = z.enum(["tracks", "netease", "both"]);
export type MusicSourceMode = z.infer<typeof musicSourceModeSchema>;

export const NETEASE_TRIAL_POLICIES = ["skip", "mark"] as const;
export type NeteaseTrialPolicy = (typeof NETEASE_TRIAL_POLICIES)[number];

export const updateNeteaseSettingsInput = z.object({
  trialPolicy: z.enum(NETEASE_TRIAL_POLICIES),
  cookie: z.string().trim().max(4096).optional(),
  clearCookie: z.boolean().optional().default(false),
});

export type UpdateNeteaseSettingsInput = z.infer<
  typeof updateNeteaseSettingsInput
>;

export interface NeteaseAdminSettingsDto {
  trialPolicy: NeteaseTrialPolicy;
  hasCookie: boolean;
  cookieHint: string;
  updatedAt: string | null;
}

export function parseNeteaseIdList(
  raw: string | undefined | null,
  maxCount = 20,
): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= maxCount) break;
  }
  return result;
}

const neteasePlaylistIdSchema = z
  .string()
  .trim()
  .max(500)
  .regex(
    /^(?:\d{1,20}(?:\s*,\s*\d{1,20})*)?$/,
    "网易云歌单 ID 请用英文逗号分隔纯数字",
  )
  .transform((v) => parseNeteaseIdList(v, 20).join(","))
  .default("");

const neteaseSongIdsSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^(?:\d{1,20}(?:\s*,\s*\d{1,20})*)?$/, "歌曲 ID 请用英文逗号分隔纯数字")
  .transform((v) => parseNeteaseIdList(v, 40).join(","))
  .default("");

export const musicConfigSchema = z.object({
  mode: musicSourceModeSchema.default("tracks"),
  neteasePlaylistId: neteasePlaylistIdSchema,
  neteaseSongIds: neteaseSongIdsSchema,
});

export type MusicConfig = z.infer<typeof musicConfigSchema>;

export const DEFAULT_MUSIC_CONFIG: MusicConfig = {
  mode: "tracks",
  neteasePlaylistId: "",
  neteaseSongIds: "",
};

const playlistSlugSchema = z
  .string()
  .trim()
  .max(80)
  .regex(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/, "Slug 仅支持小写字母、数字和连字符");

export const createMusicPlaylistInput = z.object({
  title: z.string().trim().min(1, "歌单名称不能为空").max(80),
  slug: playlistSlugSchema.optional().default(""),
  description: z.string().trim().max(300).default(""),
  cover: optionalCoverSchema.default(""),
  sourceMode: musicSourceModeSchema.default("tracks"),
  neteasePlaylistId: neteasePlaylistIdSchema,
  neteaseSongIds: neteaseSongIdsSchema,
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
  isVisible: z.boolean().default(true),
});

export const updateMusicPlaylistInput = z
  .object({
    title: z.string().trim().min(1).max(80).optional(),
    slug: playlistSlugSchema.optional(),
    description: z.string().trim().max(300).optional(),
    cover: optionalCoverSchema.optional(),
    sourceMode: musicSourceModeSchema.optional(),
    neteasePlaylistId: neteasePlaylistIdSchema.optional(),
    neteaseSongIds: neteaseSongIdsSchema.optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
    isVisible: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "至少提供一个修改字段",
  });

export type CreateMusicPlaylistInput = z.infer<typeof createMusicPlaylistInput>;
export type UpdateMusicPlaylistInput = z.infer<typeof updateMusicPlaylistInput>;

export interface MusicPlaylistDto {
  id: number;
  title: string;
  slug: string;
  description: string;
  cover: string;
  sourceMode: MusicSourceMode;
  neteasePlaylistId: string;
  neteaseSongIds: string;
  sortOrder: number;
  isVisible: boolean;
  trackCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicPlaylistSummary {
  id: number;
  slug: string;
  title: string;
  description: string;
  cover: string;
  sourceMode: MusicSourceMode;
  trackCount: number;
}

export const createMusicTrackInput = z.object({
  playlistId: z.coerce.number().int().min(1).nullable().optional(),
  title: z.string().trim().min(1, "曲名不能为空").max(120),
  artist: z.string().trim().min(1).max(120).default("未知音乐人"),
  album: z.string().trim().max(120).default(""),
  cover: optionalCoverSchema.default(""),
  audioUrl: mediaUrlSchema,
  durationSeconds: z.coerce.number().int().min(0).max(86400).default(0),
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
  isVisible: z.boolean().default(true),
});

export const updateMusicTrackInput = z
  .object({
    playlistId: z.coerce.number().int().min(1).nullable().optional(),
    title: z.string().trim().min(1).max(120).optional(),
    artist: z.string().trim().min(1).max(120).optional(),
    album: z.string().trim().max(120).optional(),
    cover: optionalCoverSchema.optional(),
    audioUrl: mediaUrlSchema.optional(),
    durationSeconds: z.coerce.number().int().min(0).max(86400).optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
    isVisible: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "至少提供一个修改字段" });

export type CreateMusicTrackInput = z.infer<typeof createMusicTrackInput>;
export type UpdateMusicTrackInput = z.infer<typeof updateMusicTrackInput>;

export interface MusicTrackDto {
  id: number;
  playlistId: number | null;
  title: string;
  artist: string;
  album: string;
  cover: string;
  audioUrl: string;
  durationSeconds: number;
  sortOrder: number;
  isVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PlayableSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  cover: string;
  src: string;
  source: "custom" | "netease";
  isTrial?: boolean;
  trialSeconds?: number;
  durationSeconds?: number;
}

export interface PlaylistResponse {
  playlists: PublicPlaylistSummary[];
  activePlaylist: PublicPlaylistSummary | null;
  songs: PlayableSong[];
  total: number;
  skipped: number;
  trialSkipped?: number;
  trialCount?: number;
  message: string;
  mode: MusicSourceMode;
}
