import { z } from "zod";
import type { ImagebedAuthMode } from "@/server/db/schema";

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
  authMode: ImagebedAuthMode;
  uploadChannel: ImagebedUploadChannel;
  channelName: string;
  uploadFolder: string;
  secretConfigured: boolean;
  source: "database" | "env" | "unconfigured";
}

export interface ImagebedRuntimeConfig {
  baseUrl: string;
  authMode: ImagebedAuthMode;
  apiSecret: string;
  uploadChannel: ImagebedUploadChannel;
  channelName: string;
  uploadFolder: string;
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
  authMode: z.enum(["token", "authCode"]).default("token"),
  apiSecret: z.string().trim().max(4096, "密钥过长").default(""),
  clearApiSecret: z.boolean().default(false),
  uploadChannel: z.enum(IMAGEBED_CHANNELS).default("default"),
  channelName: z.string().trim().max(120).default(""),
  uploadFolder: uploadFolderSchema,
});

export type ImagebedSettingsInput = z.infer<typeof imagebedSettingsInput>;
