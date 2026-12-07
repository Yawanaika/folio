import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, updatedAt } from "./columns";

export const githubUser = sqliteTable(
  "github_user",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    githubId: integer("github_id").notNull().unique(),
    login: text("login").notNull(),
    name: text("name").notNull().default(""),
    avatar: text("avatar").notNull().default(""),
    profileUrl: text("profile_url").notNull().default(""),
    bio: text("bio").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_github_user_login").on(t.login)],
);
