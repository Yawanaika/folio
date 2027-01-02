import "server-only";
import { and, count, countDistinct, desc, eq, gte, inArray, sql } from "drizzle-orm";
import {
  acknowledgeDbWrite,
  getDbCache,
  invalidateDbCache,
} from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import {
  likeRecord,
  memo,
  notFoundLog,
  post,
  postView,
  siteMetric,
  siteVisit,
  type VisitDeviceType,
} from "@/server/db/schema";
import {
  hasContentAccess,
  type ContentAccessContext,
} from "@/server/auth/content-unlock";
import { errors } from "@/server/http/errors";
import type {
  DailyVisitPoint,
  DeviceStat,
  LikeResult,
  ReferrerStat,
  SiteAnalyticsSummary,
  SiteViewRecordResult,
  SiteViewsStats,
  SiteVisitMeta,
  TopPageStat,
  ViewResult,
} from "./contracts";

const TOTAL_VIEWS_METRIC_KEY = "total_views";
const TOTAL_VISITORS_METRIC_KEY = "total_visitors";

function normalizeVisitPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/")) return "/";
  const clean = trimmed.split("?")[0]?.split("#")[0] || "/";
  return clean.slice(0, 200);
}

function utcDayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function detectDeviceType(userAgent: string | null | undefined): VisitDeviceType {
  if (!userAgent) return "desktop";
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) {
    return "tablet";
  }
  if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(ua)) {
    return "mobile";
  }
  return "desktop";
}

export function extractReferrerHost(
  rawReferrer: string | null | undefined,
  ownHost?: string,
): string {
  if (!rawReferrer) return "";
  const trimmed = rawReferrer.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!host) return "";
    const normalizedOwn = ownHost
      ? ownHost.toLowerCase().replace(/^www\./, "")
      : "";
    if (normalizedOwn && host === normalizedOwn) return "";
    return host.slice(0, 120);
  } catch {
    return "";
  }
}

function buildDaySeries(days: number, now: Date): string[] {
  const list: string[] = [];
  const endUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  for (let i = days - 1; i >= 0; i--) {
    list.push(new Date(endUtc - i * 86_400_000).toISOString().slice(0, 10));
  }
  return list;
}

export function createReactionsService(db: AppDatabase) {
  function findPublishedPostBySlug(
    slug: string,
    accessCtx?: ContentAccessContext,
  ) {
    const row = db
      .select({
        id: post.id,
        views: post.views,
        likes: post.likes,
        visibility: post.visibility,
        accessPasswordHash: post.accessPasswordHash,
      })
      .from(post)
      .where(and(eq(post.slug, slug), eq(post.status, "published")))
      .get();
    if (!row) throw errors.notFound("文章不存在");
    if (
      row.visibility !== "public" &&
      (!accessCtx ||
        !hasContentAccess({
          targetType: "post",
          id: row.id,
          visibility: row.visibility,
          accessPasswordHash: row.accessPasswordHash,
          context: accessCtx,
        }))
    ) {
      throw errors.forbidden("该文章已加密或仅登录可见，请先解锁后再互动");
    }
    return row;
  }

  return {
    /**
     * Records at most one view per (post, visitorKey, UTC day).
     */
    recordPostView(
      slug: string,
      visitorKey: string,
      now = new Date(),
      accessCtx?: ContentAccessContext,
    ): ViewResult {
      const target = findPublishedPostBySlug(slug, accessCtx);
      const day = utcDayKey(now);

      const result = db.transaction((tx) => {
        const inserted = tx
          .insert(postView)
          .values({
            postId: target.id,
            visitorKey,
            day,
          })
          .onConflictDoNothing()
          .run();

        if (inserted.changes > 0) {
          const updated = tx
            .update(post)
            .set({ views: sql`${post.views} + 1` })
            .where(eq(post.id, target.id))
            .returning({ views: post.views })
            .get();
          return { views: updated?.views ?? target.views + 1, counted: true };
        }

        const current = tx
          .select({ views: post.views })
          .from(post)
          .where(eq(post.id, target.id))
          .get();
        return { views: current?.views ?? target.views, counted: false };
      }, { behavior: "immediate" });

      if (result.counted) {
        invalidateDbCache(db, ["postStats"]);
      } else {
        acknowledgeDbWrite(db);
      }
      return result;
    },

    getPostLikeStatus(
      slug: string,
      visitorKey: string,
      accessCtx?: ContentAccessContext,
    ): LikeResult {
      const target = findPublishedPostBySlug(slug, accessCtx);
      const existing = db
        .select({ id: likeRecord.id })
        .from(likeRecord)
        .where(
          and(
            eq(likeRecord.targetType, "post"),
            eq(likeRecord.targetId, target.id),
            eq(likeRecord.visitorKey, visitorKey),
          ),
        )
        .get();
      return { likes: target.likes, liked: Boolean(existing) };
    },

    likePost(
      slug: string,
      visitorKey: string,
      accessCtx?: ContentAccessContext,
    ): LikeResult {
      const target = findPublishedPostBySlug(slug, accessCtx);

      const { result, changed } = db.transaction((tx) => {
        const inserted = tx
          .insert(likeRecord)
          .values({
            targetType: "post",
            targetId: target.id,
            visitorKey,
          })
          .onConflictDoNothing()
          .run();

        if (inserted.changes > 0) {
          const updated = tx
            .update(post)
            .set({ likes: sql`${post.likes} + 1` })
            .where(eq(post.id, target.id))
            .returning({ likes: post.likes })
            .get();
          return {
            result: { likes: updated?.likes ?? target.likes + 1, liked: true },
            changed: true,
          };
        }

        const current = tx
          .select({ likes: post.likes })
          .from(post)
          .where(eq(post.id, target.id))
          .get();
        return {
          result: { likes: current?.likes ?? target.likes, liked: true },
          changed: false,
        };
      }, { behavior: "immediate" });

      if (changed) invalidateDbCache(db, ["postStats"]);
      else acknowledgeDbWrite(db);
      return result;
    },

    unlikePost(
      slug: string,
      visitorKey: string,
      accessCtx?: ContentAccessContext,
    ): LikeResult {
      const target = findPublishedPostBySlug(slug, accessCtx);

      const { result, changed } = db.transaction((tx) => {
        const deleted = tx
          .delete(likeRecord)
          .where(
            and(
              eq(likeRecord.targetType, "post"),
              eq(likeRecord.targetId, target.id),
              eq(likeRecord.visitorKey, visitorKey),
            ),
          )
          .run();

        if (deleted.changes > 0) {
          const updated = tx
            .update(post)
            .set({ likes: sql`MAX(0, ${post.likes} - 1)` })
            .where(eq(post.id, target.id))
            .returning({ likes: post.likes })
            .get();
          return {
            result: {
              likes: updated?.likes ?? Math.max(0, target.likes - 1),
              liked: false,
            },
            changed: true,
          };
        }

        const current = tx
          .select({ likes: post.likes })
          .from(post)
          .where(eq(post.id, target.id))
          .get();
        return {
          result: { likes: current?.likes ?? target.likes, liked: false },
          changed: false,
        };
      }, { behavior: "immediate" });

      if (changed) invalidateDbCache(db, ["postStats"]);
      else acknowledgeDbWrite(db);
      return result;
    },

    getMemoLikedIds(memoIds: number[], visitorKey: string): number[] {
      if (memoIds.length === 0) return [];
      return db
        .select({ targetId: likeRecord.targetId })
        .from(likeRecord)
        .where(
          and(
            eq(likeRecord.targetType, "memo"),
            eq(likeRecord.visitorKey, visitorKey),
            inArray(likeRecord.targetId, memoIds),
          ),
        )
        .all()
        .map((r) => r.targetId);
    },

    likeMemo(
      memoId: number,
      visitorKey: string,
      accessCtx?: ContentAccessContext,
    ): LikeResult {
      const target = db
        .select({
          id: memo.id,
          likes: memo.likes,
          visibility: memo.visibility,
          accessPasswordHash: memo.accessPasswordHash,
        })
        .from(memo)
        .where(and(eq(memo.id, memoId), eq(memo.isPublic, true)))
        .get();
      if (!target) throw errors.notFound("碎碎念不存在");
      if (
        target.visibility !== "public" &&
        (!accessCtx ||
          !hasContentAccess({
            targetType: "memo",
            id: target.id,
            visibility: target.visibility,
            accessPasswordHash: target.accessPasswordHash,
            context: accessCtx,
          }))
      ) {
        throw errors.forbidden("该碎碎念已加密或仅登录可见，请先解锁后再互动");
      }

      const { result, changed } = db.transaction((tx) => {
        const inserted = tx
          .insert(likeRecord)
          .values({
            targetType: "memo",
            targetId: target.id,
            visitorKey,
          })
          .onConflictDoNothing()
          .run();

        if (inserted.changes > 0) {
          const updated = tx
            .update(memo)
            .set({ likes: sql`${memo.likes} + 1` })
            .where(eq(memo.id, target.id))
            .returning({ likes: memo.likes })
            .get();
          return {
            result: { likes: updated?.likes ?? target.likes + 1, liked: true },
            changed: true,
          };
        }

        const current = tx
          .select({ likes: memo.likes })
          .from(memo)
          .where(eq(memo.id, target.id))
          .get();
        return {
          result: { likes: current?.likes ?? target.likes, liked: true },
          changed: false,
        };
      }, { behavior: "immediate" });

      if (changed) invalidateDbCache(db, ["memos"]);
      else acknowledgeDbWrite(db);
      return result;
    },

    unlikeMemo(
      memoId: number,
      visitorKey: string,
      accessCtx?: ContentAccessContext,
    ): LikeResult {
      const target = db
        .select({
          id: memo.id,
          likes: memo.likes,
          visibility: memo.visibility,
          accessPasswordHash: memo.accessPasswordHash,
        })
        .from(memo)
        .where(and(eq(memo.id, memoId), eq(memo.isPublic, true)))
        .get();
      if (!target) throw errors.notFound("碎碎念不存在");
      if (
        target.visibility !== "public" &&
        (!accessCtx ||
          !hasContentAccess({
            targetType: "memo",
            id: target.id,
            visibility: target.visibility,
            accessPasswordHash: target.accessPasswordHash,
            context: accessCtx,
          }))
      ) {
        throw errors.forbidden("该碎碎念已加密或仅登录可见，请先解锁后再互动");
      }

      const { result, changed } = db.transaction((tx) => {
        const deleted = tx
          .delete(likeRecord)
          .where(
            and(
              eq(likeRecord.targetType, "memo"),
              eq(likeRecord.targetId, target.id),
              eq(likeRecord.visitorKey, visitorKey),
            ),
          )
          .run();

        if (deleted.changes > 0) {
          const updated = tx
            .update(memo)
            .set({ likes: sql`MAX(0, ${memo.likes} - 1)` })
            .where(eq(memo.id, target.id))
            .returning({ likes: memo.likes })
            .get();
          return {
            result: {
              likes: updated?.likes ?? Math.max(0, target.likes - 1),
              liked: false,
            },
            changed: true,
          };
        }

        const current = tx
          .select({ likes: memo.likes })
          .from(memo)
          .where(eq(memo.id, target.id))
          .get();
        return {
          result: { likes: current?.likes ?? target.likes, liked: false },
          changed: false,
        };
      }, { behavior: "immediate" });

      if (changed) invalidateDbCache(db, ["memos"]);
      else acknowledgeDbWrite(db);
      return result;
    },

    getSiteViewStats(now = new Date()): SiteViewsStats {
      const day = utcDayKey(now);
      return getDbCache(db).getOrCompute(
        ["stats"],
        `stats:siteViews:${day}`,
        () => {
          const metrics = db
            .select({ key: siteMetric.key, value: siteMetric.value })
            .from(siteMetric)
            .where(
              inArray(siteMetric.key, [
                TOTAL_VIEWS_METRIC_KEY,
                TOTAL_VISITORS_METRIC_KEY,
              ]),
            )
            .all();
          const metricMap = new Map(metrics.map((m) => [m.key, m.value]));

          const todayRow = db
            .select({
              views: count(),
              visitors: countDistinct(siteVisit.visitorKey),
            })
            .from(siteVisit)
            .where(eq(siteVisit.day, day))
            .get();

          return {
            totalViews: metricMap.get(TOTAL_VIEWS_METRIC_KEY) ?? 0,
            todayViews: todayRow?.views ?? 0,
            totalVisitors: metricMap.get(TOTAL_VISITORS_METRIC_KEY) ?? 0,
            todayVisitors: todayRow?.visitors ?? 0,
          };
        },
      );
    },

    /**
     * Records a lightweight privacy-friendly visit per (path, visitorKey, UTC day)
     * with referrer host and device bucket, updating PV/UV metrics atomically.
     */
    recordSiteView(
      rawPath: string,
      visitorKey: string,
      now = new Date(),
      meta: SiteVisitMeta = {},
    ): SiteViewRecordResult {
      const path = normalizeVisitPath(rawPath);
      const day = utcDayKey(now);
      const referrerHost = (meta.referrerHost ?? "").trim().slice(0, 120);
      const deviceType: VisitDeviceType = meta.deviceType ?? "desktop";

      const cache = getDbCache(db);
      const statsCacheKey = `stats:siteViews:${day}`;
      // Synchronize external writes BEFORE peeking or acknowledging our own write
      // so out-of-band SQL inserts are never masked by acknowledgeDbWrite().
      const cachedBefore = cache.peek<SiteViewsStats>(["stats"], statsCacheKey);

      const writeRes = db.transaction(
        (tx) => {
          const inserted = tx
            .insert(siteVisit)
            .values({
              path,
              visitorKey,
              day,
              referrerHost,
              deviceType,
              hitCount: 1,
              createdAt: now,
            })
            .onConflictDoNothing()
            .run();

          if (inserted.changes > 0) {
            const visitorRows = tx
              .select({ id: siteVisit.id })
              .from(siteVisit)
              .where(eq(siteVisit.visitorKey, visitorKey))
              .limit(2)
              .all();
            const visitorKnownBefore = visitorRows.length > 1;

            const todayVisitorRows = tx
              .select({ id: siteVisit.id })
              .from(siteVisit)
              .where(
                and(
                  eq(siteVisit.day, day),
                  eq(siteVisit.visitorKey, visitorKey),
                ),
              )
              .limit(2)
              .all();
            const visitorSeenTodayBefore = todayVisitorRows.length > 1;

            const updatedViews = tx
              .insert(siteMetric)
              .values({
                key: TOTAL_VIEWS_METRIC_KEY,
                value: 1,
                updatedAt: now,
              })
              .onConflictDoUpdate({
                target: siteMetric.key,
                set: {
                  value: sql`${siteMetric.value} + 1`,
                  updatedAt: now,
                },
              })
              .returning({ value: siteMetric.value })
              .get();
            const totalViews = updatedViews?.value ?? 1;

            let totalVisitors: number;
            if (!visitorKnownBefore) {
              const updatedVisitors = tx
                .insert(siteMetric)
                .values({
                  key: TOTAL_VISITORS_METRIC_KEY,
                  value: 1,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: siteMetric.key,
                  set: {
                    value: sql`${siteMetric.value} + 1`,
                    updatedAt: now,
                  },
                })
                .returning({ value: siteMetric.value })
                .get();
              totalVisitors = updatedVisitors?.value ?? 1;
            } else {
              const existingVisitors = tx
                .select({ value: siteMetric.value })
                .from(siteMetric)
                .where(eq(siteMetric.key, TOTAL_VISITORS_METRIC_KEY))
                .get();
              totalVisitors = existingVisitors?.value ?? 0;
            }

            return {
              counted: true as const,
              totalViews,
              totalVisitors,
              visitorSeenTodayBefore,
            };
          }

          tx.update(siteVisit)
            .set({ hitCount: sql`${siteVisit.hitCount} + 1` })
            .where(
              and(
                eq(siteVisit.path, path),
                eq(siteVisit.visitorKey, visitorKey),
                eq(siteVisit.day, day),
              ),
            )
            .run();

          return { counted: false as const };
        },
        { behavior: "immediate" },
      );

      if (!writeRes.counted) {
        acknowledgeDbWrite(db);
        const stats = this.getSiteViewStats(now);
        return {
          ...stats,
          counted: false,
        };
      }

      invalidateDbCache(db, ["stats"]);
      if (cachedBefore) {
        const nextStats: SiteViewsStats = {
          totalViews: writeRes.totalViews,
          todayViews: cachedBefore.todayViews + 1,
          totalVisitors: writeRes.totalVisitors,
          todayVisitors:
            cachedBefore.todayVisitors +
            (writeRes.visitorSeenTodayBefore ? 0 : 1),
        };
        cache.set(["stats"], statsCacheKey, nextStats);
        return {
          ...nextStats,
          counted: true,
        };
      }

      const freshStats = this.getSiteViewStats(now);
      return {
        ...freshStats,
        counted: true,
      };
    },

    getAnalyticsSummary(daysInput = 14, now = new Date()): SiteAnalyticsSummary {
      const days = Math.min(90, Math.max(1, Math.trunc(daysInput)));
      const daySeries = buildDaySeries(days, now);
      const startDay = daySeries[0]!;
      const headline = this.getSiteViewStats(now);

      const dailyRows = db
        .select({
          day: siteVisit.day,
          views: count(),
          visitors: countDistinct(siteVisit.visitorKey),
          hits: sql<number>`COALESCE(SUM(${siteVisit.hitCount}), 0)`,
        })
        .from(siteVisit)
        .where(gte(siteVisit.day, startDay))
        .groupBy(siteVisit.day)
        .all();

      const dailyMap = new Map(dailyRows.map((r) => [r.day, r]));
      const daily: DailyVisitPoint[] = daySeries.map((day) => {
        const row = dailyMap.get(day);
        return {
          day,
          views: row?.views ?? 0,
          visitors: row?.visitors ?? 0,
          hits: Number(row?.hits ?? 0),
        };
      });

      const rangeTotals = db
        .select({
          views: count(),
          visitors: countDistinct(siteVisit.visitorKey),
          hits: sql<number>`COALESCE(SUM(${siteVisit.hitCount}), 0)`,
        })
        .from(siteVisit)
        .where(gte(siteVisit.day, startDay))
        .get();

      const topPageRows = db
        .select({
          path: siteVisit.path,
          views: count(),
          visitors: countDistinct(siteVisit.visitorKey),
          hits: sql<number>`COALESCE(SUM(${siteVisit.hitCount}), 0)`,
        })
        .from(siteVisit)
        .where(gte(siteVisit.day, startDay))
        .groupBy(siteVisit.path)
        .orderBy(desc(count()))
        .limit(12)
        .all();

      const topPages: TopPageStat[] = topPageRows.map((r) => ({
        path: r.path,
        views: r.views,
        visitors: r.visitors,
        hits: Number(r.hits ?? 0),
      }));

      const refRows = db
        .select({
          host: siteVisit.referrerHost,
          views: count(),
          visitors: countDistinct(siteVisit.visitorKey),
        })
        .from(siteVisit)
        .where(gte(siteVisit.day, startDay))
        .groupBy(siteVisit.referrerHost)
        .orderBy(desc(count()))
        .limit(10)
        .all();

      const topReferrers: ReferrerStat[] = refRows.map((r) => ({
        host: r.host || "直接访问",
        views: r.views,
        visitors: r.visitors,
      }));

      const deviceRows = db
        .select({
          device: siteVisit.deviceType,
          views: count(),
          visitors: countDistinct(siteVisit.visitorKey),
        })
        .from(siteVisit)
        .where(gte(siteVisit.day, startDay))
        .groupBy(siteVisit.deviceType)
        .orderBy(desc(count()))
        .all();

      const devices: DeviceStat[] = deviceRows.map((r) => ({
        device: r.device,
        views: r.views,
        visitors: r.visitors,
      }));

      const notFoundRows = db
        .select()
        .from(notFoundLog)
        .orderBy(desc(notFoundLog.hitCount), desc(notFoundLog.lastSeenAt))
        .limit(20)
        .all();

      const topNotFound = notFoundRows.map((r) => ({
        id: r.id,
        path: r.path,
        hitCount: r.hitCount,
        lastReferrerHost: r.lastReferrerHost,
        lastSeenAt: r.lastSeenAt.toISOString(),
      }));

      return {
        days,
        ...headline,
        rangeViews: rangeTotals?.views ?? 0,
        rangeVisitors: rangeTotals?.visitors ?? 0,
        rangeHits: Number(rangeTotals?.hits ?? 0),
        daily,
        topPages,
        topReferrers,
        devices,
        topNotFound,
      };
    },
  };
}
