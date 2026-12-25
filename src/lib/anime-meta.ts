export const ANIME_MEDIA_TYPES = ["anime", "book", "real"] as const;
export type AnimeMediaType = (typeof ANIME_MEDIA_TYPES)[number];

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

export const ANIME_VIEW_TABS = [
  "all",
  "watching",
  "watched",
  "wish",
  "on_hold",
  "dropped",
] as const;
export type AnimeViewTab = (typeof ANIME_VIEW_TABS)[number];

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
