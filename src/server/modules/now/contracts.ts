import { z } from "zod";

const optionalLinkSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => {
    if (!v) return true;
    if (v.startsWith("/")) return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "链接必须以 / 或 http(s):// 开头")
  .default("");

export const nowEntrySchema = z.object({
  id: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1, "条目标题不能为空").max(120),
  note: z.string().trim().max(300).default(""),
  status: z.string().trim().max(30).default(""),
  url: optionalLinkSchema,
});

export type NowEntry = z.infer<typeof nowEntrySchema>;

export const nowSectionSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1, "分组标题不能为空").max(40),
  subtitle: z.string().trim().max(80).default(""),
  items: z.array(nowEntrySchema).max(20).default([]),
});

export type NowSection = z.infer<typeof nowSectionSchema>;

export const nowPageConfigSchema = z.object({
  title: z.string().trim().min(1, "页面标题不能为空").max(60).default("此刻 · Now"),
  subtitle: z
    .string()
    .trim()
    .max(200)
    .default("记录最近在忙什么、在学什么、在读什么与在玩什么。"),
  location: z.string().trim().max(60).default(""),
  status: z.string().trim().max(120).default(""),
  sections: z.array(nowSectionSchema).max(8).default([]),
  markdown: z.string().max(20000).default(""),
  updatedAt: z.string().optional(),
});

export type NowPageConfig = z.infer<typeof nowPageConfigSchema>;

export const DEFAULT_NOW_PAGE_CONFIG: NowPageConfig = {
  title: "此刻 · Now",
  subtitle: "记录最近在忙什么、在学什么、在读什么与在玩什么。",
  location: "",
  status: "专注写作、打磨产品与认真生活",
  sections: [
    {
      id: "doing",
      label: "在忙什么",
      subtitle: "Focusing",
      items: [
        {
          id: "doing-1",
          title: "持续打磨个人书房与数字花园",
          note: "整理日常写作流、书签收藏与碎碎念记录。",
          status: "进行中",
          url: "",
        },
      ],
    },
    {
      id: "learning",
      label: "在学什么",
      subtitle: "Learning",
      items: [
        {
          id: "learning-1",
          title: "系统架构与本地优先软件设计",
          note: "深入研究 SQLite 性能优化与简洁工程实践。",
          status: "研读中",
          url: "",
        },
      ],
    },
    {
      id: "reading",
      label: "在读什么",
      subtitle: "Reading",
      items: [],
    },
    {
      id: "playing",
      label: "在玩什么",
      subtitle: "Playing",
      items: [],
    },
  ],
  markdown: "",
  updatedAt: "",
};
