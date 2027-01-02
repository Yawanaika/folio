import "server-only";
import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import {
  hasContentAccess,
  hashContentPasswordSync,
  type ContentAccessContext,
} from "@/server/auth/content-unlock";
import {
  acknowledgeDbWrite,
  getDbCache,
  invalidateDbCache,
} from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { comment, likeRecord, memo, memoTag } from "@/server/db/schema";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import {
  createSiteMediaRewriter,
  redactBlurredUrlsInText,
} from "@/server/modules/media/blur";
import {
  parseManualMemoTags,
  parseMemoTags,
} from "@/server/storage/memo-tags";
import type {
  CreateMemoInput,
  MemoDto,
  MemoListResult,
  UpdateMemoInput,
} from "./contracts";

const MEMO_TAG_BACKFILL_BATCH = 1000;

export function createMemosService(db: AppDatabase) {
  function syncMemoTagsInTx(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    memoId: number,
    rawTags: string,
    content: string,
  ) {
    tx.delete(memoTag).where(eq(memoTag.memoId, memoId)).run();
    const tags = parseMemoTags(rawTags, content);
    for (const tagName of tags) {
      tx.insert(memoTag)
        .values({
          tag: tagName,
          tagLower: tagName.toLowerCase(),
          memoId,
        })
        .onConflictDoNothing()
        .run();
    }
  }

  /**
   * Ensures all `memo` rows (including legacy rows after migration 0017 or
   * direct SQL inserts) are indexed into `memo_tag`. Steady-state cost is zero
   * SQL queries via `cache.memoTagsSynced` (reset on external writes).
   * Respects `SITE_READ_ONLY` by returning `false` without mutating the DB.
   */
  function ensureMemoTagsIndexed(): boolean {
    const cache = getDbCache(db);
    cache.syncExternalWrites();
    if (cache.memoTagsSynced) return true;

    const pending = db
      .select({ id: memo.id })
      .from(memo)
      .where(eq(memo.tagsIndexed, false))
      .limit(1)
      .get();
    if (!pending) {
      cache.memoTagsSynced = true;
      return true;
    }

    if (env.SITE_READ_ONLY) {
      return false;
    }

    while (true) {
      const processed = db.transaction(
        (tx) => {
          const batch = tx
            .select({
              id: memo.id,
              tags: memo.tags,
              content: memo.content,
            })
            .from(memo)
            .where(eq(memo.tagsIndexed, false))
            .limit(MEMO_TAG_BACKFILL_BATCH)
            .all();
          if (batch.length === 0) return 0;

          for (const row of batch) {
            syncMemoTagsInTx(tx, row.id, row.tags, row.content);
          }
          tx.update(memo)
            .set({ tagsIndexed: true })
            .where(
              inArray(
                memo.id,
                batch.map((r) => r.id),
              ),
            )
            .run();
          return batch.length;
        },
        { behavior: "immediate" },
      );
      if (processed === 0) break;
    }

    acknowledgeDbWrite(db);
    cache.memoTagsSynced = true;
    return true;
  }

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
    const indexed = ensureMemoTagsIndexed();
    return getDbCache(db).getOrCompute(["memos"], "memos:publicTags", () => {
      if (indexed) {
        const rows = db
          .select({
            name: memoTag.tag,
            count: sql<number>`count(*)`,
          })
          .from(memoTag)
          .innerJoin(memo, eq(memo.id, memoTag.memoId))
          // Unary `+` hints SQLite to stream `memo_tag` PK in `tag` order (avoiding
          // a temp B-tree for GROUP BY) and probe `memo` by integer primary key.
          .where(sql`+${memo.isPublic} = 1 AND +${memo.visibility} = 'public'`)
          .groupBy(memoTag.tag)
          .orderBy(desc(sql`count(*)`), asc(memoTag.tag))
          .all();
        return rows
          .map((row) => ({ name: row.name, count: Number(row.count) }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      }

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
        .orderBy(desc(memo.isPinned), desc(memo.createdAt), desc(memo.id))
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
      const indexed = cleanTag || includeTags ? ensureMemoTagsIndexed() : true;

      return getDbCache(db).getOrCompute(
        ["memos", "media"],
        cacheKey,
        () => {
          const tags = includeTags ? collectPublicTags() : [];
          const rw = createSiteMediaRewriter(db).rewrite;

          if (cleanTag) {
            if (indexed) {
              const tagFilterCondition = and(
                sql`${memo.id} IN (SELECT "memo_id" FROM "memo_tag" WHERE "tag" = ${cleanTag})`,
                eq(memo.isPublic, true),
                eq(memo.visibility, "public"),
              );
              const totalRow = db
                .select({ total: count() })
                .from(memo)
                .where(tagFilterCondition)
                .get();
              const total = Number(totalRow?.total ?? 0);
              const offset = (page - 1) * size;
              const rows =
                total === 0 || offset >= total
                  ? []
                  : db
                      .select()
                      .from(memo)
                      .where(tagFilterCondition)
                      .orderBy(
                        desc(memo.isPinned),
                        desc(memo.createdAt),
                        desc(memo.id),
                      )
                      .limit(size)
                      .offset(offset)
                      .all();
              return {
                items: rows.map((row) =>
                  toDto(row, rw, { redactBlurredText: true }),
                ),
                total,
                page,
                size,
                totalPages: Math.max(1, Math.ceil(total / size)),
                tags,
              };
            }

            // Read-only fallback when unindexed rows exist
            const matchedRows = db
              .select()
              .from(memo)
              .where(
                and(eq(memo.isPublic, true), eq(memo.visibility, "public")),
              )
              .orderBy(desc(memo.isPinned), desc(memo.createdAt), desc(memo.id))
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
            .orderBy(desc(memo.isPinned), desc(memo.createdAt), desc(memo.id))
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
      const indexed = cleanTag ? ensureMemoTagsIndexed() : true;
      return getDbCache(db).getOrCompute(
        ["memos", "media"],
        `memos:feeds:${safeLimit}:${cleanTag}`,
        () => {
          const rw = createSiteMediaRewriter(db).rewrite;
          if (cleanTag) {
            if (indexed) {
              const rows = db
                .select()
                .from(memo)
                .where(
                  and(
                    eq(memo.isPublic, true),
                    eq(memo.visibility, "public"),
                    sql`${memo.id} IN (SELECT "memo_id" FROM "memo_tag" WHERE "tag_lower" = ${cleanTag})`,
                  ),
                )
                .orderBy(desc(memo.createdAt), desc(memo.id))
                .limit(safeLimit)
                .all();
              return rows.map((row) =>
                toDto(row, rw, { redactBlurredText: true }),
              );
            }

            // Read-only fallback when unindexed rows exist: filter before limiting
            const allPublic = db
              .select()
              .from(memo)
              .where(
                and(eq(memo.isPublic, true), eq(memo.visibility, "public")),
              )
              .orderBy(desc(memo.createdAt), desc(memo.id))
              .all();
            const matched: typeof allPublic = [];
            for (const row of allPublic) {
              if (
                parseMemoTags(row.tags, row.content).some(
                  (t) => t.toLowerCase() === cleanTag,
                )
              ) {
                matched.push(row);
                if (matched.length >= safeLimit) break;
              }
            }
            return matched.map((row) =>
              toDto(row, rw, { redactBlurredText: true }),
            );
          }

          const rows = db
            .select()
            .from(memo)
            .where(and(eq(memo.isPublic, true), eq(memo.visibility, "public")))
            .orderBy(desc(memo.createdAt), desc(memo.id))
            .limit(safeLimit)
            .all();
          return rows.map((row) => toDto(row, rw, { redactBlurredText: true }));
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
      // Keep manual tags separate from inline #tags extracted from content so
      // removing an inline #tag during later edits does not leave stale tags.
      const manualTags = parseManualMemoTags(input.tags).join(", ");

      const created = db.transaction(
        (tx) => {
          const inserted = tx
            .insert(memo)
            .values({
              content: input.content,
              imagesJson: input.images,
              tags: manualTags,
              mood: input.mood,
              isPinned: input.isPinned,
              isPublic: input.isPublic,
              visibility,
              accessPasswordHash,
              accessHint: input.accessHint ?? "",
              likes: 0,
              commentCount: 0,
              tagsIndexed: true,
              createdAt: now,
              updatedAt: now,
            })
            .returning()
            .get();
          if (!inserted) throw errors.internal("发布碎碎念失败");
          syncMemoTagsInTx(tx, inserted.id, inserted.tags, inserted.content);
          return inserted;
        },
        { behavior: "immediate" },
      );

      invalidateDbCache(db, ["memos"]);
      return toDto(created);
    },

    update(id: number, input: UpdateMemoInput): MemoDto {
      const updated = db.transaction(
        (tx) => {
          const existing = tx
            .select()
            .from(memo)
            .where(eq(memo.id, id))
            .get();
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
              ? parseManualMemoTags(input.tags).join(", ")
              : existing.tags;

          const row = tx
            .update(memo)
            .set({
              ...(input.content !== undefined ? { content: input.content } : {}),
              ...(input.images !== undefined ? { imagesJson: input.images } : {}),
              ...(input.tags !== undefined ? { tags: nextTags } : {}),
              ...(input.mood !== undefined ? { mood: input.mood } : {}),
              ...(input.isPinned !== undefined ? { isPinned: input.isPinned } : {}),
              ...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {}),
              visibility: nextVisibility,
              accessPasswordHash: nextPasswordHash,
              ...(input.accessHint !== undefined
                ? { accessHint: input.accessHint }
                : {}),
              tagsIndexed: true,
              updatedAt: new Date(),
            })
            .where(eq(memo.id, id))
            .returning()
            .get();
          if (!row) throw errors.notFound("碎碎念不存在");

          syncMemoTagsInTx(tx, row.id, row.tags, nextContent);
          return row;
        },
        { behavior: "immediate" },
      );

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
