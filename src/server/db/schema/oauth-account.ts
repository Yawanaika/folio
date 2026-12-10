import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { createdAt, updatedAt } from "./columns";
import { user } from "./user";

export type OAuthProviderKey =
  | "github"
  | "google"
  | "x"
  | "telegram"
  | "linuxdo"
  | "steam";

export const oauthAccount = sqliteTable(
  "oauth_account",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    provider: text("provider").$type<OAuthProviderKey>().notNull(),
    providerUserId: text("provider_user_id").notNull(),
    username: text("username").notNull().default(""),
    displayName: text("display_name").notNull().default(""),
    email: text("email").notNull().default(""),
    avatar: text("avatar").notNull().default(""),
    profileUrl: text("profile_url").notNull().default(""),
    bio: text("bio").notNull().default(""),
    adminUserId: integer("admin_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    lastLoginAt: integer("last_login_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uidx_oauth_account_provider_user").on(
      t.provider,
      t.providerUserId,
    ),
    index("idx_oauth_account_admin_user").on(t.adminUserId),
  ],
);
