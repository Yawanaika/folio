import "server-only";
import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { bookmark } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import type {
  BookmarkCategorySummary,
  BookmarkDto,
  CreateBookmarkInput,
  UpdateBookmarkInput,
} from "./contracts";
import { fallbackTitleFromUrl } from "./metadata";

function splitTagList(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,，、;；]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 12);
}

export function createBookmarksService(db: AppDatabase) {
  function toDto(
    row: typeof bookmark.$inferSelect,
    rw = createPublicMediaRewriter(db),
  ): BookmarkDto {
    return {
      id: row.id,
      title: row.title,
      url: row.url,
      description: row.description,
      category: row.category,
      icon: row.icon ? rw(row.icon) : "",
      tags: row.tags,
      tagList: splitTagList(row.tags),
      isFeatured: row.isFeatured,
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  return {
    listAdmin(): BookmarkDto[] {
      const rw = createPublicMediaRewriter(db);
      return db
        .select()
        .from(bookmark)
        .orderBy(
          desc(bookmark.isFeatured),
          asc(bookmark.sortOrder),
          desc(bookmark.createdAt),
        )
        .all()
        .map((row) => toDto(row, rw));
    },

    listPublic(category?: string): BookmarkDto[] {
      const cleanCat = category?.trim() ?? "";
      return getDbCache(db).getOrCompute(
        ["bookmarks", "media"],
        `bookmarks:public:${cleanCat}`,
        () => {
          const whereClause = cleanCat
            ? cleanCat === "未分类"
              ? and(
                  eq(bookmark.isVisible, true),
                  or(eq(bookmark.category, "未分类"), eq(bookmark.category, "")),
                )
              : and(eq(bookmark.isVisible, true), eq(bookmark.category, cleanCat))
            : eq(bookmark.isVisible, true);
          const rw = createSiteMediaRewriter(db).rewrite;
          return db
            .select()
            .from(bookmark)
            .where(whereClause)
            .orderBy(
              desc(bookmark.isFeatured),
              asc(bookmark.sortOrder),
              desc(bookmark.createdAt),
            )
            .all()
            .map((row) => toDto(row, rw));
        },
      );
    },

    listPublicCategories(): BookmarkCategorySummary[] {
      return getDbCache(db).getOrCompute(
        ["bookmarks"],
        "bookmarks:publicCategories",
        () => {
          const rows = db
            .select({
              category: bookmark.category,
              count: sql<number>`count(*)`,
            })
            .from(bookmark)
            .where(eq(bookmark.isVisible, true))
            .groupBy(bookmark.category)
            .orderBy(asc(bookmark.category))
            .all();

          const merged = new Map<string, number>();
          for (const row of rows) {
            const name = row.category.trim() || "未分类";
            merged.set(name, (merged.get(name) ?? 0) + Number(row.count ?? 0));
          }

          return Array.from(merged.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => a.name.localeCompare(b.name));
        },
      );
    },

    getById(id: number): BookmarkDto {
      const existing = db
        .select()
        .from(bookmark)
        .where(eq(bookmark.id, id))
        .get();
      if (!existing) throw errors.notFound("书签不存在");
      return toDto(existing);
    },

    create(input: CreateBookmarkInput): BookmarkDto {
      const now = new Date();
      const title = input.title.trim() || fallbackTitleFromUrl(input.url);
      const created = db
        .insert(bookmark)
        .values({
          title,
          url: input.url,
          description: input.description,
          category: input.category,
          icon: input.icon,
          tags: input.tags,
          isFeatured: input.isFeatured,
          sortOrder: input.sortOrder,
          isVisible: input.isVisible,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("创建书签失败");
      invalidateDbCache(db, ["bookmarks"]);
      return toDto(created);
    },

    update(id: number, input: UpdateBookmarkInput): BookmarkDto {
      const existing = db
        .select()
        .from(bookmark)
        .where(eq(bookmark.id, id))
        .get();
      if (!existing) throw errors.notFound("书签不存在");

      const effectiveUrl = input.url ?? existing.url;
      const resolvedTitle =
        input.title !== undefined
          ? input.title.trim() || fallbackTitleFromUrl(effectiveUrl)
          : undefined;

      const updated = db
        .update(bookmark)
        .set({
          ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
          ...(input.url !== undefined ? { url: input.url } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.icon !== undefined ? { icon: input.icon } : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
          ...(input.isFeatured !== undefined
            ? { isFeatured: input.isFeatured }
            : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          ...(input.isVisible !== undefined
            ? { isVisible: input.isVisible }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(bookmark.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("书签不存在");
      invalidateDbCache(db, ["bookmarks"]);
      return toDto(updated);
    },

    delete(id: number): void {
      const res = db.delete(bookmark).where(eq(bookmark.id, id)).run();
      if (res.changes === 0) throw errors.notFound("书签不存在");
      invalidateDbCache(db, ["bookmarks"]);
    },
  };
}
