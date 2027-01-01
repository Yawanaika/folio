import { z } from "zod";
import type { RedirectStatusCode } from "@/server/db/schema";

const RESERVED_SOURCE_PREFIXES = ["/admin", "/api", "/_next", "/m/"];

export function normalizeRedirectSourcePath(raw: string): string {
  let clean = raw.trim();
  if (!clean) return "";
  if (!clean.startsWith("/")) {
    clean = `/${clean}`;
  }
  clean = clean.replace(/\/{2,}/g, "/");
  if (clean.length > 1 && clean.endsWith("/")) {
    clean = clean.slice(0, -1);
  }
  return clean.toLowerCase();
}

const sourcePathSchema = z
  .string()
  .trim()
  .min(1, "源路径不能为空")
  .max(240, "源路径过长")
  .transform(normalizeRedirectSourcePath)
  .refine((v) => v.startsWith("/") && v.length > 1, "源路径不能为根路径 /")
  .refine(
    (v) =>
      !v.includes("?") &&
      !v.includes("#") &&
      !v.includes("\\") &&
      !/[\s\r\n\0]/.test(v),
    "源路径不能包含空格、反斜杠、控制字符、查询参数或锚点",
  )
  .refine(
    (v) => !RESERVED_SOURCE_PREFIXES.some((prefix) => v === prefix || v.startsWith(`${prefix}/`) || (prefix.endsWith("/") && v.startsWith(prefix))),
    "不可覆盖系统保留路径（/admin、/api、/_next、/m）",
  );

export function isSafeRedirectTarget(value: string): boolean {
  if (/[\r\n\0]/.test(value)) return false;
  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.startsWith("/\\");
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const targetUrlSchema = z
  .string()
  .trim()
  .min(1, "目标地址不能为空")
  .max(2048, "目标地址过长")
  .refine(isSafeRedirectTarget, "目标地址必须为合法的站内路径或 http(s):// 地址");

export const createRedirectInput = z
  .object({
    sourcePath: sourcePathSchema,
    targetUrl: targetUrlSchema,
    statusCode: z.coerce
      .number()
      .refine((n): n is RedirectStatusCode => n === 301 || n === 302, {
        message: "状态码仅支持 301 或 302",
      })
      .default(301),
    isEnabled: z.boolean().default(true),
    note: z.string().trim().max(200).default(""),
  })
  .refine(
    (v) =>
      normalizeRedirectSourcePath(v.targetUrl) !== v.sourcePath,
    { message: "源路径与目标路径不能相同（避免循环重定向）", path: ["targetUrl"] },
  );

export const updateRedirectInput = z
  .object({
    sourcePath: sourcePathSchema.optional(),
    targetUrl: targetUrlSchema.optional(),
    statusCode: z.coerce
      .number()
      .refine((n): n is RedirectStatusCode => n === 301 || n === 302, {
        message: "状态码仅支持 301 或 302",
      })
      .optional(),
    isEnabled: z.boolean().optional(),
    note: z.string().trim().max(200).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "至少提供一个修改字段",
  });

export type CreateRedirectInput = z.infer<typeof createRedirectInput>;
export type UpdateRedirectInput = z.infer<typeof updateRedirectInput>;

export interface RedirectRuleDto {
  id: number;
  sourcePath: string;
  targetUrl: string;
  statusCode: RedirectStatusCode;
  hitCount: number;
  isEnabled: boolean;
  note: string;
  lastHitAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotFoundLogDto {
  id: number;
  path: string;
  hitCount: number;
  lastReferrerHost: string;
  firstSeenAt: string;
  lastSeenAt: string;
}
