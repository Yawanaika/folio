import {
  type AnySQLiteColumn,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";
import { githubUser } from "./github-user";
import { oauthAccount } from "./oauth-account";

export type CommentTargetType = "guestbook" | "post" | "memo" | "photo";
export type CommentStatus = "approved" | "pending" | "spam";

export const comment = sqliteTable(
  "comment",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    targetType: text("target_type").$type<CommentTargetType>().notNull(),
    targetId: integer("target_id").notNull().default(0),
    parentId: integer("parent_id").references((): AnySQLiteColumn => comment.id, {
      onDelete: "cascade",
    }),
    githubUserId: integer("github_user_id").references(() => githubUser.id, {
      onDelete: "set null",
    }),
    oauthAccountId: integer("oauth_account_id").references(
      () => oauthAccount.id,
      { onDelete: "set null" },
    ),
    authorProvider: text("author_provider").notNull().default(""),
    authorProfileUrl: text("author_profile_url").notNull().default(""),
    authorName: text("author_name").notNull(),
    authorEmail: text("author_email").notNull().default(""),
    authorUrl: text("author_url").notNull().default(""),
    authorAvatar: text("author_avatar").notNull().default(""),
    avatarHash: text("avatar_hash").notNull().default(""),
    content: text("content").notNull(),
    status: text("status").$type<CommentStatus>().notNull().default("approved"),
    isAdmin: booleanColumn("is_admin", false),
    visitorKey: text("visitor_key").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_comment_target_status_created").on(
      t.targetType,
      t.targetId,
      t.status,
      t.createdAt,
    ),
    index("idx_comment_target_status_parent_created_id").on(
      t.targetType,
      t.targetId,
      t.status,
      t.parentId,
      t.createdAt,
      t.id,
    ),
    index("idx_comment_status_created").on(t.status, t.createdAt),
    index("idx_comment_parent").on(t.parentId),
    index("idx_comment_github_user").on(t.githubUserId),
    index("idx_comment_oauth_account").on(t.oauthAccountId),
  ],
);

export const commentEmailOptout = sqliteTable("comment_email_optout", {
  emailHash: text("email_hash").primaryKey(),
  createdAt: createdAt(),
});
