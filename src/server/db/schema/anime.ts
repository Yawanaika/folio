import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export const animeItem = sqliteTable(
  "anime_item",
  {
    subjectId: integer("subject_id").primaryKey(),
    subjectType: integer("subject_type").notNull().default(2),
    status: text("status").notNull(),
    name: text("name").notNull(),
    nameCn: text("name_cn").notNull().default(""),
    shortSummary: text("short_summary").notNull().default(""),
    airDate: text("air_date").notNull().default(""),
    airYear: integer("air_year"),
    eps: integer("eps").notNull().default(0),
    epStatus: integer("ep_status").notNull().default(0),
    volumes: integer("volumes").notNull().default(0),
    volStatus: integer("vol_status").notNull().default(0),
    userRate: integer("user_rate").notNull().default(0),
    bgmScore: real("bgm_score").notNull().default(0),
    bgmRank: integer("bgm_rank").notNull().default(0),
    userComment: text("user_comment").notNull().default(""),
    userTagsJson: text("user_tags_json", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    subjectTagsJson: text("subject_tags_json", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    coverLarge: text("cover_large").notNull().default(""),
    coverCommon: text("cover_common").notNull().default(""),
    coverMedium: text("cover_medium").notNull().default(""),
    isPrivate: booleanColumn("is_private", false),
    bgmUpdatedAt: integer("bgm_updated_at", { mode: "timestamp_ms" }).notNull(),
    customNote: text("custom_note").notNull().default(""),
    customCoverUrl: text("custom_cover_url").notNull().default(""),
    badge: text("badge").notNull().default(""),
    pinned: booleanColumn("pinned", false),
    hidden: booleanColumn("hidden", false),
    syncedAt: integer("synced_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_anime_item_status_updated").on(t.status, t.bgmUpdatedAt),
    index("idx_anime_item_type_status_updated").on(
      t.subjectType,
      t.status,
      t.bgmUpdatedAt,
    ),
    index("idx_anime_item_pinned_rate").on(t.pinned, t.userRate, t.bgmUpdatedAt),
    index("idx_anime_item_hidden").on(t.hidden),
  ],
);

export const animeSyncState = sqliteTable("anime_sync_state", {
  id: integer("id").primaryKey(),
  targetUsername: text("target_username").notNull().default(""),
  status: text("status").notNull().default("never"),
  profileJson: text("profile_json", { mode: "json" }).$type<unknown>(),
  statsJson: text("stats_json", { mode: "json" }).$type<unknown>(),
  lastError: text("last_error"),
  syncedAt: integer("synced_at", { mode: "timestamp_ms" }),
  attemptedAt: integer("attempted_at", { mode: "timestamp_ms" }),
  updatedAt: updatedAt(),
});
