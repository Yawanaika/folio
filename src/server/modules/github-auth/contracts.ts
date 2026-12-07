import { z } from "zod";

const optionalCallbackUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    if (!v) return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "回调地址必须是有效的 http(s):// URL")
  .default("");

export const githubOAuthSettingsInput = z.object({
  enabled: z.boolean().default(false),
  clientId: z.string().trim().max(200).default(""),
  clientSecret: z.string().trim().max(500).default(""),
  clearClientSecret: z.boolean().default(false),
  callbackUrl: optionalCallbackUrlSchema,
});

export type GithubOAuthSettingsInput = z.infer<typeof githubOAuthSettingsInput>;

export interface GithubOAuthSettingsView {
  enabled: boolean;
  clientId: string;
  callbackUrl: string;
  defaultCallbackUrl: string;
  secretConfigured: boolean;
}

export const githubCallbackQuerySchema = z.object({
  code: z.string().trim().min(1, "缺少 GitHub 授权码"),
  state: z.string().trim().min(1, "缺少 OAuth state 校验参数"),
});

export interface GithubPublicUser {
  id: number;
  githubId: number;
  login: string;
  name: string;
  avatar: string;
  profileUrl: string;
  bio: string;
}

export interface GithubAuthStatusResponse {
  configured: boolean;
  user: GithubPublicUser | null;
  adminUser?: {
    displayName: string;
    username: string;
  } | null;
}
