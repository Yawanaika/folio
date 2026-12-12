import "server-only";
import { and, count, desc, eq, gte, like } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { memo } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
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
  function toDto(row: typeof memo.$inferSelect): MemoDto {
    const rw = createPublicMediaRewriter(db);
    const images = (Array.isArray(row.imagesJson) ? row.imagesJson : []).map(
      (url) => rw(url),
    );
    const tagList = parseMemoTags(row.tags, row.content);
    return {
      id: row.id,
      content: row.content,
      images,
      tags: row.tags,
      tagList,
      mood: row.mood,
      isPinned: row.isPinned,
      isPublic: row.isPublic,
      likes: row.likes,
      commentCount: row.commentCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function collectPublicTags(): Array<{ name: string; count: number }> {
    const rows = db
      .select({ tags: memo.tags, content: memo.content })
      .from(memo)
      .where(eq(memo.isPublic, true))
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
  }

  return {
    listAdmin(params: { page?: number; size?: number } = {}): MemoListResult {
      const page = Math.max(1, params.page ?? 1);
      const size = Math.min(50, Math.max(1, params.size ?? 20));
      const totalRow = db.select({ total: count() }).from(memo).get();
      const total = totalRow?.total ?? 0;

      const items = db
        .select()
        .from(memo)
        .orderBy(desc(memo.isPinned), desc(memo.createdAt))
        .limit(size)
        .offset((page - 1) * size)
        .all()
        .map(toDto);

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
    } = {}): MemoListResult {
      const page = Math.max(1, params.page ?? 1);
      const size = Math.min(50, Math.max(1, params.size ?? 20));
      const cleanTag = params.tag?.replace(/^#+/, "").trim();
      const tags = collectPublicTags();

      if (cleanTag) {
        const allPublic = db
          .select()
          .from(memo)
          .where(
            and(
              eq(memo.isPublic, true),
              like(memo.tags, `%${cleanTag}%`),
            ),
          )
          .orderBy(desc(memo.isPinned), desc(memo.createdAt))
          .all()
          .map(toDto);

        // Also match inline #tag in content accurately
        const matched = allPublic.filter((m) => m.tagList.includes(cleanTag));
        const fallbackAll =
          matched.length > 0
            ? matched
            : db
                .select()
                .from(memo)
                .where(eq(memo.isPublic, true))
                .orderBy(desc(memo.isPinned), desc(memo.createdAt))
                .all()
                .map(toDto)
                .filter((m) => m.tagList.includes(cleanTag));

        const total = fallbackAll.length;
        const sliced = fallbackAll.slice((page - 1) * size, page * size);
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
        .map(toDto);

      return {
        items,
        total,
        page,
        size,
        totalPages: Math.max(1, Math.ceil(total / size)),
        tags,
      };
    },

    getById(id: number): MemoDto | null {
      const row = db.select().from(memo).where(eq(memo.id, id)).get();
      return row ? toDto(row) : null;
    },

    create(input: CreateMemoInput): MemoDto {
      const now = new Date();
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
          likes: 0,
          commentCount: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("发布碎碎念失败");
      return toDto(created);
    },

    update(id: number, input: UpdateMemoInput): MemoDto {
      const existing = db.select().from(memo).where(eq(memo.id, id)).get();
      if (!existing) throw errors.notFound("碎碎念不存在");

      const nextContent = input.content ?? existing.content;
      const nextTags =
        input.tags !== undefined || input.content !== undefined
          ? parseMemoTags(input.tags ?? existing.tags, nextContent).join(", ")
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
          updatedAt: new Date(),
        })
        .where(eq(memo.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("碎碎念不存在");
      return toDto(updated);
    },

    delete(id: number): void {
      const res = db.delete(memo).where(eq(memo.id, id)).run();
      if (res.changes === 0) throw errors.notFound("碎碎念不存在");
    },

    listPublicActivityTimestamps(since: Date): Date[] {
      const rows = db
        .select({ createdAt: memo.createdAt })
        .from(memo)
        .where(and(eq(memo.isPublic, true), gte(memo.createdAt, since)))
        .all();
      return rows.map((row) => row.createdAt);
    },
  };
}
