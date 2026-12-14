import { z } from "zod";

export const ANIME_MEDIA_TYPES = ["anime", "book", "real"] as const;

export type AnimeMediaType = (typeof ANIME_MEDIA_TYPES)[number];

export const ANIME_MEDIA_TYPE_TO_BGM: Record<AnimeMediaType, number> = {
  anime: 2,
  book: 1,
  real: 6,
};

export const BGM_TO_ANIME_MEDIA_TYPE: Record<number, AnimeMediaType> = {
  2: "anime",
  1: "book",
  6: "real",
};

export const ANIME_MEDIA_TYPE_LABELS: Record<AnimeMediaType, string> = {
  anime: "动画",
  book: "漫画 / 轻小说",
  real: "三次元",
};

export const ANIME_MEDIA_TYPE_SHORT_LABELS: Record<AnimeMediaType, string> = {
  anime: "动画",
  book: "书籍",
  real: "三次元",
};

export const ANIME_STATUSES = [
  "watching",
  "watched",
  "wish",
  "on_hold",
  "dropped",
] as const;

export type AnimeStatus = (typeof ANIME_STATUSES)[number];

export const ANIME_STATUS_LABELS: Record<AnimeStatus, string> = {
  watching: "在看",
  watched: "看过",
  wish: "想看",
  on_hold: "搁置",
  dropped: "抛弃",
};

export const ANIME_STATUS_TO_BGM_TYPE: Record<AnimeStatus, number> = {
  wish: 1,
  watched: 2,
  watching: 3,
  on_hold: 4,
  dropped: 5,
};

export const BGM_TYPE_TO_ANIME_STATUS: Record<number, AnimeStatus> = {
  1: "wish",
  2: "watched",
  3: "watching",
  4: "on_hold",
  5: "dropped",
};

export const ANIME_VIEW_TABS = [
  "all",
  "watching",
  "watched",
  "wish",
  "on_hold",
  "dropped",
] as const;

export type AnimeViewTab = (typeof ANIME_VIEW_TABS)[number];

export const ANIME_VIEW_TAB_LABELS: Record<AnimeViewTab, string> = {
  all: "全部",
  watching: "在看",
  watched: "看过",
  wish: "想看",
  on_hold: "搁置",
  dropped: "抛弃",
};

const BOOK_STATUS_LABELS: Record<AnimeStatus, string> = {
  watching: "在读",
  watched: "读过",
  wish: "想读",
  on_hold: "搁置",
  dropped: "抛弃",
};

export function getAnimeStatusLabel(
  status: AnimeStatus,
  mediaType: AnimeMediaType = "anime",
): string {
  return mediaType === "book"
    ? BOOK_STATUS_LABELS[status]
    : ANIME_STATUS_LABELS[status];
}

export function getAnimeViewTabLabel(
  tab: AnimeViewTab,
  mediaType: AnimeMediaType = "anime",
): string {
  if (tab === "all") return "全部";
  return getAnimeStatusLabel(tab, mediaType);
}

export const ANIME_SORT_OPTIONS = [
  "updated",
  "user_rate",
  "bgm_score",
  "air_year",
] as const;

export type AnimeSortOption = (typeof ANIME_SORT_OPTIONS)[number];

export const ANIME_SORT_LABELS: Record<AnimeSortOption, string> = {
  updated: "最近更新",
  user_rate: "个人评分",
  bgm_score: "全站评分",
  air_year: "首播年份",
};

const optionalSafeUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => {
    if (!v) return true;
    if (v.startsWith("/")) return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "链接必须以 / 或 http(s):// 开头")
  .default("");

export function normalizeBangumiUsername(raw: string): string {
  let trimmed = raw.trim();
  if (!trimmed) return "";

  const urlMatch = trimmed.match(
    /^https?:\/\/(?:bgm\.tv|bangumi\.tv|chii\.in)\/user\/([^/?#]+)/i,
  );
  if (urlMatch?.[1]) {
    try {
      trimmed = decodeURIComponent(urlMatch[1]).trim();
    } catch {
      trimmed = urlMatch[1].trim();
    }
  }

  trimmed = trimmed.replace(/^@+/, "").replace(/\/+$/, "").trim();
  if (!trimmed) return "";
  if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(trimmed)) {
    return "";
  }
  return trimmed;
}

export function buildBangumiSubjectUrl(subjectId: number): string {
  return `https://bgm.tv/subject/${subjectId}`;
}

export function buildBangumiUserUrl(username: string): string {
  return `https://bgm.tv/user/${encodeURIComponent(username)}`;
}

export const animePageConfigSchema = z.object({
  enabled: z.boolean().default(true),
  title: z.string().trim().min(1, "页面标题不能为空").max(60).default("番剧"),
  subtitle: z
    .string()
    .trim()
    .max(240)
    .default("同步自 Bangumi 的追番进度、补番归档与个人短评。"),
  username: z.string().trim().max(160).default(""),
  userAgent: z.string().trim().max(160).default(""),
  syncMediaTypes: z
    .array(z.enum(ANIME_MEDIA_TYPES))
    .min(1, "至少勾选一个条目分类")
    .max(3)
    .default(["anime"]),
  defaultMediaType: z.enum(ANIME_MEDIA_TYPES).default("anime"),
  syncStatuses: z
    .array(z.enum(ANIME_STATUSES))
    .min(1, "至少勾选一个要同步的收藏状态")
    .max(5)
    .default(["watching", "watched", "wish", "on_hold", "dropped"]),
  includePrivate: z.boolean().default(false),
  maxPerStatus: z.number().int().min(20).max(500).default(250),
  autoSync: z.boolean().default(true),
  cacheTtlMinutes: z.number().int().min(30).max(10080).default(360),
  defaultTab: z.enum(ANIME_VIEW_TABS).default("watching"),
  showDroppedTab: z.boolean().default(false),
  showStats: z.boolean().default(true),
  showUserRate: z.boolean().default(true),
  showBgmScore: z.boolean().default(true),
  showComments: z.boolean().default(true),
  showOnNowPage: z.boolean().default(true),
  nowMediaTypes: z
    .array(z.enum(ANIME_MEDIA_TYPES))
    .min(1, "至少勾选一个 /now 联动分类")
    .max(3)
    .default(["anime"]),
  nowWatchingLimit: z.number().int().min(1).max(8).default(4),
  updatedAt: z.string().optional(),
});

export type AnimePageConfig = z.infer<typeof animePageConfigSchema>;
export type AnimePageConfigInput = z.input<typeof animePageConfigSchema>;

export const DEFAULT_ANIME_PAGE_CONFIG: AnimePageConfig =
  animePageConfigSchema.parse({});

export const updateAnimeAdminConfigSchema = animePageConfigSchema.extend({
  accessToken: z.string().max(512).optional(),
  clearAccessToken: z.boolean().optional(),
});

export type UpdateAnimeAdminConfigInput = z.input<
  typeof updateAnimeAdminConfigSchema
>;

export const updateAnimeItemAnnotationSchema = z.object({
  pinned: z.boolean().optional(),
  hidden: z.boolean().optional(),
  badge: z.string().trim().max(24).optional(),
  customNote: z.string().trim().max(500).optional(),
  customCoverUrl: optionalSafeUrlSchema.optional(),
});

export type UpdateAnimeItemAnnotationInput = z.input<
  typeof updateAnimeItemAnnotationSchema
>;

export const bangumiProfileSchema = z.object({
  id: z.number().int().nonnegative(),
  username: z.string(),
  nickname: z.string(),
  sign: z.string(),
  avatarUrl: z.string(),
  profileUrl: z.string(),
});

export type BangumiProfileDto = z.infer<typeof bangumiProfileSchema>;

export const animeStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  watching: z.number().int().nonnegative(),
  watched: z.number().int().nonnegative(),
  wish: z.number().int().nonnegative(),
  onHold: z.number().int().nonnegative(),
  dropped: z.number().int().nonnegative(),
  totalEpisodesWatched: z.number().int().nonnegative(),
  totalVolumesRead: z.number().int().nonnegative().default(0),
  ratedCount: z.number().int().nonnegative(),
  averageUserRate: z.number().nonnegative(),
  mediaCounts: z
    .object({
      anime: z.number().int().nonnegative(),
      book: z.number().int().nonnegative(),
      real: z.number().int().nonnegative(),
    })
    .default({ anime: 0, book: 0, real: 0 }),
});

export type AnimeStatsDto = z.infer<typeof animeStatsSchema>;

export const EMPTY_ANIME_STATS: AnimeStatsDto = {
  total: 0,
  watching: 0,
  watched: 0,
  wish: 0,
  onHold: 0,
  dropped: 0,
  totalEpisodesWatched: 0,
  totalVolumesRead: 0,
  ratedCount: 0,
  averageUserRate: 0,
  mediaCounts: { anime: 0, book: 0, real: 0 },
};

export interface AnimeItemDto {
  subjectId: number;
  subjectType: number;
  mediaType: AnimeMediaType;
  status: AnimeStatus;
  name: string;
  nameCn: string;
  displayTitle: string;
  shortSummary: string;
  airDate: string;
  airYear: number | null;
  eps: number;
  epStatus: number;
  volumes: number;
  volStatus: number;
  userRate: number;
  bgmScore: number;
  bgmRank: number;
  userComment: string;
  userTags: string[];
  subjectTags: string[];
  coverUrl: string;
  coverFallbackUrl: string;
  customCoverUrl: string;
  customNote: string;
  effectiveNote: string;
  badge: string;
  pinned: boolean;
  subjectUrl: string;
  bgmUpdatedAt: string;
}

export interface AnimeAdminItemDto extends AnimeItemDto {
  hidden: boolean;
  isPrivate: boolean;
  syncedAt: string;
}

export interface AnimePublicView {
  config: AnimePageConfig;
  profile: BangumiProfileDto | null;
  stats: AnimeStatsDto;
  items: AnimeItemDto[];
  configured: boolean;
  resolvedUsername: string;
  syncedAt: string | null;
}

export interface AnimeNowWatchingSnippet {
  enabled: boolean;
  username: string;
  profileUrl: string;
  syncedAt: string | null;
  totalWatching: number;
  items: AnimeItemDto[];
}

export interface AnimeSyncMetaDto {
  status: "never" | "ok" | "error";
  targetUsername: string;
  syncedAt: string | null;
  attemptedAt: string | null;
  lastError: string | null;
  profile: BangumiProfileDto | null;
  stats: AnimeStatsDto;
}

export interface AnimeAdminOverview {
  config: AnimePageConfig;
  resolvedUsername: string;
  tokenConfigured: boolean;
  tokenHint: string;
  syncMeta: AnimeSyncMetaDto;
  items: AnimeAdminItemDto[];
}
