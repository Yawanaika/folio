import "server-only";
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import {
  hasContentAccess,
  hashContentPasswordSync,
  type ContentAccessContext,
} from "@/server/auth/content-unlock";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { comment, likeRecord, memo } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import {
  createSiteMediaRewriter,
  redactBlurredUrlsInText,
} from "@/server/modules/media/blur";
import type {
  CreateMemoInput,
  MemoDto,
  MemoListResult,
  UpdateMemoInput,
} from "./contracts";

function parseMemoTags(rawTags: string, content: string): string[] {
  const fromField = rawTags
    .split(/[,，、;；\s]+/)
    .map((s) => s.replace(/^#+/, "").trim())
    .filter(Boolean);
  const inlineMatches = [...content.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]{1,24})/gu)].map(
    (m) => m[1]!.trim(),
  );
  return [...new Set([...fromField, ...inlineMatches])].slice(0, 10);
}

export function createMemosService(db: AppDatabase) {
  function toDto(
    row: typeof memo.$inferSelect,
    rw = createPublicMediaRewriter(db),
    options?: { redactBlurredText?: boolean },
  ): MemoDto {
    const images = (Array.isArray(row.imagesJson) ? row.imagesJson : []).map(
      (url) => rw(url),
    );
    const tagList = parseMemoTags(row.tags, row.content);
    const content = options?.redactBlurredText
      ? redactBlurredUrlsInText(row.content, db)
      : row.content;
    return {
      id: row.id,
      content,
      images,
      tags: row.tags,
      tagList,
      mood: row.mood,
      isPinned: row.isPinned,
      isPublic: row.isPublic,
      visibility: row.visibility,
      accessHint: row.accessHint,
      hasPassword: Boolean(row.accessPasswordHash),
      likes: row.likes,
      commentCount: row.commentCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function collectPublicTags(): Array<{ name: string; count: number }> {
    return getDbCache(db).getOrCompute(["memos"], "memos:publicTags", () => {
      const rows = db
        .select({ tags: memo.tags, content: memo.content })
        .from(memo)
        .where(and(eq(memo.isPublic, true), eq(memo.visibility, "public")))
        .all();
      const counts = new Map<string, number>();
      for (const row of rows) {
        for (const tag of parseMemoTags(row.tags, row.content)) {
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
      }
      return Array.from(counts.entries())
        .map(([name, c]) => ({ name, count: c }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    });
  }

  return {
    countAll(): number {
      const row = db.select({ total: count() }).from(memo).get();
      return row?.total ?? 0;
    },

    listAdmin(params: { page?: number; size?: number } = {}): MemoListResult {
      const page = Math.max(1, params.page ?? 1);
      const size = Math.min(50, Math.max(1, params.size ?? 20));
      const totalRow = db.select({ total: count() }).from(memo).get();
      const total = totalRow?.total ?? 0;

      const rw = createPublicMediaRewriter(db);
      const items = db
        .select()
        .from(memo)
        .orderBy(desc(memo.isPinned), desc(memo.createdAt))
        .limit(size)
        .offset((page - 1) * size)
        .all()
        .map((row) => toDto(row, rw));

      return {
        items,
        total,
        page,
        size,
        totalPages: Math.max(1, Math.ceil(total / size)),
        tags: collectPublicTags(),
      };
    },

    listPublic(params: {
      tag?: string;
      page?: number;
      size?: number;
      includeTags?: boolean;
    } = {}): MemoListResult {
      const page = Math.max(1, params.page ?? 1);
      const size = Math.min(50, Math.max(1, params.size ?? 20));
      const cleanTag = params.tag?.replace(/^#+/, "").trim() ?? "";
      const includeTags = params.includeTags !== false;
      const cacheKey = `memos:public:${cleanTag}:${page}:${size}:${includeTags ? 1 : 0}`;

      return getDbCache(db).getOrCompute(
        ["memos", "media"],
        cacheKey,
        () => {
          const tags = includeTags ? collectPublicTags() : [];
          const rw = createSiteMediaRewriter(db).rewrite;

          if (cleanTag) {
            const matchedRows = db
              .select()
              .from(memo)
              .where(
                and(eq(memo.isPublic, true), eq(memo.visibility, "public")),
              )
              .orderBy(desc(memo.isPinned), desc(memo.createdAt))
              .all()
              .filter((row) =>
                parseMemoTags(row.tags, row.content).includes(cleanTag),
              );

            const total = matchedRows.length;
            const sliced = matchedRows
              .slice((page - 1) * size, page * size)
              .map((row) => toDto(row, rw, { redactBlurredText: true }));
            return {
              items: sliced,
              total,
              page,
              size,
              totalPages: Math.max(1, Math.ceil(total / size)),
              tags,
            };
          }

          const totalRow = db
            .select({ total: count() })
            .from(memo)
            .where(eq(memo.isPublic, true))
            .get();
          const total = totalRow?.total ?? 0;

          const items = db
            .select()
            .from(memo)
            .where(eq(memo.isPublic, true))
            .orderBy(desc(memo.isPinned), desc(memo.createdAt))
            .limit(size)
            .offset((page - 1) * size)
            .all()
            .map((row) => toDto(row, rw, { redactBlurredText: true }));

          return {
            items,
            total,
            page,
            size,
            totalPages: Math.max(1, Math.ceil(total / size)),
            tags,
          };
        },
      );
    },

    listPublicForFeeds(limit = 50, tag?: string): MemoDto[] {
      const safeLimit = Math.min(100, Math.max(1, limit));
      const cleanTag = tag?.replace(/^#+/, "").trim().toLowerCase() ?? "";
      return getDbCache(db).getOrCompute(
        ["memos", "media"],
        `memos:feeds:${safeLimit}:${cleanTag}`,
        () => {
          const rw = createSiteMediaRewriter(db).rewrite;
          const rows = db
            .select()
            .from(memo)
            .where(and(eq(memo.isPublic, true), eq(memo.visibility, "public")))
            .orderBy(desc(memo.createdAt), desc(memo.id))
            .limit(cleanTag ? 500 : safeLimit)
            .all();
          const filtered = cleanTag
            ? rows
                .filter((row) =>
                  parseMemoTags(row.tags, row.content).some(
                    (t) => t.toLowerCase() === cleanTag,
                  ),
                )
                .slice(0, safeLimit)
            : rows;
          return filtered.map((row) =>
            toDto(row, rw, { redactBlurredText: true }),
          );
        },
      );
    },

    getPublicById(id: number): MemoDto | null {
      const row = db
        .select()
        .from(memo)
        .where(and(eq(memo.id, id), eq(memo.isPublic, true)))
        .get();
      if (!row) return null;
      const rw = createSiteMediaRewriter(db).rewrite;
      return toDto(row, rw, { redactBlurredText: true });
    },

    getAccessMetaById(id: number): {
      id: number;
      isPublic: boolean;
      visibility: typeof memo.$inferSelect.visibility;
      accessPasswordHash: string;
      accessHint: string;
    } | null {
      const row = db
        .select({
          id: memo.id,
          isPublic: memo.isPublic,
          visibility: memo.visibility,
          accessPasswordHash: memo.accessPasswordHash,
          accessHint: memo.accessHint,
        })
        .from(memo)
        .where(eq(memo.id, id))
        .get();
      return row ?? null;
    },

    getById(id: number): MemoDto | null {
      const row = db.select().from(memo).where(eq(memo.id, id)).get();
      return row ? toDto(row) : null;
    },

    create(input: CreateMemoInput): MemoDto {
      const now = new Date();
      const visibility = input.visibility ?? "public";
      const accessPasswordHash =
        visibility === "password" && input.accessPassword?.trim()
          ? hashContentPasswordSync(input.accessPassword)
          : "";
      if (visibility === "password" && !accessPasswordHash) {
        throw errors.validation("暗号保护模式必须设置访问暗号");
      }
      const normalizedTags = parseMemoTags(input.tags, input.content).join(", ");
      const created = db
        .insert(memo)
        .values({
          content: input.content,
          imagesJson: input.images,
          tags: normalizedTags,
          mood: input.mood,
          isPinned: input.isPinned,
          isPublic: input.isPublic,
          visibility,
          accessPasswordHash,
          accessHint: input.accessHint ?? "",
          likes: 0,
          commentCount: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("发布碎碎念失败");
      invalidateDbCache(db, ["memos"]);
      return toDto(created);
    },

    update(id: number, input: UpdateMemoInput): MemoDto {
      const existing = db.select().from(memo).where(eq(memo.id, id)).get();
      if (!existing) throw errors.notFound("碎碎念不存在");

      const nextVisibility = input.visibility ?? existing.visibility;
      let nextPasswordHash = existing.accessPasswordHash;
      if (input.clearAccessPassword || nextVisibility !== "password") {
        nextPasswordHash = "";
      }
      if (input.accessPassword && input.accessPassword.trim()) {
        nextPasswordHash = hashContentPasswordSync(input.accessPassword);
      }
      if (nextVisibility === "password" && !nextPasswordHash) {
        throw errors.validation("暗号保护模式必须设置访问暗号");
      }

      const nextContent = input.content ?? existing.content;
      const nextTags =
        input.tags !== undefined
          ? parseMemoTags(input.tags, nextContent).join(", ")
          : input.content !== undefined
            ? (() => {
                // Remove old inline #tags that were deleted from content while preserving explicit field tags.
                const oldInline = new Set(parseMemoTags("", existing.content));
                const explicitOnly = existing.tags
                  .split(/[,，、;；\s]+/)
                  .map((s) => s.replace(/^#+/, "").trim())
                  .filter((tag) => Boolean(tag) && !oldInline.has(tag))
                  .join(", ");
                return parseMemoTags(explicitOnly, nextContent).join(", ");
              })()
            : undefined;

      const updated = db
        .update(memo)
        .set({
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.images !== undefined ? { imagesJson: input.images } : {}),
          ...(nextTags !== undefined ? { tags: nextTags } : {}),
          ...(input.mood !== undefined ? { mood: input.mood } : {}),
          ...(input.isPinned !== undefined ? { isPinned: input.isPinned } : {}),
          ...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {}),
          visibility: nextVisibility,
          accessPasswordHash: nextPasswordHash,
          ...(input.accessHint !== undefined
            ? { accessHint: input.accessHint }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(memo.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("碎碎念不存在");
      invalidateDbCache(db, ["memos"]);
      return toDto(updated);
    },

    maskLockedItems(
      items: MemoDto[],
      accessCtx: ContentAccessContext,
    ): MemoDto[] {
      const restrictedIds = items
        .filter((item) => item.visibility && item.visibility !== "public")
        .map((item) => item.id);
      if (restrictedIds.length === 0) return items;

      const hashRows = db
        .select({
          id: memo.id,
          visibility: memo.visibility,
          accessPasswordHash: memo.accessPasswordHash,
        })
        .from(memo)
        .where(inArray(memo.id, restrictedIds))
        .all();
      const map = new Map(hashRows.map((r) => [r.id, r]));

      return items.map((item) => {
        const meta = map.get(item.id);
        if (!meta || meta.visibility === "public") return item;
        const allowed = hasContentAccess({
          targetType: "memo",
          id: item.id,
          visibility: meta.visibility,
          accessPasswordHash: meta.accessPasswordHash,
          context: accessCtx,
        });
        if (allowed) return { ...item, locked: false };
        return {
          ...item,
          content: "",
          images: [],
          tags: "",
          tagList: [],
          mood: "",
          locked: true,
        };
      });
    },

    delete(id: number): void {
      db.transaction(
        (tx) => {
          const res = tx.delete(memo).where(eq(memo.id, id)).run();
          if (res.changes === 0) throw errors.notFound("碎碎念不存在");
          tx.delete(comment)
            .where(
              and(eq(comment.targetType, "memo"), eq(comment.targetId, id)),
            )
            .run();
          tx.delete(likeRecord)
            .where(
              and(
                eq(likeRecord.targetType, "memo"),
                eq(likeRecord.targetId, id),
              ),
            )
            .run();
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["memos", "comments"]);
    },

    listPublicActivityTimestamps(since: Date): Date[] {
      return getDbCache(db).getOrCompute(
        ["memos"],
        `memos:activity:${since.getTime()}`,
        () => {
          const rows = db
            .select({ createdAt: memo.createdAt })
            .from(memo)
            .where(and(eq(memo.isPublic, true), gte(memo.createdAt, since)))
            .all();
          return rows.map((row) => row.createdAt);
        },
      );
    },
  };
}
