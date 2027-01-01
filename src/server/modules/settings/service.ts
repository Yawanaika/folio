import "server-only";
import { asc, notLike } from "drizzle-orm";
import { isSafeInternalOrHttpUrl } from "@/lib/safe-url";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { siteSetting } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import {
  DEFAULT_HOME_HERO,
  DEFAULT_NAV_TABS,
  DEFAULT_TWITTER_CARD,
  homeHeroSchema,
  isLegacyDefaultNavTabs,
  navTabsSchema,
  normalizeTwitterHandle,
  resolveNavTabGroup,
  twitterCardSchema,
  type HomeHeroConfig,
  type NavTabItem,
  type PublicSiteSettings,
  type SiteSettingItem,
  type TwitterCardType,
  type UpsertSettingsInput,
} from "./contracts";

const CORE_KEYS = new Set([
  "site.title",
  "site.tabTitle",
  "site.favicon",
  "site.ogImage",
  "site.twitterCard",
  "site.twitterHandle",
  "site.subtitle",
  "site.author",
  "site.language",
  "site.navTabs",
  "site.hero",
]);

const MODULE_OWNED_KEYS = new Set([
  "comment.moderation",
  "site.games",
  "site.now",
  "site.anime",
  "music.config",
  "external_links.menu",
]);

function isReservedSettingKey(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith("private.") || MODULE_OWNED_KEYS.has(lower);
}

function normalizeSiteAssetUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://")
  ) {
    return trimmed.slice(0, 2048);
  }
  return "";
}

function parseTwitterCard(value: unknown): TwitterCardType {
  const parsed = twitterCardSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_TWITTER_CARD;
}

function parseNavTabs(value: unknown): NavTabItem[] {
  if (isLegacyDefaultNavTabs(value)) {
    return DEFAULT_NAV_TABS;
  }
  const parsed = navTabsSchema.safeParse(value);
  if (parsed.success && parsed.data.length > 0) {
    return parsed.data.map((item) => ({
      ...item,
      group: resolveNavTabGroup(item),
    }));
  }
  return DEFAULT_NAV_TABS;
}

function parseHomeHero(value: unknown): HomeHeroConfig {
  const parsed = homeHeroSchema.safeParse(value);
  if (parsed.success) {
    return parsed.data;
  }
  return DEFAULT_HOME_HERO;
}

export function createSettingsService(db: AppDatabase) {
  return {
    listAll(): SiteSettingItem[] {
      return db
        .select()
        .from(siteSetting)
        .where(notLike(siteSetting.key, "private.%"))
        .orderBy(asc(siteSetting.key))
        .all()
        .filter((row) => !isReservedSettingKey(row.key))
        .map((row) => ({
          key: row.key,
          value: row.valueJson,
          updatedAt: row.updatedAt.toISOString(),
        }));
    },

    getPublic(): PublicSiteSettings {
      return getDbCache(db).getOrCompute(
        ["settings", "media"],
        "settings:public",
        () => {
          const rows = db
            .select()
            .from(siteSetting)
            .where(notLike(siteSetting.key, "private.%"))
            .all();
          const map = new Map<string, unknown>();
          for (const row of rows) {
            map.set(row.key, row.valueJson);
          }

          const str = (key: string, fallback: string) => {
            const val = map.get(key);
            return typeof val === "string" && val.trim() ? val.trim() : fallback;
          };

          const rewriteMedia = createSiteMediaRewriter(db).rewrite;
          const title = str("site.title", "Folio");
          const tabTitle = str("site.tabTitle", title);
          const favicon = rewriteMedia(
            normalizeSiteAssetUrl(map.get("site.favicon")),
          );
          const ogImage = rewriteMedia(
            normalizeSiteAssetUrl(map.get("site.ogImage")),
          );
          const twitterCard = parseTwitterCard(map.get("site.twitterCard"));
          const twitterHandle = normalizeTwitterHandle(
            map.get("site.twitterHandle"),
          );
          const navTabs = parseNavTabs(map.get("site.navTabs"));
          const rawHero = parseHomeHero(map.get("site.hero"));
          const hero: HomeHeroConfig = {
            ...rawHero,
            avatar: rawHero.avatar ? rewriteMedia(rawHero.avatar) : "",
            socials: rawHero.socials.map((item) => ({
              ...item,
              qrImage: item.qrImage ? rewriteMedia(item.qrImage) : "",
            })),
          };

          const extra: Record<string, unknown> = {};
          for (const [k, v] of map.entries()) {
            if (!CORE_KEYS.has(k) && !isReservedSettingKey(k)) {
              extra[k] = v;
            }
          }

          return {
            title,
            tabTitle,
            favicon,
            ogImage,
            twitterCard,
            twitterHandle,
            subtitle: str(
              "site.subtitle",
              "A minimal, fast personal blog and digital garden.",
            ),
            author: str("site.author", "Owner"),
            language: str("site.language", "zh-CN"),
            navTabs,
            hero,
            extra,
          };
        },
      );
    },

    upsertMany(input: UpsertSettingsInput): SiteSettingItem[] {
      const validatedEntries: Array<[string, unknown]> = [];
      for (const [key, value] of Object.entries(input.settings)) {
        if (isReservedSettingKey(key)) {
          throw errors.validation("系统内部配置键不可通过通用设置接口修改");
        }
        if (key === "site.navTabs") {
          const parsed = navTabsSchema.safeParse(value);
          if (!parsed.success) {
            throw errors.validation(
              parsed.error.issues[0]?.message ?? "导航 Tab 配置格式无效",
            );
          }
          validatedEntries.push([
            key,
            parsed.data.map((item) => ({
              ...item,
              group: resolveNavTabGroup(item),
            })),
          ]);
          continue;
        }
        if (key === "site.hero") {
          const parsed = homeHeroSchema.safeParse(value);
          if (!parsed.success) {
            throw errors.validation(
              parsed.error.issues[0]?.message ?? "首页个人名片配置格式无效",
            );
          }
          validatedEntries.push([key, parsed.data]);
          continue;
        }
        if (key === "site.favicon" || key === "site.ogImage") {
          const label = key === "site.favicon" ? "网站图标" : "默认分享封面图";
          if (typeof value !== "string") {
            throw errors.validation(`${label}地址必须是字符串`);
          }
          const trimmed = value.trim();
          if (trimmed && !isSafeInternalOrHttpUrl(trimmed)) {
            throw errors.validation(
              `${label}地址必须以 / 或 http(s):// 开头`,
            );
          }
          validatedEntries.push([key, trimmed.slice(0, 2048)]);
          continue;
        }
        if (key === "site.twitterCard") {
          const parsed = twitterCardSchema.safeParse(value);
          if (!parsed.success) {
            throw errors.validation(
              "X (Twitter) 卡片类型仅支持 summary_large_image 或 summary",
            );
          }
          validatedEntries.push([key, parsed.data]);
          continue;
        }
        if (key === "site.twitterHandle") {
          if (typeof value !== "string") {
            throw errors.validation("X 账号必须是字符串");
          }
          const trimmed = value.trim();
          if (!trimmed) {
            validatedEntries.push([key, ""]);
            continue;
          }
          const normalized = normalizeTwitterHandle(trimmed);
          if (!normalized) {
            throw errors.validation(
              "X 账号格式不正确，请填写如 @username 或 https://x.com/username",
            );
          }
          validatedEntries.push([key, normalized]);
          continue;
        }
        validatedEntries.push([key, value]);
      }

      const now = new Date();
      db.transaction(
        (tx) => {
          for (const [key, value] of validatedEntries) {
            tx.insert(siteSetting)
              .values({ key, valueJson: value, updatedAt: now })
              .onConflictDoUpdate({
                target: siteSetting.key,
                set: { valueJson: value, updatedAt: now },
              })
              .run();
          }
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["settings", "externalLinks"]);
      return this.listAll();
    },
  };
}
