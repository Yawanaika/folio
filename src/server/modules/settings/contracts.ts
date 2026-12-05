import { z } from "zod";

const settingKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9][a-z0-9._-]*$/, "配置键仅支持小写字母、数字、点、连字符和下划线");

export const upsertSettingsInput = z.object({
  settings: z
    .record(settingKeySchema, z.unknown())
    .refine((obj) => Object.keys(obj).length > 0, {
      message: "至少提供一项配置",
    }),
});

export type UpsertSettingsInput = z.infer<typeof upsertSettingsInput>;

export interface SiteSettingItem {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface PublicSiteSettings {
  title: string;
  subtitle: string;
  author: string;
  language: string;
  extra: Record<string, unknown>;
}
