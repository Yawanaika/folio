import "server-only";
import { and, asc, count, desc, eq, ne } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { isSqliteUniqueError } from "@/server/db/errors";
import { project } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import {
  PROJECT_STATUSES,
  splitTechStack,
  type CreateProjectInput,
  type ProjectDto,
  type ProjectStatus,
  type UpdateProjectInput,
} from "./contracts";

const STATUS_SET = new Set<string>(PROJECT_STATUSES);

function safeStatus(value: string): ProjectStatus {
  return STATUS_SET.has(value) ? (value as ProjectStatus) : "active";
}

function slugifyTitle(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  if (ascii) return ascii;
  return `project-${Date.now().toString(36)}`;
}

export function createProjectsService(db: AppDatabase) {
  function toDto(
    row: typeof project.$inferSelect,
    rw = createPublicMediaRewriter(db),
  ): ProjectDto {
    return {
      id: row.id,
      title: row.title,
      slug: row.slug,
      tagline: row.tagline,
      description: row.description,
      cover: row.cover ? rw(row.cover) : "",
      repoUrl: row.repoUrl,
      demoUrl: row.demoUrl,
      techStack: row.techStack,
      techTags: splitTechStack(row.techStack),
      status: safeStatus(row.status),
      period: row.period,
      isFeatured: row.isFeatured,
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function resolveUniqueSlug(
    requestedSlug: string,
    title: string,
    excludeId?: number,
  ): string {
    const manual = requestedSlug.trim();
    if (manual) {
      const conflict = db
        .select({ id: project.id })
        .from(project)
        .where(
          excludeId !== undefined
            ? and(eq(project.slug, manual), ne(project.id, excludeId))
            : eq(project.slug, manual),
        )
        .get();
      if (conflict) {
        throw errors.conflict(`项目标识「${manual}」已存在`);
      }
      return manual;
    }

    const base = slugifyTitle(title);
    let candidate = base;
    for (let i = 2; i <= 99; i++) {
      const conflict = db
        .select({ id: project.id })
        .from(project)
        .where(
          excludeId !== undefined
            ? and(eq(project.slug, candidate), ne(project.id, excludeId))
            : eq(project.slug, candidate),
        )
        .get();
      if (!conflict) return candidate;
      candidate = `${base}-${i}`;
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  return {
    listAdmin(): ProjectDto[] {
      const rw = createPublicMediaRewriter(db);
      return db
        .select()
        .from(project)
        .orderBy(
          desc(project.isFeatured),
          asc(project.sortOrder),
          desc(project.id),
        )
        .all()
        .map((row) => toDto(row, rw));
    },

    listPublic(): ProjectDto[] {
      return getDbCache(db).getOrCompute(
        ["projects", "media"],
        "projects:public",
        () => {
          const rw = createSiteMediaRewriter(db).rewrite;
          return db
            .select()
            .from(project)
            .where(eq(project.isVisible, true))
            .orderBy(
              desc(project.isFeatured),
              asc(project.sortOrder),
              desc(project.id),
            )
            .all()
            .map((row) => toDto(row, rw));
        },
      );
    },

    countPublic(): number {
      return getDbCache(db).getOrCompute(
        ["projects"],
        "projects:publicCount",
        () => {
          const row = db
            .select({ total: count() })
            .from(project)
            .where(eq(project.isVisible, true))
            .get();
          return Number(row?.total ?? 0);
        },
      );
    },

    create(input: CreateProjectInput): ProjectDto {
      const now = new Date();
      const slug = resolveUniqueSlug(input.slug, input.title);
      let created: typeof project.$inferSelect | undefined;
      try {
        created = db
          .insert(project)
          .values({
            title: input.title,
            slug,
            tagline: input.tagline,
            description: input.description,
            cover: input.cover,
            repoUrl: input.repoUrl,
            demoUrl: input.demoUrl,
            techStack: input.techStack,
            status: input.status,
            period: input.period,
            isFeatured: input.isFeatured,
            sortOrder: input.sortOrder,
            isVisible: input.isVisible,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict(`项目标识「${slug}」已存在`);
        }
        throw error;
      }
      if (!created) throw errors.internal("创建项目失败");
      invalidateDbCache(db, ["projects"]);
      return toDto(created);
    },

    update(id: number, input: UpdateProjectInput): ProjectDto {
      const existing = db
        .select()
        .from(project)
        .where(eq(project.id, id))
        .get();
      if (!existing) throw errors.notFound("项目不存在");

      let nextSlug: string | undefined;
      if (input.slug !== undefined) {
        const trimmed = input.slug.trim();
        if (trimmed && trimmed !== existing.slug) {
          nextSlug = resolveUniqueSlug(
            trimmed,
            input.title ?? existing.title,
            id,
          );
        }
      }

      let updated: typeof project.$inferSelect | undefined;
      try {
        updated = db
          .update(project)
          .set({
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
            ...(input.tagline !== undefined ? { tagline: input.tagline } : {}),
            ...(input.description !== undefined
              ? { description: input.description }
              : {}),
            ...(input.cover !== undefined ? { cover: input.cover } : {}),
            ...(input.repoUrl !== undefined ? { repoUrl: input.repoUrl } : {}),
            ...(input.demoUrl !== undefined ? { demoUrl: input.demoUrl } : {}),
            ...(input.techStack !== undefined
              ? { techStack: input.techStack }
              : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.period !== undefined ? { period: input.period } : {}),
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
          .where(eq(project.id, id))
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict(`项目标识「${nextSlug ?? existing.slug}」已存在`);
        }
        throw error;
      }
      if (!updated) throw errors.internal("更新项目失败");
      invalidateDbCache(db, ["projects"]);
      return toDto(updated);
    },

    delete(id: number): void {
      const existing = db
        .select({ id: project.id })
        .from(project)
        .where(eq(project.id, id))
        .get();
      if (!existing) throw errors.notFound("项目不存在");
      db.delete(project).where(eq(project.id, id)).run();
      invalidateDbCache(db, ["projects"]);
    },
  };
}
