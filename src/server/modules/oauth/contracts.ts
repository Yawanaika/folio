import { z } from "zod";

export const OAUTH_PROVIDERS = [
  "github",
  "google",
  "x",
  "telegram",
  "linuxdo",
  "steam",
] as const;

export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const oauthProviderSchema = z.enum(OAUTH_PROVIDERS);

export const OAUTH_PROVIDER_LABELS: Record<OAuthProvider, string> = {
  github: "GitHub",
  google: "Google",
  x: "X",
  telegram: "Telegram",
  linuxdo: "LINUX DO",
  steam: "Steam",
};

export const oauthLoginIntentSchema = z.enum([
  "visitor",
  "admin",
  "bind_admin",
]);
export type OAuthLoginIntent = z.infer<typeof oauthLoginIntentSchema>;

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

export const oauthProviderSettingsInput = z.object({
  enabled: z.boolean().default(false),
  clientId: z.string().trim().max(240).default(""),
  clientSecret: z.string().trim().max(600).default(""),
  clearClientSecret: z.boolean().default(false),
  callbackUrl: optionalCallbackUrlSchema,
});

export type OAuthProviderSettingsInput = z.infer<
  typeof oauthProviderSettingsInput
>;

export const saveOAuthSettingsInput = z.object({
  provider: oauthProviderSchema,
  enabled: z.boolean().default(false),
  clientId: z.string().trim().max(240).default(""),
  clientSecret: z.string().trim().max(600).default(""),
  clearClientSecret: z.boolean().default(false),
  callbackUrl: optionalCallbackUrlSchema,
});

export interface OAuthProviderSettingsView {
  provider: OAuthProvider;
  label: string;
  enabled: boolean;
  clientId: string;
  callbackUrl: string;
  defaultCallbackUrl: string;
  secretConfigured: boolean;
  telegramBotId?: string;
}

export interface OAuthPublicProviderInfo {
  provider: OAuthProvider;
  label: string;
  telegramBotUsername?: string;
  telegramBotId?: string;
}

export interface OAuthPublicUser {
  id: number;
  provider: OAuthProvider;
  providerUserId: string;
  username: string;
  displayName: string;
  avatar: string;
  profileUrl: string;
  bio: string;
}

export interface OAuthAdminBindingDto {
  id: number;
  provider: OAuthProvider;
  providerLabel: string;
  providerUserId: string;
  username: string;
  displayName: string;
  email: string;
  avatar: string;
  profileUrl: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface OAuthStatusResponse {
  providers: OAuthPublicProviderInfo[];
  allowGuestComments: boolean;
  user: OAuthPublicUser | null;
  adminUser: {
    id: number;
    displayName: string;
    username: string;
  } | null;
}

export const telegramAuthPayloadSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
  first_name: z.string().max(120).optional().default(""),
  last_name: z.string().max(120).optional().default(""),
  username: z.string().max(120).optional().default(""),
  photo_url: z.string().max(1024).optional().default(""),
  auth_date: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
  hash: z.string().regex(/^[0-9a-f]{64}$/i, "Telegram 签名格式无效"),
});

export type TelegramAuthPayload = z.infer<typeof telegramAuthPayloadSchema>;

/**
 * Resolves a safe same-origin relative redirect path so OAuth callbacks cannot
 * be abused for open redirects (including WHATWG URL control-char stripping
 * such as `/\t/evil.com` -> `//evil.com`).
 */
export function sanitizeReturnTo(raw: string | null | undefined, fallback = "/"): string {
  const value = (raw ?? "").trim();
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(value, "https://folio.invalid");
    if (parsed.origin !== "https://folio.invalid") {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`.slice(0, 512);
  } catch {
    return fallback;
  }
}

/**
 * Builds the canonical public profile URL for providers that have public user
 * profiles (X, Telegram with username, LINUX DO, GitHub). Google has no public
 * profile homepage so it intentionally returns an empty string.
 */
export function buildProviderProfileUrl(
  provider: OAuthProvider,
  username: string,
  explicitUrl = "",
): string {
  const cleanUser = username.trim().replace(/^@/, "");
  const cleanExplicit = explicitUrl.trim();
  switch (provider) {
    case "github":
      if (cleanExplicit && /^https?:\/\//i.test(cleanExplicit)) {
        return cleanExplicit;
      }
      return cleanUser ? `https://github.com/${encodeURIComponent(cleanUser)}` : "";
    case "x":
      return cleanUser ? `https://x.com/${encodeURIComponent(cleanUser)}` : "";
    case "telegram":
      return cleanUser ? `https://t.me/${encodeURIComponent(cleanUser)}` : "";
    case "linuxdo":
      return cleanUser
        ? `https://linux.do/u/${encodeURIComponent(cleanUser)}`
        : "";
    case "steam":
      if (cleanExplicit && /^https?:\/\//i.test(cleanExplicit)) {
        return cleanExplicit;
      }
      if (!cleanUser) return "";
      return /^\d{17}$/.test(cleanUser)
        ? `https://steamcommunity.com/profiles/${cleanUser}`
        : `https://steamcommunity.com/id/${encodeURIComponent(cleanUser)}`;
    case "google":
      return "";
  }
}
