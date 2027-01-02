import "server-only";
import crypto from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  acknowledgeDbWrite,
  getDbCache,
  invalidateDbCache,
} from "@/server/cache/runtime-cache";
import { hashContentPasswordSync } from "@/server/auth/content-unlock";
import type { AppDatabase } from "@/server/db/client";
import { escapeLikePattern, isSqliteUniqueError } from "@/server/db/errors";
import { env, getPublicSiteUrl } from "@/server/env";
import {
  category,
  comment,
  likeRecord,
  post,
  postDraft,
  postLink,
  postLinkTarget,
  postRevision,
  postTag,
  redirectRule,
  series,
  tag,
  type PostKind,
} from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import {
  createSiteMediaRewriter,
  redactBlurredUrlsInText,
} from "@/server/modules/media/blur";
import { computeTextMetrics, extractInternalLinks } from "@/server/markdown";
import {
  batchPostsInput,
  postSlugSchema,
  postSnapshotSchema,
  type AdminPostListQuery,
  type BatchPostsInput,
  type BatchPostsResult,
  type CreatePostInput,
  type PaginatedPostsDto,
  type PostCategoryRef,
  type PostDetailDto,
  type PostDraftDto,
  type PostLinkRef,
  type PostRevisionDto,
  type PostSeriesRef,
  type PostSnapshot,
  type PostSummaryDto,
  type PostTagRef,
  type PublicPostListQuery,
  type UpdatePostInput,
} from "./contracts";
import {
  isReservedAutoRedirectSourcePath,
  isReservedStandalonePageSlug,
} from "./reserved-routes";

const AUTO_REDIRECT_NOTE_PREFIX = "文章改名自动重定向（#";

function buildAutoRedirectNote(postId: number): string {
  return `${AUTO_REDIRECT_NOTE_PREFIX}${postId}）`;
}

function assertAllowedPostSlug(kind: PostKind, slug: string): void {
  if (kind === "page" && isReservedStandalonePageSlug(slug)) {
    throw errors.conflict(
      `独立页面 Slug "${slug}" 与系统内置路由冲突，已被保留，请更换其他地址`,
    );
  }
}

function slugifyTagName(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/\+/g, "-plus-")
    .replace(/#/g, "-sharp-")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/^-+|-+$/g, "");
  return normalized || `tag-${Date.now().toString(36)}`;
}

function toLinkRef(row: {
  id: number;
  kind: typeof post.$inferSelect.kind;
  title: string;
  slug: string;
  summary: string;
}): PostLinkRef {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    slug: row.slug,
    summary: row.summary,
  };
}

function buildFallbackPostSlugBase(
  title: string,
  kind: typeof post.$inferSelect.kind,
  now: Date,
): { base: string; appendSuffixByDefault: boolean } {
  const ascii = title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/^-+|-+$/g, "");

  if (ascii.length >= 3 && postSlugSchema.safeParse(ascii).success) {
    return { base: ascii, appendSuffixByDefault: false };
  }

  const stamp = now.toISOString().slice(0, 10).replace(/-/g, "");
  return { base: `${kind}-${stamp}`, appendSuffixByDefault: true };
}

function resolveUniquePostSlug(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  rawSlug: string | undefined,
  title: string,
  kind: typeof post.$inferSelect.kind,
  now: Date,
): string {
  const explicit = rawSlug?.trim();
  if (explicit) {
    assertAllowedPostSlug(kind, explicit);
    return explicit;
  }

  const { base, appendSuffixByDefault } = buildFallbackPostSlugBase(
    title,
    kind,
    now,
  );

  const baseAllowed = !(kind === "page" && isReservedStandalonePageSlug(base));
  if (!appendSuffixByDefault && baseAllowed && postSlugSchema.safeParse(base).success) {
    const taken = tx
      .select({ id: post.id })
      .from(post)
      .where(eq(post.slug, base))
      .get();
    if (!taken) return base;
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = crypto.randomBytes(3).toString("hex");
    const safePrefix =
      base
        .slice(0, 160 - 1 - suffix.length)
        .replace(/^-+|-+$/g, "") || kind;
    const candidate = `${safePrefix}-${suffix}`;
    if (!postSlugSchema.safeParse(candidate).success) continue;
    if (kind === "page" && isReservedStandalonePageSlug(candidate)) continue;
    const taken = tx
      .select({ id: post.id })
      .from(post)
      .where(eq(post.slug, candidate))
      .get();
    if (!taken) return candidate;
  }

  return `${kind}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
}

const POST_SUMMARY_COLUMNS = {
  id: post.id,
  kind: post.kind,
  maturity: post.maturity,
  title: post.title,
  slug: post.slug,
  summary: post.summary,
  cover: post.cover,
  categoryId: post.categoryId,
  seriesId: post.seriesId,
  seriesOrder: post.seriesOrder,
  status: post.status,
  visibility: post.visibility,
  accessPasswordHash: post.accessPasswordHash,
  accessHint: post.accessHint,
  isPinned: post.isPinned,
  views: post.views,
  likes: post.likes,
  wordCount: post.wordCount,
  readingTime: post.readingTime,
  publishedAt: post.publishedAt,
  scheduledAt: post.scheduledAt,
  linksIndexed: post.linksIndexed,
  createdAt: post.createdAt,
  updatedAt: post.updatedAt,
} as const;

type PostSummaryRow = Omit<typeof post.$inferSelect, "content">;

function toPublicPostPath(kind: PostKind, slug: string): string {
  return kind === "note"
    ? `/notes/${slug}`
    : kind === "page"
      ? `/${slug}`
      : `/posts/${slug}`;
}

export function createPostsService(db: AppDatabase) {
  function hydrateSummaries(
    rows: PostSummaryRow[],
    options: { protectBlurred?: boolean; redactRestricted?: boolean } = {},
  ): PostSummaryDto[] {
    if (rows.length === 0) return [];

    const categoryIds = [
      ...new Set(
        rows
          .map((r) => r.categoryId)
          .filter((id): id is number => id !== null),
      ),
    ];
    const seriesIds = [
      ...new Set(
        rows
          .map((r) => r.seriesId)
          .filter((id): id is number => id !== null),
      ),
    ];
    const postIds = rows.map((r) => r.id);

    const categoryMap = new Map<number, PostCategoryRef>();
    if (categoryIds.length > 0) {
      const catRows = db
        .select({ id: category.id, name: category.name, slug: category.slug })
        .from(category)
        .where(inArray(category.id, categoryIds))
        .all();
      for (const c of catRows) categoryMap.set(c.id, c);
    }

    const seriesMap = new Map<number, PostSeriesRef>();
    if (seriesIds.length > 0) {
      const seriesRows = db
        .select({ id: series.id, title: series.title, slug: series.slug })
        .from(series)
        .where(inArray(series.id, seriesIds))
        .all();
      for (const s of seriesRows) seriesMap.set(s.id, s);
    }

    const tagsByPost = new Map<number, PostTagRef[]>();
    const tagJoinRows = db
      .select({
        postId: postTag.postId,
        id: tag.id,
        name: tag.name,
        slug: tag.slug,
      })
      .from(postTag)
      .innerJoin(tag, eq(postTag.tagId, tag.id))
      .where(inArray(postTag.postId, postIds))
      .all();

    for (const row of tagJoinRows) {
      const list = tagsByPost.get(row.postId) ?? [];
      list.push({ id: row.id, name: row.name, slug: row.slug });
      tagsByPost.set(row.postId, list);
    }

    const rewriteMedia = options.protectBlurred
      ? createSiteMediaRewriter(db).rewrite
      : createPublicMediaRewriter(db);

    return rows.map((row) => {
      const redact = Boolean(
        options.redactRestricted && row.visibility !== "public",
      );
      const safeSummary = redact
        ? ""
        : options.protectBlurred
          ? redactBlurredUrlsInText(row.summary, db)
          : row.summary;
      return {
        id: row.id,
        kind: row.kind,
        maturity: row.maturity ?? null,
        title: row.title,
        slug: row.slug,
        summary: safeSummary,
        cover: redact ? "" : row.cover ? rewriteMedia(row.cover) : "",
        category:
          row.categoryId !== null
            ? (categoryMap.get(row.categoryId) ?? null)
            : null,
        series:
          row.seriesId !== null ? (seriesMap.get(row.seriesId) ?? null) : null,
        seriesOrder: row.seriesOrder,
        tags: redact ? [] : (tagsByPost.get(row.id) ?? []),
        status: row.status,
        visibility: row.visibility,
        accessHint: row.accessHint,
        hasPassword: Boolean(row.accessPasswordHash),
        isPinned: row.isPinned,
        views: row.views,
        likes: row.likes,
        wordCount: redact ? 0 : row.wordCount,
        readingTime: redact ? 0 : row.readingTime,
        publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
        scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  function recalculateCategoryCounts(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    categoryIds: Iterable<number | null | undefined>,
  ) {
    const unique = [
      ...new Set(
        [...categoryIds].filter((id): id is number => typeof id === "number"),
      ),
    ];
    for (const catId of unique) {
      const countRow = tx
        .select({ count: sql<number>`count(*)` })
        .from(post)
        .where(
          and(
            eq(post.categoryId, catId),
            eq(post.status, "published"),
            inArray(post.kind, ["post", "note"]),
          ),
        )
        .get();
      tx.update(category)
        .set({ postCount: Number(countRow?.count ?? 0) })
        .where(eq(category.id, catId))
        .run();
    }
  }

  function recalculateTagCounts(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    tagIds: Iterable<number>,
  ) {
    const unique = [...new Set(tagIds)];
    for (const tagId of unique) {
      const countRow = tx
        .select({ count: sql<number>`count(*)` })
        .from(postTag)
        .innerJoin(post, eq(postTag.postId, post.id))
        .where(
          and(
            eq(postTag.tagId, tagId),
            eq(post.status, "published"),
            eq(post.visibility, "public"),
            inArray(post.kind, ["post", "note"]),
          ),
        )
        .get();
      tx.update(tag)
        .set({ postCount: Number(countRow?.count ?? 0) })
        .where(eq(tag.id, tagId))
        .run();
    }
  }

  function fetchLivePostCounters(
    ids: number[],
  ): Map<number, { views: number; likes: number }> {
    if (ids.length === 0) return new Map();
    const rows = db
      .select({ id: post.id, views: post.views, likes: post.likes })
      .from(post)
      .where(inArray(post.id, ids))
      .all();
    return new Map(rows.map((r) => [r.id, { views: r.views, likes: r.likes }]));
  }

  function resolveOrCreateTagIds(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    tagNamesOrSlugs: string[],
  ): number[] {
    const cleaned = [
      ...new Set(tagNamesOrSlugs.map((s) => s.trim()).filter(Boolean)),
    ];
    if (cleaned.length === 0) return [];

    const ids: number[] = [];
    for (const raw of cleaned) {
      const lowerRaw = raw.toLowerCase();
      // Match existing tags by exact (case-insensitive) name or exact slug only,
      // avoiding silent lossy merges (e.g. C / C++ / C#).
      const existing = tx
        .select({ id: tag.id })
        .from(tag)
        .where(
          or(sql`lower(${tag.name}) = ${lowerRaw}`, eq(tag.slug, lowerRaw)),
        )
        .get();

      if (existing) {
        ids.push(existing.id);
      } else {
        let candidateSlug = slugifyTagName(raw);
        if (
          tx
            .select({ id: tag.id })
            .from(tag)
            .where(eq(tag.slug, candidateSlug))
            .get()
        ) {
          const hash = crypto
            .createHash("sha256")
            .update(lowerRaw)
            .digest("hex")
            .slice(0, 6);
          const basePrefix =
            candidateSlug
              .slice(0, Math.max(1, 120 - hash.length - 1))
              .replace(/-+$/g, "") || "tag";
          candidateSlug = `${basePrefix}-${hash}`;
          let attempt = 2;
          while (
            tx
              .select({ id: tag.id })
              .from(tag)
              .where(eq(tag.slug, candidateSlug))
              .get()
          ) {
            const suffix = `-${hash}-${attempt}`;
            const p =
              basePrefix
                .slice(0, Math.max(1, 120 - suffix.length))
                .replace(/-+$/g, "") || "tag";
            candidateSlug = `${p}${suffix}`;
            attempt += 1;
          }
        }

        const created = tx
          .insert(tag)
          .values({ name: raw, slug: candidateSlug })
          .returning({ id: tag.id })
          .get();
        if (created) ids.push(created.id);
      }
    }
    return [...new Set(ids)];
  }

  function syncInternalLinks(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    sourcePostId: number,
    content: string,
  ) {
    tx.delete(postLinkTarget)
      .where(eq(postLinkTarget.sourcePostId, sourcePostId))
      .run();
    tx.delete(postLink).where(eq(postLink.sourcePostId, sourcePostId)).run();
    tx.update(post)
      .set({ linksIndexed: true })
      .where(eq(post.id, sourcePostId))
      .run();

    const targetSlugs = extractInternalLinks(content, {
      siteUrl: getPublicSiteUrl(),
    });
    if (targetSlugs.length === 0) return;

    for (const targetSlug of targetSlugs) {
      tx.insert(postLinkTarget)
        .values({ sourcePostId, targetSlug })
        .onConflictDoNothing()
        .run();
    }

    const targets = tx
      .select({ id: post.id })
      .from(post)
      .where(and(inArray(post.slug, targetSlugs), ne(post.id, sourcePostId)))
      .all();

    for (const target of targets) {
      tx.insert(postLink)
        .values({ sourcePostId, targetPostId: target.id })
        .onConflictDoNothing()
        .run();
    }
  }

  /**
   * Lazily indexes any unindexed posts (e.g. upgraded DB or direct SQL inserts)
   * into `post_link_target` using the partial index `WHERE links_indexed = 0`.
   * Steady-state cost is a single empty partial-index probe (<0.01ms).
   */
  function ensurePostLinkTargetsIndexed(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  ) {
    const siteUrl = getPublicSiteUrl();
    while (true) {
      const batch = tx
        .select({ id: post.id, content: post.content })
        .from(post)
        .where(eq(post.linksIndexed, false))
        .limit(500)
        .all();
      if (batch.length === 0) break;

      for (const row of batch) {
        tx.delete(postLinkTarget)
          .where(eq(postLinkTarget.sourcePostId, row.id))
          .run();
        const slugs = extractInternalLinks(row.content, { siteUrl });
        for (const targetSlug of slugs) {
          tx.insert(postLinkTarget)
            .values({ sourcePostId: row.id, targetSlug })
            .onConflictDoNothing()
            .run();
        }
      }
      tx.update(post)
        .set({ linksIndexed: true })
        .where(
          inArray(
            post.id,
            batch.map((r) => r.id),
          ),
        )
        .run();
    }
  }

  function linkIncomingTargetsToPost(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    targetPostId: number,
    targetSlug: string,
  ) {
    ensurePostLinkTargetsIndexed(tx);
    const sources = tx
      .select({ sourcePostId: postLinkTarget.sourcePostId })
      .from(postLinkTarget)
      .where(
        and(
          eq(postLinkTarget.targetSlug, targetSlug.toLowerCase()),
          ne(postLinkTarget.sourcePostId, targetPostId),
        ),
      )
      .all();
    for (const src of sources) {
      tx.insert(postLink)
        .values({ sourcePostId: src.sourcePostId, targetPostId })
        .onConflictDoNothing()
        .run();
    }
  }

  function clearAutoRedirectForPath(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    sourcePath: string,
  ): boolean {
    const cleared = tx
      .delete(redirectRule)
      .where(
        and(
          eq(redirectRule.sourcePath, sourcePath.toLowerCase()),
          sql`${redirectRule.note} LIKE ${`${AUTO_REDIRECT_NOTE_PREFIX}%`}`,
        ),
      )
      .run();
    return cleared.changes > 0;
  }

  function buildSnapshotFromRow(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    row: typeof post.$inferSelect,
  ): PostSnapshot {
    const tagRows = tx
      .select({ slug: tag.slug })
      .from(postTag)
      .innerJoin(tag, eq(postTag.tagId, tag.id))
      .where(eq(postTag.postId, row.id))
      .all();

    return {
      kind: row.kind,
      maturity: row.maturity ?? null,
      title: row.title,
      slug: row.slug,
      summary: row.summary,
      content: row.content,
      cover: row.cover,
      categoryId: row.categoryId,
      seriesId: row.seriesId,
      seriesOrder: row.seriesOrder,
      tags: tagRows.map((t) => t.slug),
      status: row.status,
      visibility: row.visibility,
      accessHint: row.accessHint,
      isPinned: row.isPinned,
      publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
      scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
    };
  }

  function queryTagId(tagSlug: string): number | null {
    const tagRow = db
      .select({ id: tag.id })
      .from(tag)
      .where(or(eq(tag.slug, tagSlug), eq(tag.name, tagSlug)))
      .get();
    return tagRow?.id ?? null;
  }

  function queryCategoryId(categorySlug: string): number | null {
    const catRow = db
      .select({ id: category.id })
      .from(category)
      .where(or(eq(category.slug, categorySlug), eq(category.name, categorySlug)))
      .get();
    return catRow?.id ?? null;
  }

  function emptyPaginatedPosts(page: number, size: number): PaginatedPostsDto {
    return {
      items: [],
      total: 0,
      page,
      size,
      totalPages: 0,
    };
  }

  function appendTaxonomyConditions(
    conditions: SQL[],
    categoryFilter?: string,
    tagFilter?: string,
  ): boolean {
    if (categoryFilter) {
      const catId = queryCategoryId(categoryFilter);
      if (catId === null) return false;
      conditions.push(eq(post.categoryId, catId));
    }
    if (tagFilter) {
      const tagId = queryTagId(tagFilter);
      if (tagId === null) return false;
      conditions.push(
        sql`EXISTS (SELECT 1 FROM "post_tag" pt WHERE pt."post_id" = ${post.id} AND pt."tag_id" = ${tagId})`,
      );
    }
    return true;
  }

  function queryRelatedPublishedPosts(
    direction: "outbound" | "backlink",
    postId: number,
  ): PostLinkRef[] {
    const joinCol =
      direction === "outbound" ? postLink.targetPostId : postLink.sourcePostId;
    const filterCol =
      direction === "outbound" ? postLink.sourcePostId : postLink.targetPostId;
    const rows = db
      .select({
        id: post.id,
        kind: post.kind,
        title: post.title,
        slug: post.slug,
        summary: post.summary,
        visibility: post.visibility,
      })
      .from(postLink)
      .innerJoin(post, eq(joinCol, post.id))
      .where(
        direction === "backlink"
          ? and(
              eq(filterCol, postId),
              eq(post.status, "published"),
              eq(post.visibility, "public"),
            )
          : and(eq(filterCol, postId), eq(post.status, "published")),
      )
      .all();

    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      slug: row.slug,
      summary: row.visibility === "public" ? row.summary : "",
    }));
  }

  return {
    /**
     * Promotes any scheduled posts whose `scheduledAt <= now` into `published`.
     * Tracks the earliest scheduled timestamp in `DbRuntimeCache` so steady-state
     * reads execute zero SQL queries when nothing is due.
     */
    publishDueScheduledPosts(now = new Date()): number {
      if (env.SITE_READ_ONLY) return 0;

      const cache = getDbCache(db);
      cache.syncExternalWrites();

      const nowMs = now.getTime();
      if (cache.nextScheduledAt === null) return 0;
      if (
        typeof cache.nextScheduledAt === "number" &&
        nowMs < cache.nextScheduledAt
      ) {
        return 0;
      }

      if (cache.nextScheduledAt === undefined) {
        const earliest = db
          .select({ scheduledAt: post.scheduledAt })
          .from(post)
          .where(and(eq(post.status, "scheduled"), isNotNull(post.scheduledAt)))
          .orderBy(asc(post.scheduledAt))
          .limit(1)
          .get();
        cache.nextScheduledAt = earliest?.scheduledAt
          ? earliest.scheduledAt.getTime()
          : null;
        if (cache.nextScheduledAt === null || nowMs < cache.nextScheduledAt) {
          return 0;
        }
      }

      // Fast read-only pre-check to avoid taking a write lock when nothing is due.
      const hasDue = db
        .select({ id: post.id })
        .from(post)
        .where(
          and(
            eq(post.status, "scheduled"),
            isNotNull(post.scheduledAt),
            lte(post.scheduledAt, now),
          ),
        )
        .limit(1)
        .get();
      if (!hasDue) {
        const nextRow = db
          .select({ scheduledAt: post.scheduledAt })
          .from(post)
          .where(and(eq(post.status, "scheduled"), isNotNull(post.scheduledAt)))
          .orderBy(asc(post.scheduledAt))
          .limit(1)
          .get();
        cache.nextScheduledAt = nextRow?.scheduledAt
          ? nextRow.scheduledAt.getTime()
          : null;
        return 0;
      }

      let redirectTouched = false;
      const promotedCount = db.transaction(
        (tx) => {
          const due = tx
            .select({
              id: post.id,
              kind: post.kind,
              slug: post.slug,
              categoryId: post.categoryId,
              scheduledAt: post.scheduledAt,
            })
            .from(post)
            .where(
              and(
                eq(post.status, "scheduled"),
                isNotNull(post.scheduledAt),
                lte(post.scheduledAt, now),
              ),
            )
            .all();
          if (due.length === 0) return 0;

          const affectedCategoryIds = new Set<number | null>();
          const dueIds: number[] = [];

          for (const item of due) {
            const res = tx
              .update(post)
              .set({
                status: "published",
                publishedAt: item.scheduledAt ?? now,
                scheduledAt: null,
                updatedAt: now,
              })
              .where(and(eq(post.id, item.id), eq(post.status, "scheduled")))
              .run();
            if (res.changes > 0) {
              dueIds.push(item.id);
              affectedCategoryIds.add(item.categoryId);
              if (clearAutoRedirectForPath(tx, toPublicPostPath(item.kind, item.slug))) {
                redirectTouched = true;
              }
            }
          }

          if (dueIds.length === 0) return 0;

          const linkedTags = tx
            .select({ tagId: postTag.tagId })
            .from(postTag)
            .where(inArray(postTag.postId, dueIds))
            .all();
          const affectedTagIds = new Set(linkedTags.map((t) => t.tagId));

          recalculateCategoryCounts(tx, affectedCategoryIds);
          recalculateTagCounts(tx, affectedTagIds);
          return dueIds.length;
        },
        { behavior: "immediate" },
      );

      if (promotedCount > 0) {
        cache.invalidate(
          redirectTouched
            ? ["posts", "taxonomy", "redirects"]
            : ["posts", "taxonomy"],
        );
      }
      const nextRow = db
        .select({ scheduledAt: post.scheduledAt })
        .from(post)
        .where(and(eq(post.status, "scheduled"), isNotNull(post.scheduledAt)))
        .orderBy(asc(post.scheduledAt))
        .limit(1)
        .get();
      cache.nextScheduledAt = nextRow?.scheduledAt
        ? nextRow.scheduledAt.getTime()
        : null;

      return promotedCount;
    },

    listPublic(query: PublicPostListQuery): PaginatedPostsDto {
      this.publishDueScheduledPosts();
      const cacheKey = `posts:listPublic:${query.kind ?? ""}:${query.maturity ?? ""}:${query.category ?? ""}:${query.tag ?? ""}:${query.page}:${query.size}`;
      const cache = getDbCache(db);

      const entry = cache.getOrCompute(
        ["posts", "taxonomy", "media"],
        cacheKey,
        () => {
          const conditions: SQL[] = [
            eq(post.status, "published"),
            query.kind
              ? eq(post.kind, query.kind)
              : inArray(post.kind, ["post", "note"]),
          ];

          if (query.maturity) {
            conditions.push(eq(post.maturity, query.maturity));
          }

          if (query.tag) {
            conditions.push(eq(post.visibility, "public"));
          }

          if (
            !appendTaxonomyConditions(conditions, query.category, query.tag)
          ) {
            return {
              result: emptyPaginatedPosts(query.page, query.size),
              statsEpoch: cache.getEpoch("postStats"),
            };
          }

          const whereClause = and(...conditions);
          const countRow = db
            .select({ count: sql<number>`count(*)` })
            .from(post)
            .where(whereClause)
            .get();
          const total = Number(countRow?.count ?? 0);
          const offset = (query.page - 1) * query.size;

          const rows =
            total === 0 || offset >= total
              ? []
              : db
                  .select(POST_SUMMARY_COLUMNS)
                  .from(post)
                  .where(whereClause)
                  .orderBy(
                    desc(post.isPinned),
                    desc(post.publishedAt),
                    desc(post.id),
                  )
                  .limit(query.size)
                  .offset(offset)
                  .all();

          return {
            result: {
              items: hydrateSummaries(rows, {
                protectBlurred: true,
                redactRestricted: true,
              }),
              total,
              page: query.page,
              size: query.size,
              totalPages: total === 0 ? 0 : Math.ceil(total / query.size),
            },
            statsEpoch: cache.getEpoch("postStats"),
          };
        },
      );

      const currentStatsEpoch = cache.getEpoch("postStats");
      if (
        entry.statsEpoch !== currentStatsEpoch &&
        entry.result.items.length > 0
      ) {
        const live = fetchLivePostCounters(entry.result.items.map((i) => i.id));
        entry.result = {
          ...entry.result,
          items: entry.result.items.map((item) => {
            const c = live.get(item.id);
            return c ? { ...item, views: c.views, likes: c.likes } : item;
          }),
        };
        entry.statsEpoch = currentStatsEpoch;
      }

      return entry.result;
    },

    getPublicBySlug(slug: string): PostDetailDto | null {
      this.publishDueScheduledPosts();
      const cache = getDbCache(db);

      const entry = cache.getOrCompute(
        ["posts", "taxonomy", "media"],
        `posts:slug:${slug}`,
        () => {
          const row = db
            .select()
            .from(post)
            .where(and(eq(post.slug, slug), eq(post.status, "published")))
            .get();
          if (!row) {
            return { result: null as PostDetailDto | null, statsEpoch: cache.getEpoch("postStats") };
          }

          const [summary] = hydrateSummaries([row], {
            protectBlurred: true,
            redactRestricted: false,
          });
          if (!summary) {
            return { result: null as PostDetailDto | null, statsEpoch: cache.getEpoch("postStats") };
          }

          const outboundRows = queryRelatedPublishedPosts("outbound", row.id);
          const backlinkRows = queryRelatedPublishedPosts("backlink", row.id);

          let prev: PostLinkRef | null = null;
          let next: PostLinkRef | null = null;
          if (row.kind !== "page" && row.publishedAt) {
            const prevRow = db
              .select({
                id: post.id,
                kind: post.kind,
                title: post.title,
                slug: post.slug,
                summary: post.summary,
              })
              .from(post)
              .where(
                and(
                  eq(post.status, "published"),
                  eq(post.visibility, "public"),
                  eq(post.kind, row.kind),
                  or(
                    lt(post.publishedAt, row.publishedAt),
                    and(
                      eq(post.publishedAt, row.publishedAt),
                      lt(post.id, row.id),
                    ),
                  ),
                  ne(post.id, row.id),
                ),
              )
              .orderBy(desc(post.publishedAt), desc(post.id))
              .limit(1)
              .get();

            const nextRow = db
              .select({
                id: post.id,
                kind: post.kind,
                title: post.title,
                slug: post.slug,
                summary: post.summary,
              })
              .from(post)
              .where(
                and(
                  eq(post.status, "published"),
                  eq(post.visibility, "public"),
                  eq(post.kind, row.kind),
                  or(
                    gt(post.publishedAt, row.publishedAt),
                    and(
                      eq(post.publishedAt, row.publishedAt),
                      gt(post.id, row.id),
                    ),
                  ),
                  ne(post.id, row.id),
                ),
              )
              .orderBy(asc(post.publishedAt), asc(post.id))
              .limit(1)
              .get();

            prev = prevRow ? toLinkRef(prevRow) : null;
            next = nextRow ? toLinkRef(nextRow) : null;
          }

          let related: PostLinkRef[] = [];
          if (row.kind !== "page") {
            const excludeIds = new Set<number>([
              row.id,
              ...outboundRows.map((r) => r.id),
              ...backlinkRows.map((r) => r.id),
              ...(prev ? [prev.id] : []),
              ...(next ? [next.id] : []),
            ]);
            const currentTagIds = summary.tags.map((t) => t.id);
            const scores = new Map<number, number>();

            if (currentTagIds.length > 0) {
              const sharedTagRows = db
                .select({
                  postId: postTag.postId,
                  sharedCount: sql<number>`count(*)`,
                })
                .from(postTag)
                .innerJoin(post, eq(postTag.postId, post.id))
                .where(
                  and(
                    inArray(postTag.tagId, currentTagIds),
                    eq(post.status, "published"),
                    eq(post.visibility, "public"),
                    inArray(post.kind, ["post", "note"]),
                    ne(post.id, row.id),
                  ),
                )
                .groupBy(postTag.postId)
                .orderBy(
                  desc(sql`count(*)`),
                  desc(post.publishedAt),
                  desc(post.id),
                )
                .limit(30)
                .all();
              for (const tr of sharedTagRows) {
                if (excludeIds.has(tr.postId)) continue;
                scores.set(
                  tr.postId,
                  (scores.get(tr.postId) ?? 0) + Number(tr.sharedCount) * 3,
                );
              }
            }

            if (row.categoryId !== null) {
              const sameCatRows = db
                .select({ id: post.id })
                .from(post)
                .where(
                  and(
                    eq(post.status, "published"),
                    eq(post.visibility, "public"),
                    eq(post.categoryId, row.categoryId),
                    inArray(post.kind, ["post", "note"]),
                    ne(post.id, row.id),
                  ),
                )
                .limit(20)
                .all();
              for (const cr of sameCatRows) {
                if (excludeIds.has(cr.id)) continue;
                scores.set(cr.id, (scores.get(cr.id) ?? 0) + 1);
              }
            }

            const candidateIds = [...scores.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 12)
              .map(([id]) => id);

            if (candidateIds.length > 0) {
              const relRows = db
                .select({
                  id: post.id,
                  kind: post.kind,
                  title: post.title,
                  slug: post.slug,
                  summary: post.summary,
                  publishedAt: post.publishedAt,
                })
                .from(post)
                .where(
                  and(
                    inArray(post.id, candidateIds),
                    eq(post.status, "published"),
                    eq(post.visibility, "public"),
                    inArray(post.kind, ["post", "note"]),
                  ),
                )
                .all();
              related = relRows
                .sort((a, b) => {
                  const diff = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
                  if (diff !== 0) return diff;
                  return (
                    (b.publishedAt?.getTime() ?? 0) -
                    (a.publishedAt?.getTime() ?? 0)
                  );
                })
                .slice(0, 4)
                .map(toLinkRef);
            }
          }

          return {
            result: {
              ...summary,
              content: row.content,
              outboundLinks: outboundRows.map(toLinkRef),
              backlinks: backlinkRows.map(toLinkRef),
              related,
              prev,
              next,
            },
            statsEpoch: cache.getEpoch("postStats"),
          };
        },
      );

      const currentStatsEpoch = cache.getEpoch("postStats");
      if (entry.result && entry.statsEpoch !== currentStatsEpoch) {
        const live = fetchLivePostCounters([entry.result.id]).get(
          entry.result.id,
        );
        if (live) {
          entry.result = {
            ...entry.result,
            views: live.views,
            likes: live.likes,
          };
        }
        entry.statsEpoch = currentStatsEpoch;
      }

      return entry.result;
    },

    listAllPublishedForFeeds(
      limitOrOpts:
        | number
        | {
            limit?: number;
            kind?: "post" | "note";
            tag?: string;
            category?: string;
            series?: string;
          } = 50,
    ): PostDetailDto[] {
      this.publishDueScheduledPosts();
      const opts =
        typeof limitOrOpts === "number" ? { limit: limitOrOpts } : limitOrOpts;
      const safeLimit = Math.min(100, Math.max(1, opts.limit ?? 50));
      const kindFilter = opts.kind ?? "";
      const tagFilter = opts.tag?.trim().toLowerCase() ?? "";
      const categoryFilter = opts.category?.trim().toLowerCase() ?? "";
      const seriesFilter = opts.series?.trim().toLowerCase() ?? "";

      return getDbCache(db).getOrCompute(
        ["posts", "taxonomy", "series", "media"],
        `posts:feeds:${safeLimit}:${kindFilter}:${tagFilter}:${categoryFilter}:${seriesFilter}`,
        () => {
          const conditions = [
            eq(post.status, "published"),
            eq(post.visibility, "public"),
            kindFilter
              ? eq(post.kind, kindFilter)
              : inArray(post.kind, ["post", "note"]),
          ];
          if (categoryFilter) {
            conditions.push(
              sql`EXISTS (SELECT 1 FROM "category" c WHERE c."id" = ${post.categoryId} AND (lower(c."slug") = ${categoryFilter} OR lower(c."name") = ${categoryFilter}))`,
            );
          }
          if (seriesFilter) {
            conditions.push(
              sql`EXISTS (SELECT 1 FROM "series" s WHERE s."id" = ${post.seriesId} AND (lower(s."slug") = ${seriesFilter} OR lower(s."title") = ${seriesFilter}))`,
            );
          }
          if (tagFilter) {
            conditions.push(
              sql`EXISTS (SELECT 1 FROM "post_tag" pt INNER JOIN "tag" t ON t."id" = pt."tag_id" WHERE pt."post_id" = ${post.id} AND (lower(t."slug") = ${tagFilter} OR lower(t."name") = ${tagFilter}))`,
            );
          }
          const rows = db
            .select()
            .from(post)
            .where(and(...conditions))
            .orderBy(desc(post.publishedAt), desc(post.id))
            .limit(safeLimit)
            .all();

          const summaries = hydrateSummaries(rows, { protectBlurred: true });
          return summaries.map((summary, i) => ({
            ...summary,
            content: rows[i]?.content ?? "",
            outboundLinks: [],
            backlinks: [],
            prev: null,
            next: null,
          }));
        },
      );
    },

    listAllPublishedForSitemap(): Array<{
      slug: string;
      kind: PostKind;
      updatedAt: string;
    }> {
      this.publishDueScheduledPosts();

      return getDbCache(db).getOrCompute(["posts"], "posts:sitemap", () => {
        const rows = db
          .select({
            slug: post.slug,
            kind: post.kind,
            updatedAt: post.updatedAt,
          })
          .from(post)
          .where(
            and(
              eq(post.status, "published"),
              eq(post.visibility, "public"),
              inArray(post.kind, ["post", "note"]),
            ),
          )
          .orderBy(desc(post.publishedAt), desc(post.id))
          .all();

        return rows.map((row) => ({
          slug: row.slug,
          kind: row.kind,
          updatedAt: row.updatedAt.toISOString(),
        }));
      });
    },

    listPublishedPages(limit = 100): PostSummaryDto[] {
      this.publishDueScheduledPosts();
      const cache = getDbCache(db);

      const entry = cache.getOrCompute(
        ["posts", "taxonomy", "media"],
        `posts:pages:${limit}`,
        () => {
          const rows = db
            .select(POST_SUMMARY_COLUMNS)
            .from(post)
            .where(
              and(
                eq(post.status, "published"),
                eq(post.visibility, "public"),
                eq(post.kind, "page"),
              ),
            )
            .orderBy(desc(post.updatedAt), desc(post.id))
            .limit(limit)
            .all();

          return {
            result: hydrateSummaries(rows, { protectBlurred: true }),
            statsEpoch: cache.getEpoch("postStats"),
          };
        },
      );

      const currentStatsEpoch = cache.getEpoch("postStats");
      if (entry.statsEpoch !== currentStatsEpoch && entry.result.length > 0) {
        const live = fetchLivePostCounters(entry.result.map((i) => i.id));
        entry.result = entry.result.map((item) => {
          const c = live.get(item.id);
          return c ? { ...item, views: c.views, likes: c.likes } : item;
        });
        entry.statsEpoch = currentStatsEpoch;
      }

      return entry.result;
    },

    listAdmin(query: AdminPostListQuery): PaginatedPostsDto {
      this.publishDueScheduledPosts();

      const conditions: SQL[] = [];
      if (query.kind) conditions.push(eq(post.kind, query.kind));
      if (query.status) conditions.push(eq(post.status, query.status));
      if (
        !appendTaxonomyConditions(conditions, query.category, query.tag)
      ) {
        return emptyPaginatedPosts(query.page, query.size);
      }
      if (query.q) {
        const pat = `%${escapeLikePattern(query.q)}%`;
        conditions.push(
          sql`(${post.title} LIKE ${pat} ESCAPE '\\' OR ${post.slug} LIKE ${pat} ESCAPE '\\')`,
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const countRow = db
        .select({ count: sql<number>`count(*)` })
        .from(post)
        .where(whereClause)
        .get();
      const total = Number(countRow?.count ?? 0);
      const offset = (query.page - 1) * query.size;

      const rows =
        total === 0 || offset >= total
          ? []
          : db
              .select(POST_SUMMARY_COLUMNS)
              .from(post)
              .where(whereClause)
              .orderBy(desc(post.updatedAt), desc(post.id))
              .limit(query.size)
              .offset(offset)
              .all();

      return {
        items: hydrateSummaries(rows),
        total,
        page: query.page,
        size: query.size,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.size),
      };
    },

    getAdminById(id: number): PostDetailDto {
      const row = db.select().from(post).where(eq(post.id, id)).get();
      if (!row) throw errors.notFound("文章不存在");
      const [summary] = hydrateSummaries([row]);
      if (!summary) throw errors.notFound("文章不存在");

      const outboundRows = db
        .select({
          id: post.id,
          kind: post.kind,
          title: post.title,
          slug: post.slug,
          summary: post.summary,
        })
        .from(postLink)
        .innerJoin(post, eq(postLink.targetPostId, post.id))
        .where(eq(postLink.sourcePostId, row.id))
        .all();

      const backlinkRows = db
        .select({
          id: post.id,
          kind: post.kind,
          title: post.title,
          slug: post.slug,
          summary: post.summary,
        })
        .from(postLink)
        .innerJoin(post, eq(postLink.sourcePostId, post.id))
        .where(eq(postLink.targetPostId, row.id))
        .all();

      return {
        ...summary,
        content: row.content,
        outboundLinks: outboundRows.map(toLinkRef),
        backlinks: backlinkRows.map(toLinkRef),
        prev: null,
        next: null,
      };
    },

    create(input: CreatePostInput): PostDetailDto {
      const now = new Date();
      const metrics = computeTextMetrics(input.content);
      const publishedAt =
        input.status === "published"
          ? input.publishedAt
            ? new Date(input.publishedAt)
            : now
          : input.publishedAt
            ? new Date(input.publishedAt)
            : null;
      const scheduledAt =
        input.status === "scheduled" && input.scheduledAt
          ? new Date(input.scheduledAt)
          : null;

      try {
        const createdId = db.transaction((tx) => {
          if (input.categoryId !== undefined && input.categoryId !== null) {
            const cat = tx
              .select({ id: category.id })
              .from(category)
              .where(eq(category.id, input.categoryId))
              .get();
            if (!cat) throw errors.validation("所选分类不存在");
          }

          if (input.seriesId !== undefined && input.seriesId !== null) {
            const ser = tx
              .select({ id: series.id })
              .from(series)
              .where(eq(series.id, input.seriesId))
              .get();
            if (!ser) throw errors.validation("所选专栏不存在");
          }

          const visibility = input.visibility ?? "public";
          const accessPasswordHash =
            visibility === "password" && input.accessPassword?.trim()
              ? hashContentPasswordSync(input.accessPassword)
              : "";
          if (visibility === "password" && !accessPasswordHash) {
            throw errors.validation("暗号保护模式必须设置访问暗号");
          }

          const resolvedSlug = resolveUniquePostSlug(
            tx,
            input.slug,
            input.title,
            input.kind,
            now,
          );

          const inserted = tx
            .insert(post)
            .values({
              kind: input.kind,
              maturity: input.maturity ?? null,
              title: input.title,
              slug: resolvedSlug,
              summary: input.summary,
              content: input.content,
              cover: input.cover,
              categoryId: input.categoryId ?? null,
              seriesId: input.seriesId ?? null,
              seriesOrder: input.seriesOrder ?? 0,
              status: input.status,
              visibility,
              accessPasswordHash,
              accessHint: input.accessHint ?? "",
              isPinned: input.isPinned,
              wordCount: metrics.wordCount,
              readingTime: metrics.readingTime,
              publishedAt,
              scheduledAt,
              linksIndexed: true,
              createdAt: now,
              updatedAt: now,
            })
            .returning()
            .get();

          if (!inserted) throw errors.internal("创建文章失败");

          const tagIds = resolveOrCreateTagIds(tx, input.tags);
          for (const tagId of tagIds) {
            tx.insert(postTag).values({ postId: inserted.id, tagId }).run();
          }

          syncInternalLinks(tx, inserted.id, inserted.content);
          // Resolve any pre-existing posts that already linked to `resolvedSlug`
          // via the indexed `post_link_target` table instead of scanning bodies.
          linkIncomingTargetsToPost(tx, inserted.id, resolvedSlug);
          recalculateCategoryCounts(tx, [inserted.categoryId]);
          recalculateTagCounts(tx, tagIds);

          let redirectTouched = false;
          if (inserted.status === "published") {
            if (clearAutoRedirectForPath(tx, toPublicPostPath(inserted.kind, inserted.slug))) {
              redirectTouched = true;
            }
          }

          const snapshot = buildSnapshotFromRow(tx, inserted);
          tx.insert(postRevision)
            .values({
              postId: inserted.id,
              snapshotJson: snapshot,
              createdAt: now,
            })
            .run();

          return { id: inserted.id, redirectTouched };
        }, { behavior: "immediate" });

        invalidateDbCache(
          db,
          createdId.redirectTouched
            ? ["posts", "taxonomy", "series", "redirects"]
            : ["posts", "taxonomy", "series"],
        );
        return this.getAdminById(createdId.id);
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict(
            input.slug ? `Slug "${input.slug}" 已被占用` : "Slug 或标签已被占用",
          );
        }
        throw error;
      }
    },

    update(id: number, input: UpdatePostInput): PostDetailDto {
      const now = new Date();

      try {
        let redirectTouched = false;
        db.transaction((tx) => {
          const existing = tx.select().from(post).where(eq(post.id, id)).get();
          if (!existing) throw errors.notFound("文章不存在");

          if (input.categoryId !== undefined && input.categoryId !== null) {
            const cat = tx
              .select({ id: category.id })
              .from(category)
              .where(eq(category.id, input.categoryId))
              .get();
            if (!cat) throw errors.validation("所选分类不存在");
          }

          if (input.seriesId !== undefined && input.seriesId !== null) {
            const ser = tx
              .select({ id: series.id })
              .from(series)
              .where(eq(series.id, input.seriesId))
              .get();
            if (!ser) throw errors.validation("所选专栏不存在");
          }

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

          const nextKind = input.kind ?? existing.kind;
          const nextSlug = input.slug ?? existing.slug;
          if (
            nextKind === "page" &&
            isReservedStandalonePageSlug(nextSlug) &&
            (existing.kind !== "page" || existing.slug !== nextSlug)
          ) {
            assertAllowedPostSlug(nextKind, nextSlug);
          }

          const nextStatus = input.status ?? existing.status;
          const nextContent = input.content ?? existing.content;
          const metrics = computeTextMetrics(nextContent);

          let nextPublishedAt = existing.publishedAt;
          if (input.publishedAt !== undefined) {
            nextPublishedAt = input.publishedAt
              ? new Date(input.publishedAt)
              : null;
          } else if (nextStatus === "published" && !existing.publishedAt) {
            nextPublishedAt = now;
          }

          let nextScheduledAt = existing.scheduledAt;
          if (nextStatus === "scheduled") {
            if (input.scheduledAt !== undefined) {
              nextScheduledAt = input.scheduledAt
                ? new Date(input.scheduledAt)
                : null;
            }
            if (!nextScheduledAt || Number.isNaN(nextScheduledAt.getTime())) {
              throw errors.validation("定时发布必须指定有效的发布时间");
            }
          } else {
            nextScheduledAt = null;
          }

          const previousTagIds = tx
            .select({ tagId: postTag.tagId })
            .from(postTag)
            .where(eq(postTag.postId, id))
            .all()
            .map((r) => r.tagId);

          const updated = tx
            .update(post)
            .set({
              ...(input.kind !== undefined ? { kind: input.kind } : {}),
              ...(input.maturity !== undefined ? { maturity: input.maturity } : {}),
              ...(input.title !== undefined ? { title: input.title } : {}),
              ...(input.slug !== undefined ? { slug: input.slug } : {}),
              ...(input.summary !== undefined ? { summary: input.summary } : {}),
              ...(input.content !== undefined ? { content: input.content } : {}),
              ...(input.cover !== undefined ? { cover: input.cover } : {}),
              ...(input.categoryId !== undefined
                ? { categoryId: input.categoryId }
                : {}),
              ...(input.seriesId !== undefined
                ? { seriesId: input.seriesId }
                : {}),
              ...(input.seriesOrder !== undefined
                ? { seriesOrder: input.seriesOrder }
                : {}),
              status: nextStatus,
              visibility: nextVisibility,
              accessPasswordHash: nextPasswordHash,
              ...(input.accessHint !== undefined
                ? { accessHint: input.accessHint }
                : {}),
              ...(input.isPinned !== undefined
                ? { isPinned: input.isPinned }
                : {}),
              wordCount: metrics.wordCount,
              readingTime: metrics.readingTime,
              publishedAt: nextPublishedAt,
              scheduledAt: nextScheduledAt,
              updatedAt: now,
            })
            .where(eq(post.id, id))
            .returning()
            .get();

          if (!updated) throw errors.notFound("文章不存在");

          let nextTagIds = previousTagIds;
          if (input.tags !== undefined) {
            tx.delete(postTag).where(eq(postTag.postId, id)).run();
            nextTagIds = resolveOrCreateTagIds(tx, input.tags);
            for (const tagId of nextTagIds) {
              tx.insert(postTag).values({ postId: id, tagId }).run();
            }
          }

          if (input.content !== undefined) {
            syncInternalLinks(tx, id, updated.content);
          }

          if (updated.slug !== existing.slug) {
            // Replace inbound links targeting this post using the indexed target table.
            tx.delete(postLink).where(eq(postLink.targetPostId, id)).run();
            linkIncomingTargetsToPost(tx, id, updated.slug);
          }

          // Clear any conflicting auto-generated redirect rule if the updated post is now published
          if (updated.status === "published") {
            if (clearAutoRedirectForPath(tx, toPublicPostPath(updated.kind, updated.slug))) {
              redirectTouched = true;
            }
          }

          // Auto-create 301 redirect only when a published post remains published and changes URL
          if (
            existing.status === "published" &&
            updated.status === "published" &&
            (updated.slug !== existing.slug || updated.kind !== existing.kind)
          ) {
            const oldPath = toPublicPostPath(
              existing.kind,
              existing.slug,
            ).toLowerCase();
            const newPath = toPublicPostPath(updated.kind, updated.slug);
            const newPathLower = newPath.toLowerCase();
            const isReserved = isReservedAutoRedirectSourcePath(oldPath);

            if (oldPath !== newPathLower && !isReserved) {
              const autoNote = buildAutoRedirectNote(id);
              const existingRule = tx
                .select({ id: redirectRule.id, note: redirectRule.note })
                .from(redirectRule)
                .where(eq(redirectRule.sourcePath, oldPath))
                .get();
              if (existingRule) {
                // Only update auto-generated redirect owned by this post;
                // preserve any manually configured administrator rule.
                if (existingRule.note === autoNote) {
                  tx.update(redirectRule)
                    .set({
                      targetUrl: newPath,
                      statusCode: 301,
                      isEnabled: true,
                      updatedAt: now,
                    })
                    .where(eq(redirectRule.id, existingRule.id))
                    .run();
                  redirectTouched = true;
                }
              } else {
                tx.insert(redirectRule)
                  .values({
                    sourcePath: oldPath,
                    targetUrl: newPath,
                    statusCode: 301,
                    isEnabled: true,
                    note: autoNote,
                    hitCount: 0,
                    createdAt: now,
                    updatedAt: now,
                  })
                  .run();
                redirectTouched = true;
              }
            }
          }

          recalculateCategoryCounts(tx, [existing.categoryId, updated.categoryId]);
          recalculateTagCounts(tx, [...previousTagIds, ...nextTagIds]);

          // Clear autosave draft upon explicit save.
          tx.delete(postDraft).where(eq(postDraft.postId, id)).run();

          const snapshot = buildSnapshotFromRow(tx, updated);
          tx.insert(postRevision)
            .values({
              postId: id,
              snapshotJson: snapshot,
              createdAt: now,
            })
            .run();

          // Keep at most 30 recent revisions per post to prevent unbounded DB growth.
          const oldRevisions = tx
            .select({ id: postRevision.id })
            .from(postRevision)
            .where(eq(postRevision.postId, id))
            .orderBy(desc(postRevision.createdAt), desc(postRevision.id))
            .limit(1000)
            .offset(30)
            .all();
          if (oldRevisions.length > 0) {
            tx.delete(postRevision)
              .where(
                inArray(
                  postRevision.id,
                  oldRevisions.map((r) => r.id),
                ),
              )
              .run();
          }
        }, { behavior: "immediate" });

        invalidateDbCache(
          db,
          redirectTouched
            ? ["posts", "taxonomy", "series", "redirects"]
            : ["posts", "taxonomy", "series"],
        );
        return this.getAdminById(id);
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict(
            input.slug
              ? `Slug "${input.slug}" 已被占用`
              : "Slug 或标签已被占用",
          );
        }
        throw error;
      }
    },

    delete(id: number): { slug: string } {
      const result = db.transaction(
        (tx) => {
          const existing = tx.select().from(post).where(eq(post.id, id)).get();
          if (!existing) throw errors.notFound("文章不存在");

          const linkedTagIds = tx
            .select({ tagId: postTag.tagId })
            .from(postTag)
            .where(eq(postTag.postId, id))
            .all()
            .map((r) => r.tagId);

          tx.delete(post).where(eq(post.id, id)).run();
          // Clean up polymorphic rows that have no SQLite FK cascade.
          tx.delete(comment)
            .where(
              and(eq(comment.targetType, "post"), eq(comment.targetId, id)),
            )
            .run();
          tx.delete(likeRecord)
            .where(
              and(
                eq(likeRecord.targetType, "post"),
                eq(likeRecord.targetId, id),
              ),
            )
            .run();

          recalculateCategoryCounts(tx, [existing.categoryId]);
          recalculateTagCounts(tx, linkedTagIds);

          return { slug: existing.slug };
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["posts", "taxonomy", "comments"]);
      return result;
    },

    batchUpdate(rawInput: BatchPostsInput): BatchPostsResult {
      const input = batchPostsInput.parse(rawInput);
      const uniqueIds = [...new Set(input.ids)];
      const now = new Date();
      let batchRedirectTouched = false;

      const affected = db.transaction(
        (tx) => {
          const targets = tx
            .select()
            .from(post)
            .where(inArray(post.id, uniqueIds))
            .all();
          if (targets.length === 0) return 0;

          if (input.action === "setCategory" && input.categoryId != null) {
            const cat = tx
              .select({ id: category.id })
              .from(category)
              .where(eq(category.id, input.categoryId))
              .get();
            if (!cat) throw errors.validation("所选分类不存在");
          }

          if (input.action === "setSeries" && input.seriesId != null) {
            const ser = tx
              .select({ id: series.id })
              .from(series)
              .where(eq(series.id, input.seriesId))
              .get();
            if (!ser) throw errors.validation("所选专栏不存在");
          }

          const targetIds = targets.map((t) => t.id);
          const touchedCategoryIds = new Set<number | null>(
            targets.map((t) => t.categoryId),
          );
          const touchedTagIds = tx
            .select({ tagId: postTag.tagId })
            .from(postTag)
            .where(inArray(postTag.postId, targetIds))
            .all()
            .map((r) => r.tagId);

          if (input.action === "delete") {
            tx.delete(post).where(inArray(post.id, targetIds)).run();
            tx.delete(comment)
              .where(
                and(
                  eq(comment.targetType, "post"),
                  inArray(comment.targetId, targetIds),
                ),
              )
              .run();
            tx.delete(likeRecord)
              .where(
                and(
                  eq(likeRecord.targetType, "post"),
                  inArray(likeRecord.targetId, targetIds),
                ),
              )
              .run();
          } else if (input.action === "publish") {
            for (const row of targets) {
              tx.update(post)
                .set({
                  status: "published",
                  publishedAt: row.publishedAt ?? now,
                  scheduledAt: null,
                  updatedAt: now,
                })
                .where(eq(post.id, row.id))
                .run();
              if (clearAutoRedirectForPath(tx, toPublicPostPath(row.kind, row.slug))) {
                batchRedirectTouched = true;
              }
            }
          } else if (input.action === "draft" || input.action === "archive") {
            const nextStatus =
              input.action === "archive" ? "archived" : "draft";
            tx.update(post)
              .set({
                status: nextStatus,
                scheduledAt: null,
                updatedAt: now,
              })
              .where(inArray(post.id, targetIds))
              .run();
          } else if (input.action === "setCategory") {
            const nextCatId = input.categoryId ?? null;
            touchedCategoryIds.add(nextCatId);
            tx.update(post)
              .set({ categoryId: nextCatId, updatedAt: now })
              .where(inArray(post.id, targetIds))
              .run();
          } else if (input.action === "setSeries") {
            const nextSeriesId = input.seriesId ?? null;
            tx.update(post)
              .set({ seriesId: nextSeriesId, updatedAt: now })
              .where(inArray(post.id, targetIds))
              .run();
          }

          recalculateCategoryCounts(tx, touchedCategoryIds);
          recalculateTagCounts(tx, touchedTagIds);
          return targets.length;
        },
        { behavior: "immediate" },
      );

      invalidateDbCache(
        db,
        batchRedirectTouched
          ? ["posts", "taxonomy", "series", "comments", "redirects"]
          : ["posts", "taxonomy", "series", "comments"],
      );
      return { action: input.action, affected };
    },

    getDraft(postId: number): PostDraftDto | null {
      const row = db
        .select()
        .from(postDraft)
        .where(eq(postDraft.postId, postId))
        .get();
      if (!row) return null;
      return {
        postId: row.postId,
        snapshot: row.snapshotJson,
        updatedAt: row.updatedAt.toISOString(),
      };
    },

    saveDraft(postId: number, snapshot: PostSnapshot): PostDraftDto {
      const existing = db
        .select({ id: post.id })
        .from(post)
        .where(eq(post.id, postId))
        .get();
      if (!existing) throw errors.notFound("文章不存在");

      const now = new Date();
      db.insert(postDraft)
        .values({ postId, snapshotJson: snapshot, updatedAt: now })
        .onConflictDoUpdate({
          target: postDraft.postId,
          set: { snapshotJson: snapshot, updatedAt: now },
        })
        .run();
      acknowledgeDbWrite(db);

      return {
        postId,
        snapshot,
        updatedAt: now.toISOString(),
      };
    },

    deleteDraft(postId: number): void {
      db.delete(postDraft).where(eq(postDraft.postId, postId)).run();
      acknowledgeDbWrite(db);
    },

    listRevisions(postId: number, limit = 30): PostRevisionDto[] {
      const existing = db
        .select({ id: post.id })
        .from(post)
        .where(eq(post.id, postId))
        .get();
      if (!existing) throw errors.notFound("文章不存在");

      return db
        .select()
        .from(postRevision)
        .where(eq(postRevision.postId, postId))
        .orderBy(desc(postRevision.createdAt), desc(postRevision.id))
        .limit(limit)
        .all()
        .map((r) => ({
          id: r.id,
          postId: r.postId,
          snapshot: r.snapshotJson,
          createdAt: r.createdAt.toISOString(),
        }));
    },

    restoreRevision(postId: number, revisionId: number): PostDetailDto {
      const rev = db
        .select()
        .from(postRevision)
        .where(
          and(eq(postRevision.id, revisionId), eq(postRevision.postId, postId)),
        )
        .get();
      if (!rev) throw errors.notFound("历史版本不存在");

      const parsedSnapshot = postSnapshotSchema.safeParse(rev.snapshotJson);
      if (!parsedSnapshot.success) {
        const detail = parsedSnapshot.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".") || "snapshot"}: ${i.message}`)
          .join("；");
        throw errors.validation(
          `该历史版本快照包含超出当前约束的字段（${detail}），无法直接恢复，请在编辑器中调整后手动保存`,
        );
      }
      const snapshot = parsedSnapshot.data;
      const existingPost = db
        .select({
          id: post.id,
          accessPasswordHash: post.accessPasswordHash,
        })
        .from(post)
        .where(eq(post.id, postId))
        .get();
      if (!existingPost) throw errors.notFound("文章不存在");

      let resolvedCategoryId = snapshot.categoryId;
      if (resolvedCategoryId !== null) {
        const catExists = db
          .select({ id: category.id })
          .from(category)
          .where(eq(category.id, resolvedCategoryId))
          .get();
        if (!catExists) {
          resolvedCategoryId = null;
        }
      }

      let resolvedSeriesId = snapshot.seriesId ?? null;
      if (resolvedSeriesId !== null) {
        const serExists = db
          .select({ id: series.id })
          .from(series)
          .where(eq(series.id, resolvedSeriesId))
          .get();
        if (!serExists) {
          resolvedSeriesId = null;
        }
      }

      const snapshotVisibility = snapshot.visibility ?? "public";
      const resolvedVisibility =
        snapshotVisibility === "password" && !existingPost.accessPasswordHash
          ? "auth"
          : snapshotVisibility;
      const resolvedStatus =
        snapshot.status === "scheduled" && !snapshot.scheduledAt
          ? "draft"
          : snapshot.status;

      return this.update(postId, {
        kind: snapshot.kind,
        maturity: snapshot.maturity,
        title: snapshot.title,
        slug: snapshot.slug,
        summary: snapshot.summary,
        content: snapshot.content,
        cover: snapshot.cover,
        categoryId: resolvedCategoryId,
        seriesId: resolvedSeriesId,
        seriesOrder: snapshot.seriesOrder ?? 0,
        tags: snapshot.tags,
        status: resolvedStatus,
        visibility: resolvedVisibility,
        accessHint: snapshot.accessHint ?? "",
        isPinned: snapshot.isPinned,
        publishedAt: snapshot.publishedAt,
        scheduledAt: resolvedStatus === "scheduled" ? snapshot.scheduledAt : null,
      });
    },

    getAccessMetaById(postId: number): {
      visibility: typeof post.$inferSelect.visibility;
      accessPasswordHash: string;
      accessHint: string;
    } | null {
      return getDbCache(db).getOrCompute(
        ["posts"],
        `posts:access:${postId}`,
        () => {
          const row = db
            .select({
              visibility: post.visibility,
              accessPasswordHash: post.accessPasswordHash,
              accessHint: post.accessHint,
            })
            .from(post)
            .where(eq(post.id, postId))
            .get();
          return row ?? null;
        },
      );
    },

    getDashboardStats() {
      const postCounts = db
        .select({
          kind: post.kind,
          status: post.status,
          count: sql<number>`count(*)`,
          views: sql<number>`coalesce(sum(${post.views}), 0)`,
          likes: sql<number>`coalesce(sum(${post.likes}), 0)`,
          words: sql<number>`coalesce(sum(${post.wordCount}), 0)`,
        })
        .from(post)
        .groupBy(post.kind, post.status)
        .all();

      const catCount = db
        .select({ count: sql<number>`count(*)` })
        .from(category)
        .get();
      const tagCount = db
        .select({ count: sql<number>`count(*)` })
        .from(tag)
        .get();

      let totalPosts = 0;
      let publishedPosts = 0;
      let publishedNotes = 0;
      let draftCount = 0;
      let totalViews = 0;
      let totalLikes = 0;
      let totalWords = 0;

      for (const row of postCounts) {
        const count = Number(row.count);
        totalPosts += count;
        totalViews += Number(row.views);
        totalLikes += Number(row.likes);
        totalWords += Number(row.words);
        if (row.status === "published" && row.kind === "post") {
          publishedPosts += count;
        }
        if (row.status === "published" && row.kind === "note") {
          publishedNotes += count;
        }
        if (row.status === "draft") {
          draftCount += count;
        }
      }

      return {
        totalPosts,
        publishedPosts,
        publishedNotes,
        draftCount,
        totalViews,
        totalLikes,
        totalWords,
        categoryCount: Number(catCount?.count ?? 0),
        tagCount: Number(tagCount?.count ?? 0),
      };
    },

    listPublicActivityTimestamps(since: Date): Date[] {
      this.publishDueScheduledPosts();
      const sinceMs = since.getTime();
      return getDbCache(db).getOrCompute(
        ["posts"],
        `posts:activity:${sinceMs}`,
        () => {
          const rows = db
            .select({
              publishedAt: post.publishedAt,
              createdAt: post.createdAt,
            })
            .from(post)
            .where(
              and(
                eq(post.status, "published"),
                inArray(post.kind, ["post", "note"]),
                or(
                  gte(post.publishedAt, since),
                  and(isNull(post.publishedAt), gte(post.createdAt, since)),
                ),
              ),
            )
            .all();

          return rows.map((row) => row.publishedAt ?? row.createdAt);
        },
      );
    },

    listPublicWanderPool(): Array<{
      kind: "post" | "note";
      slug: string;
      title: string;
    }> {
      this.publishDueScheduledPosts();
      return getDbCache(db).getOrCompute(["posts"], "posts:wanderPool", () => {
        const rows = db
          .select({
            kind: post.kind,
            slug: post.slug,
            title: post.title,
          })
          .from(post)
          .where(
            and(
              eq(post.status, "published"),
              eq(post.visibility, "public"),
              inArray(post.kind, ["post", "note"]),
            ),
          )
          .all();

        return rows.map((row) => ({
          kind: row.kind === "note" ? "note" : "post",
          slug: row.slug,
          title: row.title,
        }));
      });
    },
  };
}
