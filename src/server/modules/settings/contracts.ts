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
] as const;

export type NavTabIcon = (typeof NAV_TAB_ICONS)[number];

export const navTabItemSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1, "导航名称不能为空").max(24, "导航名称过长"),
  href: z
    .string()
    .trim()
    .min(1, "导航路径不能为空")
    .max(500)
    .refine(
      (v) => v.startsWith("/") || v.startsWith("https://") || v.startsWith("http://"),
      "路径必须以 / 或 http(s):// 开头",
    ),
  icon: z.enum(NAV_TAB_ICONS).default("none"),
  enabled: z.boolean().default(true),
});

export const navTabsSchema = z.array(navTabItemSchema).max(16);

export type NavTabItem = z.infer<typeof navTabItemSchema>;

export const DEFAULT_NAV_TABS: NavTabItem[] = [
  { id: "posts", label: "文章", href: "/posts", icon: "none", enabled: true },
  { id: "notes", label: "花园", href: "/notes", icon: "none", enabled: true },
  { id: "projects", label: "项目", href: "/projects", icon: "none", enabled: true },
  { id: "photos", label: "照片墙", href: "/photos", icon: "none", enabled: true },
  { id: "music", label: "音乐", href: "/music", icon: "none", enabled: true },
  { id: "friends", label: "友链", href: "/friends", icon: "none", enabled: true },
  { id: "archive", label: "归档", href: "/archive", icon: "none", enabled: true },
  { id: "search", label: "搜索", href: "/search", icon: "none", enabled: true },
  { id: "about", label: "关于", href: "/about", icon: "none", enabled: true },
];

const settingKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    "配置键仅支持字母、数字、点、连字符和下划线",
  );

export const upsertSettingsInput = z.object({
  settings: z
    .record(settingKeySchema, z.unknown())
    .refine((obj) => Object.keys(obj).length > 0, {
      message: "至少提供一项配置",
    }),
});

export type UpsertSettingsInput = z.infer<typeof upsertSettingsInput>;

export interface SiteSettingItem {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface PublicSiteSettings {
  title: string;
  tabTitle: string;
  favicon: string;
  subtitle: string;
  author: string;
  language: string;
  navTabs: NavTabItem[];
  extra: Record<string, unknown>;
}
