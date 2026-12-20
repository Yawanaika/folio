import { z } from "zod";

export const importMarkdownInput = z.object({
  conflictStrategy: z.enum(["skip", "overwrite", "duplicate"]).default("skip"),
  files: z
    .array(
      z.object({
        filename: z.string().trim().min(1).max(200),
        content: z.string().min(1).max(500_000),
      }),
    )
    .min(1, "请至少提供一个 Markdown 文件")
    .max(200, "单次最多导入 200 篇文档"),
});

export const importBookmarksInput = z.object({
  format: z.enum(["auto", "json", "html"]).default("auto"),
  content: z.string().trim().min(1, "导入内容不能为空").max(2_000_000),
});

export type ImportMarkdownInput = z.infer<typeof importMarkdownInput>;
export type ImportBookmarksInput = z.infer<typeof importBookmarksInput>;

export interface MarkdownImportSummary {
  created: number;
  updated: number;
  skipped: number;
  failed: Array<{ filename: string; reason: string }>;
}

export interface BookmarkImportSummary {
  created: number;
  skipped: number;
  failed: number;
}
