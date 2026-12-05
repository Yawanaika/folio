import { z } from "zod";
import { NAV_TAB_ICONS, type NavTabIcon } from "@/server/modules/settings/contracts";

const externalUrlSchema = z
  .string()
  .trim()
  .min(1, "外链地址不能为空")
  .max(2048, "外链地址过长")
  .refine((v) => {
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "外链地址必须是合法的 http:// 或 https:// 网址");

export const externalLinksMenuConfigSchema = z.object({
  enabled: z.boolean().default(true),
  label: z
    .string()
    .trim()
    .min(1, "导航入口名称不能为空")
    .max(20, "导航入口名称过长")
    .default("外链"),
  icon: z.enum(NAV_TAB_ICONS).default("none"),
});

export type ExternalLinksMenuConfig = z.infer<
  typeof externalLinksMenuConfigSchema
>;

export const DEFAULT_EXTERNAL_LINKS_MENU_CONFIG: ExternalLinksMenuConfig = {
  enabled: true,
  label: "外链",
  icon: "none",
};

export const createExternalLinkInput = z.object({
  title: z.string().trim().min(1, "外链名称不能为空").max(40, "外链名称过长"),
  url: externalUrlSchema,
  description: z.string().trim().max(120, "简介不能超过 120 字").default(""),
  icon: z.enum(NAV_TAB_ICONS).default("link"),
  groupName: z.string().trim().max(24, "分组名过长").default(""),
  openInNewTab: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(-9999).max(9999).default(0),
  isVisible: z.boolean().default(true),
});

export const updateExternalLinkInput = createExternalLinkInput.partial();

export type CreateExternalLinkInput = z.infer<typeof createExternalLinkInput>;
export type UpdateExternalLinkInput = z.infer<typeof updateExternalLinkInput>;

export interface ExternalLinkDto {
  id: number;
  title: string;
  url: string;
  description: string;
  icon: NavTabIcon;
  groupName: string;
  openInNewTab: boolean;
  sortOrder: number;
  isVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicExternalLinksView {
  config: ExternalLinksMenuConfig;
  items: ExternalLinkDto[];
}
