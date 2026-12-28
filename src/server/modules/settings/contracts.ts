import { z } from "zod";

export const NAV_TAB_ICONS = [
  "none",
  "book",
  "sprout",
  "camera",
  "music",
  "users",
  "archive",
  "search",
  "user",
  "compass",
  "bookmark",
  "spark",
  "globe",
  "code",
  "link",
  "gamepad",
  "tv",
] as const;

export type NavTabIcon = (typeof NAV_TAB_ICONS)[number];

export const NAV_TAB_GROUPS = ["primary", "collection", "footer"] as const;
export type NavTabGroup = (typeof NAV_TAB_GROUPS)[number];

export const NAV_TAB_GROUP_LABELS: Record<NavTabGroup, string> = {
  primary: "顶栏",
  collection: "藏馆",
  footer: "页脚",
};

export const COLLECTION_NAV_LABEL = "藏馆";

export const navTabItemSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1, "导航名称不能为空").max(24, "导航名称过长"),
  href: z
    .string()
    .trim()
    .min(1, "导航路径不能为空")
    .max(500)
    .refine(
      (v) =>
        (v.startsWith("/") && !v.startsWith("//")) ||
        v.startsWith("https://") ||
        v.startsWith("http://"),
      "路径必须以 / 或 http(s):// 开头",
    ),
  icon: z.enum(NAV_TAB_ICONS).default("none"),
  enabled: z.boolean().default(true),
  group: z.enum(NAV_TAB_GROUPS).optional(),
});

export const navTabsSchema = z.array(navTabItemSchema).max(20);

export type NavTabItem = z.infer<typeof navTabItemSchema>;

const optionalHeroUrlSchema = z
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
  }, "图片地址必须以 / 或 http(s):// 开头")
  .default("");

export const HERO_SOCIAL_PLATFORMS = [
  "x",
  "telegram",
  "wechat",
  "github",
  "linuxdo",
  "email",
  "rss",
  "bilibili",
  "xiaohongshu",
  "weibo",
  "jike",
  "youtube",
  "linkedin",
  "website",
] as const;

export type HeroSocialPlatform = (typeof HERO_SOCIAL_PLATFORMS)[number];

export const heroSocialItemSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    platform: z.enum(HERO_SOCIAL_PLATFORMS),
    label: z.string().trim().max(40).default(""),
    url: z.string().trim().max(2048).default(""),
    qrImage: optionalHeroUrlSchema,
    qrNote: z.string().trim().max(120).default(""),
    enabled: z.boolean().default(true),
  })
  .superRefine((item, ctx) => {
    if (!item.url) return;
    if (item.platform === "email") {
      const raw = item.url.replace(/^mailto:/i, "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
        ctx.addIssue({
          code: "custom",
          message: "邮箱格式不正确，请填写如 hello@example.com",
          path: ["url"],
        });
      }
      return;
    }
    if (item.platform === "wechat") {
      return;
    }
    if (item.url.startsWith("/")) return;
    try {
      const parsed = new URL(item.url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        ctx.addIssue({
          code: "custom",
          message: "社交链接必须以 / 或 http(s):// 开头",
          path: ["url"],
        });
      }
    } catch {
      ctx.addIssue({
        code: "custom",
        message: "社交链接必须以 / 或 http(s):// 开头",
        path: ["url"],
      });
    }
  });

export type HeroSocialItem = z.infer<typeof heroSocialItemSchema>;

export const DEFAULT_HERO_SOCIALS: HeroSocialItem[] = [
  {
    id: "x",
    platform: "x",
    label: "X",
    url: "",
    qrImage: "",
    qrNote: "",
    enabled: true,
  },
  {
    id: "telegram",
    platform: "telegram",
    label: "Telegram",
    url: "",
    qrImage: "",
    qrNote: "",
    enabled: true,
  },
  {
    id: "wechat",
    platform: "wechat",
    label: "微信",
    url: "",
    qrImage: "",
    qrNote: "",
    enabled: true,
  },
  {
    id: "github",
    platform: "github",
    label: "GitHub",
    url: "",
    qrImage: "",
    qrNote: "",
    enabled: true,
  },
  {
    id: "linuxdo",
    platform: "linuxdo",
    label: "LinuxDo",
    url: "",
    qrImage: "",
    qrNote: "",
    enabled: true,
  },
  {
    id: "email",
    platform: "email",
    label: "邮箱",
    url: "",
    qrImage: "",
    qrNote: "",
    enabled: true,
  },
  {
    id: "rss",
    platform: "rss",
    label: "RSS 订阅",
    url: "/rss.xml",
    qrImage: "",
    qrNote: "",
    enabled: true,
  },
];

export const HERO_SIGNATURE_STYLES = ["A", "B"] as const;
export type HeroSignatureStyle = (typeof HERO_SIGNATURE_STYLES)[number];

export const HERO_SIGNATURE_ACCENTS = ["dot", "seal", "none"] as const;
export type HeroSignatureAccent = (typeof HERO_SIGNATURE_ACCENTS)[number];

export const heroSignatureSchema = z.object({
  enabled: z.boolean().default(false),
  style: z.enum(HERO_SIGNATURE_STYLES).default("A"),
  accent: z.enum(HERO_SIGNATURE_ACCENTS).default("dot"),
  strokeWidth: z.number().min(1.8).max(4.2).default(2.8),
  heightScale: z.number().min(1.2).max(1.5).default(1.35),
  animate: z.boolean().default(true),
});

export type HeroSignatureConfig = z.infer<typeof heroSignatureSchema>;

export const DEFAULT_HERO_SIGNATURE: HeroSignatureConfig = {
  enabled: false,
  style: "A",
  accent: "dot",
  strokeWidth: 2.8,
  heightScale: 1.35,
  animate: true,
};

export const homeHeroSchema = z
  .object({
    enabled: z.boolean().default(true),
    kicker: z.string().trim().max(60).default("PERSONAL STUDY · 纸感书房"),
    role: z.string().trim().max(80).default(""),
    bio: z.string().trim().max(500).default(""),
    avatar: optionalHeroUrlSchema,
    location: z.string().trim().max(60).default(""),
    status: z.string().trim().max(100).default(""),
    email: z.string().trim().max(120).default(""),
    tags: z.string().trim().max(200).default(""),
    socials: z.array(heroSocialItemSchema).max(16).optional(),
    signature: heroSignatureSchema.optional(),
  })
  .transform((data) => {
    const socials =
      data.socials !== undefined
        ? data.socials
        : DEFAULT_HERO_SOCIALS.map((item) =>
            item.platform === "email" && data.email
              ? { ...item, url: data.email }
              : { ...item },
          );
    return {
      ...data,
      socials,
      signature: data.signature ?? DEFAULT_HERO_SIGNATURE,
    };
  });

export type HomeHeroConfig = z.infer<typeof homeHeroSchema>;

export const DEFAULT_HOME_HERO: HomeHeroConfig = {
  enabled: true,
  kicker: "PERSONAL STUDY · 纸感书房",
  role: "",
  bio: "",
  avatar: "",
  location: "",
  status: "",
  email: "",
  tags: "",
  socials: DEFAULT_HERO_SOCIALS,
  signature: DEFAULT_HERO_SIGNATURE,
};

export const DEFAULT_NAV_TABS: NavTabItem[] = [
  { id: "posts", label: "文章", href: "/posts", icon: "none", enabled: true, group: "primary" },
  { id: "memos", label: "动态", href: "/memos", icon: "none", enabled: true, group: "primary" },
  { id: "projects", label: "项目", href: "/projects", icon: "none", enabled: true, group: "primary" },
  { id: "bookmarks", label: "书签", href: "/bookmarks", icon: "none", enabled: true, group: "collection" },
  { id: "books", label: "书单", href: "/books", icon: "none", enabled: true, group: "collection" },
  { id: "photos", label: "照片墙", href: "/photos", icon: "none", enabled: true, group: "collection" },
  { id: "music", label: "音乐", href: "/music", icon: "none", enabled: true, group: "collection" },
  { id: "games", label: "游戏", href: "/games", icon: "none", enabled: true, group: "collection" },
  { id: "anime", label: "番剧", href: "/anime", icon: "none", enabled: true, group: "collection" },
  { id: "now", label: "此刻", href: "/now", icon: "none", enabled: true, group: "primary" },
  { id: "guestbook", label: "留言板", href: "/guestbook", icon: "none", enabled: true, group: "footer" },
  { id: "friends", label: "友链", href: "/friends", icon: "none", enabled: true, group: "footer" },
  { id: "about", label: "关于", href: "/about", icon: "none", enabled: true, group: "footer" },
  { id: "search", label: "搜索", href: "/search", icon: "none", enabled: true, group: "primary" },
];

export const PRIMARY_NAV_HREFS = new Set([
  "/posts",
  "/memos",
  "/projects",
  "/now",
]);

export const COLLECTION_NAV_HREFS = new Set([
  "/bookmarks",
  "/books",
  "/photos",
  "/music",
  "/games",
  "/anime",
]);

const LEGACY_DEFAULT_NAV_SNAPSHOT: ReadonlyArray<{
  id: string;
  label: string;
  href: string;
  icon: NavTabIcon;
  enabled: boolean;
}> = [
  { id: "posts", label: "文章", href: "/posts", icon: "none", enabled: true },
  { id: "notes", label: "花园", href: "/notes", icon: "none", enabled: true },
  { id: "projects", label: "项目", href: "/projects", icon: "none", enabled: true },
  { id: "memos", label: "碎碎念", href: "/memos", icon: "none", enabled: true },
  { id: "bookmarks", label: "书签", href: "/bookmarks", icon: "none", enabled: true },
  { id: "photos", label: "照片墙", href: "/photos", icon: "none", enabled: true },
  { id: "music", label: "音乐", href: "/music", icon: "none", enabled: true },
  { id: "now", label: "此刻", href: "/now", icon: "none", enabled: true },
  { id: "guestbook", label: "留言板", href: "/guestbook", icon: "none", enabled: true },
  { id: "friends", label: "友链", href: "/friends", icon: "none", enabled: true },
  { id: "archive", label: "归档", href: "/archive", icon: "none", enabled: true },
  { id: "search", label: "搜索", href: "/search", icon: "none", enabled: true },
  { id: "about", label: "关于", href: "/about", icon: "none", enabled: true },
];

const PREVIOUS_DEFAULT_NAV_SNAPSHOT: ReadonlyArray<NavTabItem> = [
  { id: "posts", label: "文章", href: "/posts", icon: "none", enabled: true, group: "primary" },
  { id: "memos", label: "动态", href: "/memos", icon: "none", enabled: true, group: "primary" },
  { id: "projects", label: "项目", href: "/projects", icon: "none", enabled: true, group: "primary" },
  { id: "bookmarks", label: "书签", href: "/bookmarks", icon: "none", enabled: true, group: "collection" },
  { id: "photos", label: "照片墙", href: "/photos", icon: "none", enabled: true, group: "collection" },
  { id: "music", label: "音乐", href: "/music", icon: "none", enabled: true, group: "collection" },
  { id: "now", label: "此刻", href: "/now", icon: "none", enabled: true, group: "primary" },
  { id: "guestbook", label: "留言板", href: "/guestbook", icon: "none", enabled: true, group: "footer" },
  { id: "friends", label: "友链", href: "/friends", icon: "none", enabled: true, group: "footer" },
  { id: "about", label: "关于", href: "/about", icon: "none", enabled: true, group: "footer" },
  { id: "search", label: "搜索", href: "/search", icon: "none", enabled: true, group: "primary" },
];

const PREVIOUS_WITH_GAMES_NAV_SNAPSHOT: ReadonlyArray<NavTabItem> = [
  { id: "posts", label: "文章", href: "/posts", icon: "none", enabled: true, group: "primary" },
  { id: "memos", label: "动态", href: "/memos", icon: "none", enabled: true, group: "primary" },
  { id: "projects", label: "项目", href: "/projects", icon: "none", enabled: true, group: "primary" },
  { id: "bookmarks", label: "书签", href: "/bookmarks", icon: "none", enabled: true, group: "collection" },
  { id: "photos", label: "照片墙", href: "/photos", icon: "none", enabled: true, group: "collection" },
  { id: "music", label: "音乐", href: "/music", icon: "none", enabled: true, group: "collection" },
  { id: "games", label: "游戏", href: "/games", icon: "none", enabled: true, group: "collection" },
  { id: "now", label: "此刻", href: "/now", icon: "none", enabled: true, group: "primary" },
  { id: "guestbook", label: "留言板", href: "/guestbook", icon: "none", enabled: true, group: "footer" },
  { id: "friends", label: "友链", href: "/friends", icon: "none", enabled: true, group: "footer" },
  { id: "about", label: "关于", href: "/about", icon: "none", enabled: true, group: "footer" },
  { id: "search", label: "搜索", href: "/search", icon: "none", enabled: true, group: "primary" },
];

const PREVIOUS_WITH_ANIME_NAV_SNAPSHOT: ReadonlyArray<NavTabItem> = [
  { id: "posts", label: "文章", href: "/posts", icon: "none", enabled: true, group: "primary" },
  { id: "memos", label: "动态", href: "/memos", icon: "none", enabled: true, group: "primary" },
  { id: "projects", label: "项目", href: "/projects", icon: "none", enabled: true, group: "primary" },
  { id: "bookmarks", label: "书签", href: "/bookmarks", icon: "none", enabled: true, group: "collection" },
  { id: "photos", label: "照片墙", href: "/photos", icon: "none", enabled: true, group: "collection" },
  { id: "music", label: "音乐", href: "/music", icon: "none", enabled: true, group: "collection" },
  { id: "games", label: "游戏", href: "/games", icon: "none", enabled: true, group: "collection" },
  { id: "anime", label: "番剧", href: "/anime", icon: "none", enabled: true, group: "collection" },
  { id: "now", label: "此刻", href: "/now", icon: "none", enabled: true, group: "primary" },
  { id: "guestbook", label: "留言板", href: "/guestbook", icon: "none", enabled: true, group: "footer" },
  { id: "friends", label: "友链", href: "/friends", icon: "none", enabled: true, group: "footer" },
  { id: "about", label: "关于", href: "/about", icon: "none", enabled: true, group: "footer" },
  { id: "search", label: "搜索", href: "/search", icon: "none", enabled: true, group: "primary" },
];

export function resolveNavTabGroup(
  tab: Pick<NavTabItem, "href" | "group">,
): NavTabGroup {
  if (tab.group) return tab.group;
  if (PRIMARY_NAV_HREFS.has(tab.href)) return "primary";
  if (COLLECTION_NAV_HREFS.has(tab.href)) return "collection";
  return "footer";
}

/**
 * Detect untouched legacy default navigation snapshots so existing installations
 * seamlessly adopt newly added default tabs (such as /games under 藏馆).
 */
export function isLegacyDefaultNavTabs(raw: unknown): boolean {
  if (!Array.isArray(raw)) {
    return false;
  }
  if (
    raw.length === LEGACY_DEFAULT_NAV_SNAPSHOT.length &&
    raw.every((entry, idx) => {
      if (!entry || typeof entry !== "object") return false;
      const obj = entry as Record<string, unknown>;
      if ("group" in obj && obj.group !== undefined) return false;
      const expected = LEGACY_DEFAULT_NAV_SNAPSHOT[idx]!;
      return (
        obj.id === expected.id &&
        obj.label === expected.label &&
        obj.href === expected.href &&
        (obj.icon === undefined || obj.icon === expected.icon) &&
        (obj.enabled === undefined || obj.enabled === expected.enabled)
      );
    })
  ) {
    return true;
  }
  const matchSnapshot = (snapshot: ReadonlyArray<NavTabItem>) =>
    raw.length === snapshot.length &&
    raw.every((entry, idx) => {
      if (!entry || typeof entry !== "object") return false;
      const obj = entry as Record<string, unknown>;
      const expected = snapshot[idx]!;
      return (
        obj.id === expected.id &&
        obj.label === expected.label &&
        obj.href === expected.href &&
        (obj.icon === undefined || obj.icon === expected.icon) &&
        (obj.enabled === undefined || obj.enabled === expected.enabled) &&
        (obj.group === undefined || obj.group === expected.group)
      );
    });

  return matchSnapshot(PREVIOUS_DEFAULT_NAV_SNAPSHOT) ||
      matchSnapshot(PREVIOUS_WITH_GAMES_NAV_SNAPSHOT) ||
      matchSnapshot(PREVIOUS_WITH_ANIME_NAV_SNAPSHOT);
}

export type SiteHeaderNavItem =
  | { kind: "link"; tab: NavTabItem }
  | { kind: "collection"; label: string; tabs: NavTabItem[] };

export function splitSiteNavTabs(navTabs: NavTabItem[]): {
  headerItems: SiteHeaderNavItem[];
  primaryTabs: NavTabItem[];
  collectionTabs: NavTabItem[];
  footerTabs: NavTabItem[];
  searchTab: NavTabItem | null;
} {
  const enabledTabs = navTabs.filter((tab) => tab.enabled);
  const searchTab =
    enabledTabs.find((t) => t.href === "/search" || t.id === "search") ?? null;
  const rest = enabledTabs.filter((t) => t !== searchTab);

  const primaryTabs: NavTabItem[] = [];
  const collectionTabs: NavTabItem[] = [];
  const footerTabs: NavTabItem[] = [];

  for (const tab of rest) {
    const group = resolveNavTabGroup(tab);
    if (group === "primary") {
      primaryTabs.push(tab);
    } else if (group === "collection") {
      collectionTabs.push(tab);
    } else {
      footerTabs.push(tab);
    }
  }

  const headerItems: SiteHeaderNavItem[] = [];
  let insertedCollection = false;
  for (const tab of rest) {
    const group = resolveNavTabGroup(tab);
    if (group === "primary") {
      headerItems.push({ kind: "link", tab });
    } else if (
      group === "collection" &&
      !insertedCollection &&
      collectionTabs.length > 0
    ) {
      insertedCollection = true;
      headerItems.push({
        kind: "collection",
        label: COLLECTION_NAV_LABEL,
        tabs: collectionTabs,
      });
    }
  }

  return { headerItems, primaryTabs, collectionTabs, footerTabs, searchTab };
}

const settingKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    "配置键仅支持字母、数字、点、连字符和下划线",
  )
  .refine(
    (key) => !key.toLowerCase().startsWith("private."),
    "系统内部配置键不可通过通用设置接口修改",
  );

export const upsertSettingsInput = z.object({
  settings: z
    .record(settingKeySchema, z.unknown())
    .refine((obj) => Object.keys(obj).length > 0, {
      message: "至少提供一项配置",
    }),
});

export type UpsertSettingsInput = z.infer<typeof upsertSettingsInput>;

export const TWITTER_CARD_TYPES = ["summary_large_image", "summary"] as const;
export type TwitterCardType = (typeof TWITTER_CARD_TYPES)[number];
export const DEFAULT_TWITTER_CARD: TwitterCardType = "summary_large_image";

export const twitterCardSchema = z
  .enum(TWITTER_CARD_TYPES)
  .default(DEFAULT_TWITTER_CARD);

export function normalizeTwitterHandle(value: unknown): string {
  if (typeof value !== "string") return "";
  let raw = value.trim();
  if (!raw) return "";
  try {
    if (/^https?:\/\//i.test(raw)) {
      const parsed = new URL(raw);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (host === "x.com" || host === "twitter.com") {
        const segment = parsed.pathname
          .split("/")
          .map((s) => s.trim())
          .filter(Boolean)[0];
        raw = segment ?? "";
      } else {
        return "";
      }
    }
  } catch {
    return "";
  }
  raw = raw.replace(/^@+/, "").trim();
  if (!/^[A-Za-z0-9_]{1,15}$/.test(raw)) return "";
  return `@${raw}`;
}

export interface SiteSettingItem {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface PublicSiteSettings {
  title: string;
  tabTitle: string;
  favicon: string;
  ogImage: string;
  twitterCard: TwitterCardType;
  twitterHandle: string;
  subtitle: string;
  author: string;
  language: string;
  navTabs: NavTabItem[];
  hero: HomeHeroConfig;
  extra: Record<string, unknown>;
}

export const DEFAULT_PUBLIC_SITE_SETTINGS: PublicSiteSettings = {
  title: "Folio",
  tabTitle: "Folio",
  favicon: "",
  ogImage: "",
  twitterCard: DEFAULT_TWITTER_CARD,
  twitterHandle: "",
  subtitle: "A minimal, fast personal blog and digital garden.",
  author: "Owner",
  language: "zh-CN",
  navTabs: DEFAULT_NAV_TABS,
  hero: DEFAULT_HOME_HERO,
  extra: {},
};
