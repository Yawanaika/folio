import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";
import { series } from "./series";
import { category, tag } from "./taxonomy";

export type PostKind = "post" | "note" | "page";
export type PostMaturity = "seedling" | "budding" | "evergreen";
export type PostStatus = "draft" | "scheduled" | "published" | "archived";
export type ContentVisibility = "public" | "password" | "auth";

export interface PostSnapshotRecord {
  kind: PostKind;
  maturity: PostMaturity | null;
  title: string;
  slug: string;
  summary: string;
  content: string;
  cover: string;
  categoryId: number | null;
  seriesId?: number | null;
  seriesOrder?: number;
  tags: string[];
  status: PostStatus;
  visibility?: ContentVisibility;
  accessHint?: string;
  isPinned: boolean;
  publishedAt: string | null;
  scheduledAt: string | null;
}

export const post = sqliteTable(
  "post",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind").$type<PostKind>().notNull().default("post"),
    maturity: text("maturity").$type<PostMaturity>(),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    summary: text("summary").notNull().default(""),
    content: text("content").notNull().default(""),
    cover: text("cover").notNull().default(""),
    categoryId: integer("category_id").references(() => category.id, {
      onDelete: "set null",
    }),
    seriesId: integer("series_id").references(() => series.id, {
      onDelete: "set null",
    }),
    seriesOrder: integer("series_order").notNull().default(0),
    status: text("status").$type<PostStatus>().notNull().default("draft"),
    visibility: text("visibility")
      .$type<ContentVisibility>()
      .notNull()
      .default("public"),
    accessPasswordHash: text("access_password_hash").notNull().default(""),
    accessHint: text("access_hint").notNull().default(""),
    isPinned: booleanColumn("is_pinned", false),
    views: integer("views").notNull().default(0),
    likes: integer("likes").notNull().default(0),
    wordCount: integer("word_count").notNull().default(0),
    readingTime: integer("reading_time").notNull().default(0),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    scheduledAt: integer("scheduled_at", { mode: "timestamp_ms" }),
    linksIndexed: booleanColumn("links_indexed", false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_post_kind_status_published").on(t.kind, t.status, t.publishedAt),
    index("idx_post_kind_status_pinned_published").on(
      t.kind,
      t.status,
      t.isPinned,
      t.publishedAt,
    ),
    index("idx_post_status_kind_pinned_published_id").on(
      t.status,
      t.kind,
      t.isPinned,
      t.publishedAt,
      t.id,
    ),
    index("idx_post_status_pinned_published_id_kind").on(
      t.status,
      t.isPinned,
      t.publishedAt,
      t.id,
      t.kind,
    ),
    index("idx_post_status_kind_updated_id").on(
      t.status,
      t.kind,
      t.updatedAt,
      t.id,
    ),
    index("idx_post_category_status").on(t.categoryId, t.status),
    index("idx_post_series_order").on(
      t.seriesId,
      t.seriesOrder,
      t.publishedAt,
      t.id,
    ),
    index("idx_post_status_scheduled").on(t.status, t.scheduledAt),
  ],
);

export const postTag = sqliteTable(
  "post_tag",
  {
    postId: integer("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.tagId] }),
    index("idx_post_tag_tag").on(t.tagId),
  ],
);

export const postDraft = sqliteTable("post_draft", {
  postId: integer("post_id")
    .primaryKey()
    .references(() => post.id, { onDelete: "cascade" }),
  snapshotJson: text("snapshot_json", { mode: "json" })
    .$type<PostSnapshotRecord>()
    .notNull(),
  updatedAt: updatedAt(),
});

export const postRevision = sqliteTable(
  "post_revision",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postId: integer("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    snapshotJson: text("snapshot_json", { mode: "json" })
      .$type<PostSnapshotRecord>()
      .notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("idx_post_revision_post_created").on(t.postId, t.createdAt)],
);

export const postLink = sqliteTable(
  "post_link",
  {
    sourcePostId: integer("source_post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    targetPostId: integer("target_post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.sourcePostId, t.targetPostId] }),
    index("idx_post_link_target").on(t.targetPostId),
  ],
);

export const postLinkTarget = sqliteTable(
  "post_link_target",
  {
    sourcePostId: integer("source_post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    targetSlug: text("target_slug").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.sourcePostId, t.targetSlug] }),
    index("idx_post_link_target_slug").on(t.targetSlug, t.sourcePostId),
  ],
);
