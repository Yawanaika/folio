import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { isSqliteUniqueError } from "@/server/db/errors";
import { category, tag } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPostsService } from "@/server/modules/posts/service";
import type {
  CategoryDto,
  CreateCategoryInput,
  CreateTagInput,
  TagDto,
  UpdateCategoryInput,
  UpdateTagInput,
} from "./contracts";

function toCategoryDto(row: typeof category.$inferSelect): CategoryDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    sortOrder: row.sortOrder,
    postCount: row.postCount,
    createdAt: row.createdAt.toISOString(),
  };
}

function toTagDto(row: typeof tag.$inferSelect): TagDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    postCount: row.postCount,
    createdAt: row.createdAt.toISOString(),
  };
}

export function createTaxonomyService(db: AppDatabase) {
  return {
    listCategories(): CategoryDto[] {
      createPostsService(db).publishDueScheduledPosts();
      return getDbCache(db).getOrCompute(
        ["taxonomy", "posts"],
        "taxonomy:categories",
        () =>
          db
            .select()
            .from(category)
            .orderBy(asc(category.sortOrder), asc(category.id))
            .all()
            .map(toCategoryDto),
      );
    },

    getCategoryBySlug(slug: string): CategoryDto | null {
      createPostsService(db).publishDueScheduledPosts();
      return getDbCache(db).getOrCompute(
        ["taxonomy", "posts"],
        `taxonomy:cat:${slug}`,
        () => {
          const row = db
            .select()
            .from(category)
            .where(eq(category.slug, slug))
            .get();
          return row ? toCategoryDto(row) : null;
        },
      );
    },

    createCategory(input: CreateCategoryInput): CategoryDto {
      let created: typeof category.$inferSelect | undefined;
      try {
        created = db
          .insert(category)
          .values({
            name: input.name,
            slug: input.slug,
            description: input.description,
            sortOrder: input.sortOrder,
          })
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict("分类名称或 Slug 已存在");
        }
        throw error;
      }
      if (!created) throw errors.internal("创建分类失败");
      invalidateDbCache(db, ["taxonomy", "posts"]);
      return toCategoryDto(created);
    },

    updateCategory(id: number, input: UpdateCategoryInput): CategoryDto {
      const existing = db
        .select()
        .from(category)
        .where(eq(category.id, id))
        .get();
      if (!existing) throw errors.notFound("分类不存在");

      let updated: typeof category.$inferSelect | undefined;
      try {
        updated = db
          .update(category)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(input.description !== undefined
              ? { description: input.description }
              : {}),
            ...(input.sortOrder !== undefined
              ? { sortOrder: input.sortOrder }
              : {}),
          })
          .where(eq(category.id, id))
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict("分类名称或 Slug 已存在");
        }
        throw error;
      }
      if (!updated) throw errors.notFound("分类不存在");
      invalidateDbCache(db, ["taxonomy", "posts"]);
      return toCategoryDto(updated);
    },

    deleteCategory(id: number): void {
      const result = db.delete(category).where(eq(category.id, id)).run();
      if (result.changes === 0) throw errors.notFound("分类不存在");
      invalidateDbCache(db, ["taxonomy", "posts"]);
    },

    listTags(): TagDto[] {
      createPostsService(db).publishDueScheduledPosts();
      return getDbCache(db).getOrCompute(
        ["taxonomy", "posts"],
        "taxonomy:tags",
        () =>
          db
            .select()
            .from(tag)
            .orderBy(desc(tag.postCount), asc(tag.name))
            .all()
            .map(toTagDto),
      );
    },

    getTagBySlug(slug: string): TagDto | null {
      createPostsService(db).publishDueScheduledPosts();
      return getDbCache(db).getOrCompute(
        ["taxonomy", "posts"],
        `taxonomy:tag:${slug}`,
        () => {
          const row = db.select().from(tag).where(eq(tag.slug, slug)).get();
          return row ? toTagDto(row) : null;
        },
      );
    },

    createTag(input: CreateTagInput): TagDto {
      let created: typeof tag.$inferSelect | undefined;
      try {
        created = db
          .insert(tag)
          .values({
            name: input.name,
            slug: input.slug,
          })
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict("标签名称或 Slug 已存在");
        }
        throw error;
      }
      if (!created) throw errors.internal("创建标签失败");
      invalidateDbCache(db, ["taxonomy", "posts"]);
      return toTagDto(created);
    },

    updateTag(id: number, input: UpdateTagInput): TagDto {
      const existing = db.select().from(tag).where(eq(tag.id, id)).get();
      if (!existing) throw errors.notFound("标签不存在");

      let updated: typeof tag.$inferSelect | undefined;
      try {
        updated = db
          .update(tag)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
          })
          .where(eq(tag.id, id))
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict("标签名称或 Slug 已存在");
        }
        throw error;
      }
      if (!updated) throw errors.notFound("标签不存在");
      invalidateDbCache(db, ["taxonomy", "posts"]);
      return toTagDto(updated);
    },

    deleteTag(id: number): void {
      const result = db.delete(tag).where(eq(tag.id, id)).run();
      if (result.changes === 0) throw errors.notFound("标签不存在");
      invalidateDbCache(db, ["taxonomy", "posts"]);
    },
  };
}
