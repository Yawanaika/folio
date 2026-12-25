import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { externalLink, siteSetting } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { NAV_TAB_ICONS, type NavTabIcon } from "@/server/modules/settings/contracts";
import {
  DEFAULT_EXTERNAL_LINKS_MENU_CONFIG,
  externalLinksMenuConfigSchema,
  type CreateExternalLinkInput,
  type ExternalLinkDto,
  type ExternalLinksMenuConfig,
  type PublicExternalLinksView,
  type UpdateExternalLinkInput,
} from "./contracts";

const MENU_CONFIG_KEY = "external_links.menu";
const ICON_SET = new Set<string>(NAV_TAB_ICONS);

function safeIcon(value: string): NavTabIcon {
  return ICON_SET.has(value) ? (value as NavTabIcon) : "link";
}

function toDto(row: typeof externalLink.$inferSelect): ExternalLinkDto {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    description: row.description,
    icon: safeIcon(row.icon),
    groupName: row.groupName,
    openInNewTab: row.openInNewTab,
    sortOrder: row.sortOrder,
    isVisible: row.isVisible,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createExternalLinksService(db: AppDatabase) {
  return {
    getMenuConfig(): ExternalLinksMenuConfig {
      const row = db
        .select()
        .from(siteSetting)
        .where(eq(siteSetting.key, MENU_CONFIG_KEY))
        .get();
      if (!row) return DEFAULT_EXTERNAL_LINKS_MENU_CONFIG;
      const parsed = externalLinksMenuConfigSchema.safeParse(row.valueJson);
      return parsed.success ? parsed.data : DEFAULT_EXTERNAL_LINKS_MENU_CONFIG;
    },

    saveMenuConfig(input: ExternalLinksMenuConfig): ExternalLinksMenuConfig {
      const parsed = externalLinksMenuConfigSchema.parse(input);
      const now = new Date();
      db.insert(siteSetting)
        .values({ key: MENU_CONFIG_KEY, valueJson: parsed, updatedAt: now })
        .onConflictDoUpdate({
          target: siteSetting.key,
          set: { valueJson: parsed, updatedAt: now },
        })
        .run();
      invalidateDbCache(db, ["externalLinks", "settings"]);
      return parsed;
    },

    listAdmin(): ExternalLinkDto[] {
      return db
        .select()
        .from(externalLink)
        .orderBy(asc(externalLink.sortOrder), desc(externalLink.id))
        .all()
        .map(toDto);
    },

    listPublic(): ExternalLinkDto[] {
      return getDbCache(db).getOrCompute(
        ["externalLinks"],
        "externalLinks:public",
        () =>
          db
            .select()
            .from(externalLink)
            .where(eq(externalLink.isVisible, true))
            .orderBy(asc(externalLink.sortOrder), asc(externalLink.id))
            .all()
            .map(toDto),
      );
    },

    getPublicMenu(): PublicExternalLinksView {
      return getDbCache(db).getOrCompute(
        ["externalLinks", "settings"],
        "externalLinks:publicMenu",
        () => ({
          config: this.getMenuConfig(),
          items: this.listPublic(),
        }),
      );
    },

    create(input: CreateExternalLinkInput): ExternalLinkDto {
      const now = new Date();
      const created = db
        .insert(externalLink)
        .values({
          title: input.title,
          url: input.url,
          description: input.description,
          icon: input.icon,
          groupName: input.groupName,
          openInNewTab: input.openInNewTab,
          sortOrder: input.sortOrder,
          isVisible: input.isVisible,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("创建外链失败");
      invalidateDbCache(db, ["externalLinks"]);
      return toDto(created);
    },

    update(id: number, input: UpdateExternalLinkInput): ExternalLinkDto {
      const existing = db
        .select()
        .from(externalLink)
        .where(eq(externalLink.id, id))
        .get();
      if (!existing) throw errors.notFound("外链不存在");

      const updated = db
        .update(externalLink)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.url !== undefined ? { url: input.url } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.icon !== undefined ? { icon: input.icon } : {}),
          ...(input.groupName !== undefined
            ? { groupName: input.groupName }
            : {}),
          ...(input.openInNewTab !== undefined
            ? { openInNewTab: input.openInNewTab }
            : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          ...(input.isVisible !== undefined
            ? { isVisible: input.isVisible }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(externalLink.id, id))
        .returning()
        .get();
      if (!updated) throw errors.internal("更新外链失败");
      invalidateDbCache(db, ["externalLinks"]);
      return toDto(updated);
    },

    delete(id: number): void {
      const existing = db
        .select({ id: externalLink.id })
        .from(externalLink)
        .where(eq(externalLink.id, id))
        .get();
      if (!existing) throw errors.notFound("外链不存在");
      db.delete(externalLink).where(eq(externalLink.id, id)).run();
      invalidateDbCache(db, ["externalLinks"]);
    },
  };
}
