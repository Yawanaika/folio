import { z } from "zod";

export const STEAM_SOURCE_MODES = ["bound", "custom"] as const;
export type SteamSourceMode = (typeof STEAM_SOURCE_MODES)[number];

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

export const GAME_PLATFORM_SUB_PRESETS: Record<GamePlatformGroup, readonly string[]> = {
  pc: ["Steam", "PC 独立端", "Epic", "战网", "WeGame", "macOS"],
  mobile: ["iOS", "Android", "双端手游"],
  console: ["Nintendo Switch", "PS5", "Xbox"],
  handheld: ["Steam Deck", "ROG Ally", "掌机"],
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

export const gameNoteEntrySchema = z.object({
  appId: z.number().int().positive(),
  gameName: z.string().trim().max(160).default(""),
  note: z.string().trim().max(300).default(""),
  badge: z.string().trim().max(30).default(""),
  coverUrl: optionalSafeUrlSchema,
});

export type GameNoteEntry = z.infer<typeof gameNoteEntrySchema>;

export const platformGameEntrySchema = z.object({
  id: z.string().trim().min(1).max(48),
  title: z.string().trim().min(1, "游戏名称不能为空").max(120),
  platformGroup: z.enum(GAME_PLATFORM_GROUPS).default("mobile"),
  platformLabel: z.string().trim().max(40).default("iOS"),
  status: z.enum(PLATFORM_GAME_STATUSES).default("playing"),
  region: z.string().trim().max(40).default(""),
  progress: z.string().trim().max(80).default(""),
  hoursPlayed: z.string().trim().max(32).default(""),
  badges: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
  rating: z.number().int().min(0).max(5).default(0),
  coverUrl: optionalSafeUrlSchema,
  note: z.string().trim().max(320).default(""),
  url: optionalSafeUrlSchema,
  pinned: z.boolean().default(false),
  visible: z.boolean().default(true),
});

export type PlatformGameEntry = z.infer<typeof platformGameEntrySchema>;

/**
 * Legacy v1 custom game shape (pre-multi-platform redesign), migrated cleanly
 * into `PlatformGameEntry` when reading existing `site.games` records.
 */
const legacyCustomGameSchema = z.object({
  id: z.string().trim().min(1).max(48),
  title: z.string().trim().min(1).max(120),
  platform: z.string().trim().max(40).default("其他"),
  status: z.enum(["playing", "completed", "backlog", "wishlist"]).default("playing"),
  coverUrl: optionalSafeUrlSchema,
  hoursPlayed: z.string().trim().max(32).default(""),
  note: z.string().trim().max(300).default(""),
  url: optionalSafeUrlSchema,
});

function inferPlatformGroup(label: string): GamePlatformGroup {
  const lower = label.toLowerCase();
  if (
    lower.includes("ios") ||
    lower.includes("android") ||
    lower.includes("手机") ||
    lower.includes("手游")
  ) {
    return "mobile";
  }
  if (
    lower.includes("switch") ||
    lower.includes("ps") ||
    lower.includes("xbox") ||
    lower.includes("主机")
  ) {
    return "console";
  }
  if (lower.includes("deck") || lower.includes("掌机") || lower.includes("ally")) {
    return "handheld";
  }
  return "pc";
}

export const gamesPageConfigSchema = z
  .object({
    title: z.string().trim().min(1, "页面标题不能为空").max(60).default("游戏"),
    subtitle: z
      .string()
      .trim()
      .max(240)
      .default("横跨 PC Steam、手机端与主机掌机的个人游玩动态与藏馆档案。"),
    defaultPlatformTab: z.enum(GAME_VIEW_TABS).default("all"),
    steamEnabled: z.boolean().default(true),
    steamSource: z.enum(STEAM_SOURCE_MODES).default("bound"),
    customSteamId: z.string().trim().max(160).default("yawanaika"),
    autoSync: z.boolean().default(true),
    cacheTtlMinutes: z.number().int().min(5).max(1440).default(30),
    recentGamesLimit: z.number().int().min(1).max(12).default(6),
    showAchievements: z.boolean().default(true),
    showBadges: z.boolean().default(true),
    gameNotes: z.array(gameNoteEntrySchema).max(50).default([]),
    games: z.array(platformGameEntrySchema).max(100).optional(),
    customGames: z.array(legacyCustomGameSchema).max(50).optional(),
    updatedAt: z.string().optional(),
  })
  .transform((data) => {
    const games: PlatformGameEntry[] =
      data.games !== undefined
        ? data.games
        : (data.customGames ?? []).map((item) => ({
            id: item.id,
            title: item.title,
            platformGroup: inferPlatformGroup(item.platform),
            platformLabel: item.platform || "其他",
            status: item.status,
            region: "",
            progress: "",
            hoursPlayed: item.hoursPlayed,
            badges: [],
            rating: 0,
            coverUrl: item.coverUrl,
            note: item.note,
            url: item.url,
            pinned: false,
            visible: true,
          }));
    return {
      title: data.title,
      subtitle: data.subtitle,
      defaultPlatformTab: data.defaultPlatformTab,
      steamEnabled: data.steamEnabled,
      steamSource: data.steamSource,
      customSteamId: data.customSteamId,
      autoSync: data.autoSync,
      cacheTtlMinutes: data.cacheTtlMinutes,
      recentGamesLimit: data.recentGamesLimit,
      showAchievements: data.showAchievements,
      showBadges: data.showBadges,
      gameNotes: data.gameNotes,
      games,
      updatedAt: data.updatedAt ?? "",
    };
  });

export type GamesPageConfig = z.output<typeof gamesPageConfigSchema>;
export type GamesPageConfigInput = z.input<typeof gamesPageConfigSchema>;

export const DEFAULT_GAMES_PAGE_CONFIG: GamesPageConfig = {
  title: "游戏",
  subtitle: "横跨 PC Steam、手机端与主机掌机的个人游玩动态与藏馆档案。",
  defaultPlatformTab: "all",
  steamEnabled: true,
  steamSource: "bound",
  customSteamId: "yawanaika",
  autoSync: true,
  cacheTtlMinutes: 30,
  recentGamesLimit: 6,
  showAchievements: true,
  showBadges: true,
  gameNotes: [],
  games: [],
  updatedAt: "",
};

export const steamOnlineStateSchema = z.enum([
  "in-game",
  "online",
  "away",
  "offline",
]);
export type SteamOnlineState = z.infer<typeof steamOnlineStateSchema>;

export const steamProfileSchema = z.object({
  steamId64: z.string(),
  vanityId: z.string().default(""),
  personaName: z.string(),
  avatar: z.string().default(""),
  profileUrl: z.string().default(""),
  personaState: z.number().int().min(0).max(6).default(0),
  onlineState: steamOnlineStateSchema.default("offline"),
  statusLabel: z.string().default("离线"),
  currentGameName: z.string().default(""),
  currentGameId: z.number().int().positive().nullable().default(null),
  steamLevel: z.number().int().nonnegative().nullable().default(null),
  playerXp: z.number().int().nonnegative().nullable().default(null),
  badgesCount: z.number().int().nonnegative().default(0),
  countryCode: z.string().default(""),
  memberSince: z.string().nullable().default(null),
  lastLogoffAt: z.string().nullable().default(null),
});

export type SteamProfileDto = z.infer<typeof steamProfileSchema>;

export const steamGameBadgeSchema = z.object({
  badgeId: z.number().int().nonnegative(),
  appId: z.number().int().positive(),
  name: z.string().default(""),
  iconUrl: z.string().default(""),
  level: z.number().int().nonnegative(),
  xp: z.number().int().nonnegative().default(0),
  isFoil: z.boolean().default(false),
  completionTime: z.string().nullable().default(null),
  unlockedText: z.string().default(""),
  scarcity: z.number().int().nonnegative().default(0),
  badgeUrl: z.string().default(""),
});

export type SteamGameBadgeDto = z.infer<typeof steamGameBadgeSchema>;

export const steamAchievementHighlightSchema = z.object({
  apiName: z.string(),
  name: z.string(),
  description: z.string().default(""),
  iconUrl: z.string().default(""),
  unlockedAt: z.string().nullable().default(null),
});

export const steamAchievementSummarySchema = z.object({
  unlocked: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  percent: z.number().min(0).max(100),
  isPerfect: z.boolean(),
  recentUnlocked: z.array(steamAchievementHighlightSchema).max(6).default([]),
});

export type SteamAchievementSummaryDto = z.infer<
  typeof steamAchievementSummarySchema
>;

export const steamGameItemSchema = z.object({
  appId: z.number().int().positive(),
  name: z.string(),
  playtimeForeverMinutes: z.number().int().nonnegative().default(0),
  playtime2WeeksMinutes: z.number().int().nonnegative().default(0),
  lastPlayedAt: z.string().nullable().default(null),
  iconUrl: z.string().default(""),
  headerUrl: z.string().default(""),
  fallbackHeaderUrl: z.string().default(""),
  storeUrl: z.string().default(""),
  badges: z.array(steamGameBadgeSchema).default([]),
  achievements: steamAchievementSummarySchema.nullable().default(null),
});

export type SteamGameItemDto = z.infer<typeof steamGameItemSchema>;

export const steamSnapshotStatsSchema = z.object({
  totalGames: z.number().int().nonnegative().default(0),
  playedGames: z.number().int().nonnegative().default(0),
  totalPlaytimeMinutes: z.number().int().nonnegative().default(0),
  recent2WeeksMinutes: z.number().int().nonnegative().default(0),
  badgesCount: z.number().int().nonnegative().default(0),
  perfectRecentCount: z.number().int().nonnegative().default(0),
});

export const steamSnapshotSchema = z.object({
  dataSource: z.enum(["web_api", "public_xml"]).default("web_api"),
  profile: steamProfileSchema,
  stats: steamSnapshotStatsSchema,
  recentGames: z.array(steamGameItemSchema).default([]),
  syncedAt: z.string(),
});

export type SteamSnapshotDto = z.infer<typeof steamSnapshotSchema>;

export interface GamesPublicView {
  config: GamesPageConfig;
  steam: SteamSnapshotDto | null;
  steamConfigured: boolean;
  resolvedHandle: string;
}

export interface GamesAdminSteamAccountInfo {
  providerUserId: string;
  username: string;
  displayName: string;
  avatar: string;
  profileUrl: string;
}

export interface GamesAdminOverview {
  config: GamesPageConfig;
  steamApiKeyConfigured: boolean;
  steamLoginEnabled: boolean;
  boundSteamAccount: GamesAdminSteamAccountInfo | null;
  effectiveTarget: string;
  snapshotMeta: {
    status: "ok" | "error" | "never";
    dataSource: "web_api" | "public_xml" | null;
    syncedAt: string | null;
    lastError: string | null;
    personaName: string | null;
    steamId64: string | null;
    steamLevel: number | null;
    totalGames: number;
    recentGamesCount: number;
    badgesCount: number;
    totalPlaytimeMinutes: number;
  };
  recentGameChoices: Array<{
    appId: number;
    name: string;
    playtimeForeverMinutes: number;
    headerUrl: string;
  }>;
}

export interface NormalizedSteamIdentifier {
  kind: "steamid64" | "vanity";
  value: string;
}

/**
 * Parses a SteamID64, custom vanity ID (e.g. `yawanaika`), or Steam Community
 * profile URL (`https://steamcommunity.com/id/yawanaika` / `/profiles/7656...`).
 */
export function normalizeSteamIdentifier(
  raw: string | null | undefined,
): NormalizedSteamIdentifier | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;

  if (/^\d{17}$/.test(trimmed)) {
    return { kind: "steamid64", value: trimmed };
  }

  const profileMatch = trimmed.match(
    /steamcommunity\.com\/profiles\/(\d{17})/i,
  );
  if (profileMatch?.[1]) {
    return { kind: "steamid64", value: profileMatch[1] };
  }

  const vanityUrlMatch = trimmed.match(
    /steamcommunity\.com\/id\/([A-Za-z0-9_-]{2,64})/i,
  );
  if (vanityUrlMatch?.[1]) {
    return { kind: "vanity", value: vanityUrlMatch[1] };
  }

  const cleaned = trimmed.replace(/^@/, "").replace(/^\/+|\/+$/g, "");
  if (/^[A-Za-z0-9_-]{2,64}$/.test(cleaned)) {
    return { kind: "vanity", value: cleaned };
  }

  return null;
}

export function buildSteamHeaderUrl(appId: number): string {
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;
}

export function buildSteamFallbackHeaderUrl(appId: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;
}

export function buildSteamStoreUrl(appId: number): string {
  return `https://store.steampowered.com/app/${appId}`;
}

export function buildSteamBadgeUrl(
  steamId64: string,
  appId: number,
  isFoil = false,
): string {
  const suffix = isFoil ? "?border=1" : "";
  return `https://steamcommunity.com/profiles/${steamId64}/gamecards/${appId}/${suffix}`;
}

export function buildSteamIconUrl(appId: number, iconHash: string): string {
  const hash = iconHash.trim();
  if (!hash) return "";
  if (hash.startsWith("https://") || hash.startsWith("http://")) {
    return hash.replace(/^http:\/\//i, "https://");
  }
  return `https://media.steampowered.com/steamcommunity/public/images/apps/${appId}/${hash}.jpg`;
}
