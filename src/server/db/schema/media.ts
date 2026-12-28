import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export type ImagebedAuthMode = "token" | "authCode";
export type ImageConvertFormat = "original" | "webp" | "avif";

/**
 * Metadata ledger of images uploaded through Folio to the self-hosted
 * CloudFlare-ImgBed instance.
 */
export const media = sqliteTable(
  "media",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    storage: text("storage").notNull().default("imagebed"),
    remotePath: text("remote_path").notNull().unique(),
    url: text("url").notNull(),
    uploadChannel: text("upload_channel").notNull().default("default"),
    uploadFolder: text("upload_folder").notNull().default(""),
    mime: text("mime").notNull(),
    width: integer("width").notNull().default(0),
    height: integer("height").notNull().default(0),
    sizeBytes: integer("size_bytes").notNull().default(0),
    isBlurred: booleanColumn("is_blurred", false),
    createdAt: createdAt(),
  },
  (t) => [
    index("idx_media_created_at").on(t.createdAt),
    index("idx_media_is_blurred").on(t.isBlurred),
    index("idx_media_storage_created_id").on(t.storage, t.createdAt, t.id),
  ],
);

/**
 * Single-row (id = 1) runtime configuration for CloudFlare-ImgBed.
 * `apiSecretEnc` stores the API token or authCode encrypted with AES-256-GCM.
 */
export const imagebedSetting = sqliteTable("imagebed_setting", {
  id: integer("id").primaryKey(),
  enabled: booleanColumn("enabled", false),
  baseUrl: text("base_url").notNull().default(""),
  publicBaseUrl: text("public_base_url").notNull().default(""),
  authMode: text("auth_mode")
    .$type<ImagebedAuthMode>()
    .notNull()
    .default("token"),
  apiSecretEnc: text("api_secret_enc").notNull().default(""),
  uploadChannel: text("upload_channel").notNull().default("default"),
  channelName: text("channel_name").notNull().default(""),
  uploadFolder: text("upload_folder").notNull().default(""),
  defaultBlur: booleanColumn("default_blur", false),
  convertFormat: text("convert_format")
    .$type<ImageConvertFormat>()
    .notNull()
    .default("original"),
  convertQuality: integer("convert_quality").notNull().default(82),
  updatedAt: updatedAt(),
});
