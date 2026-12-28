import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export type FriendLinkStatus = "approved" | "pending" | "rejected";

export const friendLink = sqliteTable(
  "friend_link",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    avatar: text("avatar").notNull().default(""),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("友邻"),
    rssUrl: text("rss_url").notNull().default(""),
    rssLastSyncedAt: integer("rss_last_synced_at", { mode: "timestamp_ms" }),
    rssLastError: text("rss_last_error").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: booleanColumn("is_visible", true),
    status: text("status")
      .$type<FriendLinkStatus>()
      .notNull()
      .default("approved"),
    applicantEmail: text("applicant_email").notNull().default(""),
    reviewNote: text("review_note").notNull().default(""),
    lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
    lastStatusCode: integer("last_status_code"),
    lastCheckOk: integer("last_check_ok", { mode: "boolean" }),
    lastCheckError: text("last_check_error").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_friend_link_visible_sort").on(t.isVisible, t.sortOrder),
    index("idx_friend_link_status_sort").on(
      t.status,
      t.isVisible,
      t.sortOrder,
    ),
  ],
);

export const friendFeedItem = sqliteTable(
  "friend_feed_item",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    friendId: integer("friend_id")
      .notNull()
      .references(() => friendLink.id, { onDelete: "cascade" }),
    guid: text("guid").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    summary: text("summary").notNull().default(""),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }).notNull(),
    fetchedAt: createdAt("fetched_at"),
  },
  (t) => [
    uniqueIndex("uq_friend_feed_item_friend_guid").on(t.friendId, t.guid),
    index("idx_friend_feed_published").on(t.publishedAt, t.id),
  ],
);
