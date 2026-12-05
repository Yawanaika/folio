import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { category, tag } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import type {
  CategoryDto,
  CreateCategoryInput,
  CreateTagInput,
  TagDto,
  UpdateCategoryInput,
  UpdateTagInput,
} from "./contracts";

function isUniqueConstraintError(error: unknown): boolean {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  return code === "SQLITE_CONSTRAINT_UNIQUE" || code === "SQLITE_CONSTRAINT";
}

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
      return db
        .select()
        .from(category)
        .orderBy(asc(category.sortOrder), asc(category.id))
        .all()
        .map(toCategoryDto);
    },

    getCategoryBySlug(slug: string): CategoryDto | null {
      const row = db
        .select()
        .from(category)
        .where(eq(category.slug, slug))
        .get();
      return row ? toCategoryDto(row) : null;
    },

    createCategory(input: CreateCategoryInput): CategoryDto {
      try {
        const created = db
          .insert(category)
          .values({
            name: input.name,
            slug: input.slug,
            description: input.description,
            sortOrder: input.sortOrder,
          })
          .returning()
          .get();
        if (!created) throw errors.internal("创建分类失败");
        return toCategoryDto(created);
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw errors.conflict("分类名称或 Slug 已存在");
        }
        throw error;
      }
    },

    updateCategory(id: number, input: UpdateCategoryInput): CategoryDto {
      const existing = db
        .select()
        .from(category)
        .where(eq(category.id, id))
        .get();
      if (!existing) throw errors.notFound("分类不存在");

      try {
        const updated = db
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
        if (!updated) throw errors.notFound("分类不存在");
        return toCategoryDto(updated);
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw errors.conflict("分类名称或 Slug 已存在");
        }
        throw error;
      }
    },

    deleteCategory(id: number): void {
      const result = db.delete(category).where(eq(category.id, id)).run();
      if (result.changes === 0) throw errors.notFound("分类不存在");
    },

    listTags(): TagDto[] {
      return db
        .select()
        .from(tag)
        .orderBy(desc(tag.postCount), asc(tag.name))
        .all()
        .map(toTagDto);
    },

    getTagBySlug(slug: string): TagDto | null {
      const row = db.select().from(tag).where(eq(tag.slug, slug)).get();
      return row ? toTagDto(row) : null;
    },

    createTag(input: CreateTagInput): TagDto {
      try {
        const created = db
          .insert(tag)
          .values({
            name: input.name,
            slug: input.slug,
          })
          .returning()
          .get();
        if (!created) throw errors.internal("创建标签失败");
        return toTagDto(created);
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw errors.conflict("标签名称或 Slug 已存在");
        }
        throw error;
      }
    },

    updateTag(id: number, input: UpdateTagInput): TagDto {
      const existing = db.select().from(tag).where(eq(tag.id, id)).get();
      if (!existing) throw errors.notFound("标签不存在");

      try {
        const updated = db
          .update(tag)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
          })
          .where(eq(tag.id, id))
          .returning()
          .get();
        if (!updated) throw errors.notFound("标签不存在");
        return toTagDto(updated);
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw errors.conflict("标签名称或 Slug 已存在");
        }
        throw error;
      }
    },

    deleteTag(id: number): void {
      const result = db.delete(tag).where(eq(tag.id, id)).run();
      if (result.changes === 0) throw errors.notFound("标签不存在");
    },
  };
}
