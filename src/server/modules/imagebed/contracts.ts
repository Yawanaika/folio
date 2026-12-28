import { z } from "zod";
import type { ImagebedAuthMode, ImageConvertFormat } from "@/server/db/schema";

export const IMAGE_CONVERT_FORMATS = ["original", "webp", "avif"] as const;

export const IMAGEBED_CHANNELS = [
  "default",
  "telegram",
  "cfr2",
  "s3",
  "discord",
  "huggingface",
] as const;

export type ImagebedUploadChannel = (typeof IMAGEBED_CHANNELS)[number];

export const IMAGEBED_BASE_URL_MAX = 2048;
export const IMAGEBED_FOLDER_MAX = 120;

export interface ImagebedSettingsView {
  enabled: boolean;
  baseUrl: string;
  publicBaseUrl: string;
  authMode: ImagebedAuthMode;
  uploadChannel: ImagebedUploadChannel;
  channelName: string;
  uploadFolder: string;
  defaultBlur: boolean;
  convertFormat: ImageConvertFormat;
  convertQuality: number;
  secretConfigured: boolean;
  source: "database" | "env" | "unconfigured";
}

export interface ImagebedRuntimeConfig {
  baseUrl: string;
  publicBaseUrl?: string;
  authMode: ImagebedAuthMode;
  apiSecret: string;
  uploadChannel: ImagebedUploadChannel;
  channelName: string;
  uploadFolder: string;
  defaultBlur?: boolean;
  convertFormat?: ImageConvertFormat;
  convertQuality?: number;
}

/** Syntactic validation; DNS & IP checks are enforced in client.ts. */
export function normalizeImagebedBaseUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.length > IMAGEBED_BASE_URL_MAX) {
    throw new Error("图床地址过长");
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("图床地址需要是完整的 HTTP(S) URL");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("图床地址仅支持 HTTP(S)");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("图床地址不能包含用户名、密码、查询参数或片段");
  }

  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("图床地址不能指向本机或内网域名");
  }

  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("生产环境的图床地址必须使用 HTTPS");
  }

  const cleanedPath = url.pathname.replace(/\/+$/, "");
  if (cleanedPath.toLowerCase().endsWith("/upload")) {
    throw new Error("图床地址请填写服务根地址，不要包含 /upload");
  }
  url.pathname = cleanedPath;
  return url.toString().replace(/\/$/, "");
}

const baseUrlSchema = z
  .string()
  .trim()
  .max(IMAGEBED_BASE_URL_MAX)
  .default("")
  .superRefine((value, ctx) => {
    try {
      normalizeImagebedBaseUrl(value);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message: error instanceof Error ? error.message : "图床地址无效",
      });
    }
  });

/**
 * Normalizes the optional public media base URL / same-origin proxy path prefix.
 * Accepts either a relative path prefix (e.g. `/m` or `/media`) or an absolute
 * `http(s)://` URL prefix (e.g. `https://blog.example.com/m`).
 */
export function normalizePublicBaseUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.length > IMAGEBED_BASE_URL_MAX) {
    throw new Error("对外媒体前缀过长");
  }

  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//")) {
      throw new Error("相对前缀不能以 // 开头");
    }
    if (trimmed.includes("?") || trimmed.includes("#") || trimmed.includes("..")) {
      throw new Error("相对前缀不能包含查询参数、锚点或 ..");
    }
    const cleaned = trimmed.replace(/\/+$/, "");
    if (!cleaned || !/^\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(cleaned)) {
      throw new Error("相对前缀仅支持字母、数字、连字符、下划线和 / 分段，例如 /m");
    }
    return cleaned;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("对外媒体前缀必须是 / 相对路径（如 /m）或完整的 HTTP(S) URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("对外媒体前缀仅支持 HTTP(S) 或 / 相对路径");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("对外媒体前缀不能包含认证信息、查询参数或锚点");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString().replace(/\/$/, "");
}

const publicBaseUrlSchema = z
  .string()
  .trim()
  .max(IMAGEBED_BASE_URL_MAX)
  .optional()
  .default("")
  .superRefine((value, ctx) => {
    try {
      normalizePublicBaseUrl(value);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message: error instanceof Error ? error.message : "对外媒体前缀无效",
      });
    }
  });

const uploadFolderSchema = z
  .string()
  .trim()
  .max(IMAGEBED_FOLDER_MAX, "上传目录最多 120 个字符")
  .regex(
    /^(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/,
    "上传目录仅支持字母、数字、下划线、连字符和 / 分段",
  )
  .default("");

export const imagebedSettingsInput = z.object({
  enabled: z.boolean().default(false),
  baseUrl: baseUrlSchema,
  publicBaseUrl: publicBaseUrlSchema,
  authMode: z.enum(["token", "authCode"]).default("token"),
  apiSecret: z.string().trim().max(4096, "密钥过长").default(""),
  clearApiSecret: z.boolean().default(false),
  uploadChannel: z.enum(IMAGEBED_CHANNELS).default("default"),
  channelName: z.string().trim().max(120).default(""),
  uploadFolder: uploadFolderSchema,
  defaultBlur: z.boolean().default(false),
  convertFormat: z.enum(IMAGE_CONVERT_FORMATS).default("original"),
  convertQuality: z.coerce.number().int().min(40).max(100).default(82),
});

export type ImagebedSettingsInput = z.input<typeof imagebedSettingsInput>;
