import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { createdAt, updatedAt } from "./columns";
import { post } from "./post";

export type LikeTargetType = "post" | "memo";
export type VisitDeviceType = "desktop" | "mobile" | "tablet";

/**
 * Deduplicates likes per (targetType, targetId, visitorKey) so counters cannot
 * be inflated by repeated requests.
 */
export const likeRecord = sqliteTable(
  "like_record",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    targetType: text("target_type").$type<LikeTargetType>().notNull(),
    targetId: integer("target_id").notNull(),
    visitorKey: text("visitor_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_like_record_target_visitor").on(
      t.targetType,
      t.targetId,
      t.visitorKey,
    ),
    index("idx_like_record_created").on(t.createdAt),
  ],
);

/**
 * Deduplicates post views per visitor per calendar day (UTC YYYY-MM-DD).
 */
export const postView = sqliteTable(
  "post_view",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postId: integer("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    visitorKey: text("visitor_key").notNull(),
    day: text("day").notNull(),
  },
  (t) => [
    uniqueIndex("uq_post_view_post_visitor_day").on(
      t.postId,
      t.visitorKey,
      t.day,
    ),
    index("idx_post_view_day").on(t.day),
  ],
);

/**
 * Deduplicates site-wide page visits per (path, visitorKey, UTC day).
 */
export const siteVisit = sqliteTable(
  "site_visit",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    path: text("path").notNull(),
    visitorKey: text("visitor_key").notNull(),
    day: text("day").notNull(),
    referrerHost: text("referrer_host").notNull().default(""),
    deviceType: text("device_type")
      .$type<VisitDeviceType>()
      .notNull()
      .default("desktop"),
    hitCount: integer("hit_count").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_site_visit_path_visitor_day").on(
      t.path,
      t.visitorKey,
      t.day,
    ),
    index("idx_site_visit_day").on(t.day),
    index("idx_site_visit_day_visitor").on(t.day, t.visitorKey),
    index("idx_site_visit_visitor").on(t.visitorKey),
    index("idx_site_visit_path").on(t.path),
    index("idx_site_visit_referrer").on(t.referrerHost),
  ],
);

/**
 * Atomic counters for site-wide metrics (e.g. total_views).
 */
export const siteMetric = sqliteTable("site_metric", {
  key: text("key").primaryKey(),
  value: integer("value").notNull().default(0),
  updatedAt: updatedAt(),
});
