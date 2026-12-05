import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { createdAt } from "./columns";
import { post } from "./post";

export type LikeTargetType = "post";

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
