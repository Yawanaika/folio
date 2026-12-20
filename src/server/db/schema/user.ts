import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export const user = sqliteTable("user", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull().default("Owner"),
  avatar: text("avatar").notNull().default(""),
  isAdmin: booleanColumn("is_admin", true),
  tokenVersion: integer("token_version").notNull().default(1),
  totpSecretEnc: text("totp_secret_enc").notNull().default(""),
  totpEnabled: booleanColumn("totp_enabled", false),
  totpRecoveryHashesJson: text("totp_recovery_hashes_json").notNull().default("[]"),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
