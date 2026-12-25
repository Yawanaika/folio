export const GAME_PLATFORM_GROUPS = [
  "pc",
  "mobile",
  "console",
  "handheld",
] as const;
export type GamePlatformGroup = (typeof GAME_PLATFORM_GROUPS)[number];

export const GAME_PLATFORM_GROUP_LABELS: Record<GamePlatformGroup, string> = {
  pc: "PC 端",
  mobile: "手机端",
  console: "主机端",
  handheld: "掌机 / 其他",
};

export const GAME_VIEW_TABS = [
  "all",
  "pc",
  "mobile",
  "console",
  "handheld",
] as const;
export type GameViewTab = (typeof GAME_VIEW_TABS)[number];

export const GAME_VIEW_TAB_LABELS: Record<GameViewTab, string> = {
  all: "全部平台",
  pc: "PC 端",
  mobile: "手机端",
  console: "主机端",
  handheld: "掌机 / 其他",
};

export const PLATFORM_GAME_STATUSES = [
  "playing",
  "daily",
  "completed",
  "platinum",
  "backlog",
  "wishlist",
] as const;
export type PlatformGameStatus = (typeof PLATFORM_GAME_STATUSES)[number];

export const PLATFORM_GAME_STATUS_LABELS: Record<PlatformGameStatus, string> = {
  playing: "正在游玩",
  daily: "日常长草",
  completed: "已通关",
  platinum: "全成就 / 全收集",
  backlog: "搁置 / 待玩",
  wishlist: "心愿单",
};

export function buildSteamBadgeUrl(
  steamId64: string,
  appId: number,
  isFoil = false,
): string {
  const suffix = isFoil ? "?border=1" : "";
  return `https://steamcommunity.com/profiles/${steamId64}/gamecards/${appId}/${suffix}`;
}
