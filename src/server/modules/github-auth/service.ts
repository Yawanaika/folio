import "server-only";
import { eq } from "drizzle-orm";
import { GITHUB_COOKIE } from "@/server/auth/constants";
import { readCookieFromRequest } from "@/server/auth/cookies";
import { signGithubToken, verifyGithubToken } from "@/server/auth/session";
import type { AppDatabase } from "@/server/db/client";
import { githubUser, siteSetting } from "@/server/db/schema";
import { env, getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import {
  githubOAuthSettingsInput,
  type GithubOAuthSettingsInput,
  type GithubOAuthSettingsView,
  type GithubPublicUser,
} from "./contracts";
import { decryptGithubSecret, encryptGithubSecret } from "./secrets";

const GITHUB_OAUTH_SETTING_KEY = "private.githubOauth";

interface StoredGithubOAuthConfig {
  enabled: boolean;
  clientId: string;
  clientSecretEnc: string;
  callbackUrl: string;
}

interface RuntimeGithubOAuthConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
}

interface GithubApiProfile {
  id?: unknown;
  login?: unknown;
  name?: unknown;
  avatar_url?: unknown;
  html_url?: unknown;
  bio?: unknown;
}

export interface GithubAuthOptions {
  siteUrl?: string;
  fetchImpl?: typeof fetch;
}

function toPublicUser(row: typeof githubUser.$inferSelect): GithubPublicUser {
  return {
    id: row.id,
    githubId: row.githubId,
    login: row.login,
    name: row.name,
    avatar: row.avatar,
    profileUrl: row.profileUrl || `https://github.com/${row.login}`,
    bio: row.bio,
  };
}

function parseStoredConfig(raw: unknown): StoredGithubOAuthConfig {
  if (typeof raw !== "object" || raw === null) {
    return {
      enabled: false,
      clientId: "",
      clientSecretEnc: "",
      callbackUrl: "",
    };
  }
  const obj = raw as Record<string, unknown>;
  return {
    enabled: obj.enabled === true,
    clientId: typeof obj.clientId === "string" ? obj.clientId.trim() : "",
    clientSecretEnc:
      typeof obj.clientSecretEnc === "string" ? obj.clientSecretEnc : "",
    callbackUrl:
      typeof obj.callbackUrl === "string" ? obj.callbackUrl.trim() : "",
  };
}

export function createGithubAuthService(
  db: AppDatabase,
  options: GithubAuthOptions = {},
) {
  const siteUrl = (options.siteUrl ?? getPublicSiteUrl()).replace(/\/+$/, "");
  const defaultCallbackUrl = `${siteUrl}/api/auth/github/callback`;
  const fetchImpl = options.fetchImpl ?? fetch;

  function readStored(): StoredGithubOAuthConfig {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, GITHUB_OAUTH_SETTING_KEY))
      .get();
    return parseStoredConfig(row?.valueJson);
  }

  function toSettingsView(
    stored: StoredGithubOAuthConfig,
  ): GithubOAuthSettingsView {
    return {
      enabled: stored.enabled,
      clientId: stored.clientId,
      callbackUrl: stored.callbackUrl,
      defaultCallbackUrl,
      secretConfigured: stored.clientSecretEnc.length > 0,
    };
  }

  function getRuntimeConfig(): RuntimeGithubOAuthConfig | null {
    const stored = readStored();
    if (!stored.enabled || !stored.clientId || !stored.clientSecretEnc) {
      return null;
    }
    return {
      clientId: stored.clientId,
      clientSecret: decryptGithubSecret(stored.clientSecretEnc),
      callbackUrl: stored.callbackUrl || defaultCallbackUrl,
    };
  }

  function findById(id: number): typeof githubUser.$inferSelect | null {
    return (
      db.select().from(githubUser).where(eq(githubUser.id, id)).get() ?? null
    );
  }

  async function userFromToken(
    token: string,
  ): Promise<GithubPublicUser | null> {
    const claims = await verifyGithubToken(token);
    if (!claims) return null;
    const id = Number(claims.sub);
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    const row = findById(id);
    return row ? toPublicUser(row) : null;
  }

  return {
    getSettings(): GithubOAuthSettingsView {
      return toSettingsView(readStored());
    },

    saveSettings(input: GithubOAuthSettingsInput): GithubOAuthSettingsView {
      const parsed = githubOAuthSettingsInput.parse(input);
      const current = readStored();

      if (parsed.clearClientSecret && parsed.clientSecret) {
        throw errors.validation("清除密钥时不能同时提交新的 Client Secret");
      }

      const clientSecretEnc = parsed.clearClientSecret
        ? ""
        : parsed.clientSecret
          ? encryptGithubSecret(parsed.clientSecret)
          : current.clientSecretEnc;

      const enabled = parsed.clearClientSecret ? false : parsed.enabled;
      const clientId = parsed.clientId.trim();
      const callbackUrl = parsed.callbackUrl.trim();

      if (enabled) {
        if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) {
          throw errors.validation(
            "请先配置至少 32 个字符的 AUTH_SECRET，再启用 GitHub 登录",
          );
        }
        if (!clientId || !clientSecretEnc) {
          throw errors.validation(
            "启用 GitHub 登录前必须填写 Client ID 和 Client Secret",
          );
        }
      }

      const next: StoredGithubOAuthConfig = {
        enabled,
        clientId,
        clientSecretEnc,
        callbackUrl,
      };
      const now = new Date();
      db.insert(siteSetting)
        .values({
          key: GITHUB_OAUTH_SETTING_KEY,
          valueJson: next,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: siteSetting.key,
          set: { valueJson: next, updatedAt: now },
        })
        .run();

      return toSettingsView(next);
    },

    isConfigured(): boolean {
      const stored = readStored();
      return Boolean(
        stored.enabled && stored.clientId && stored.clientSecretEnc,
      );
    },

    loginUrl(state: string): string {
      const cfg = getRuntimeConfig();
      if (!cfg) {
        throw errors.badRequest(
          "GitHub 登录未开启，请先在管理后台「站点与图床设置」中配置并开启",
        );
      }
      const url = new URL("https://github.com/login/oauth/authorize");
      url.searchParams.set("client_id", cfg.clientId);
      url.searchParams.set("scope", "read:user");
      url.searchParams.set("redirect_uri", cfg.callbackUrl);
      url.searchParams.set("state", state);
      return url.toString();
    },

    async handleCallback(code: string): Promise<{
      token: string;
      user: GithubPublicUser;
      redirectUrl: string;
    }> {
      const cfg = getRuntimeConfig();
      if (!cfg) {
        throw errors.badRequest("GitHub 登录未开启或配置不完整");
      }

      const tokenRes = await fetchImpl(
        "https://github.com/login/oauth/access_token",
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "User-Agent": "Folio",
          },
          body: JSON.stringify({
            client_id: cfg.clientId,
            client_secret: cfg.clientSecret,
            code,
            redirect_uri: cfg.callbackUrl,
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!tokenRes.ok) {
        throw errors.upstream("GitHub 授权验证失败，请稍后重试");
      }

      const tokenData = (await tokenRes.json()) as {
        access_token?: unknown;
        error_description?: unknown;
      };
      if (
        typeof tokenData.access_token !== "string" ||
        !tokenData.access_token
      ) {
        const msg =
          typeof tokenData.error_description === "string"
            ? tokenData.error_description
            : "GitHub 授权码无效或已过期";
        throw errors.badRequest(msg);
      }

      const profileRes = await fetchImpl("https://api.github.com/user", {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${tokenData.access_token}`,
          "User-Agent": "Folio",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!profileRes.ok) {
        throw errors.upstream("获取 GitHub 用户信息失败");
      }

      const profile = (await profileRes.json()) as GithubApiProfile;
      const ghId = Number(profile.id);
      const login =
        typeof profile.login === "string" ? profile.login.trim() : "";
      if (!Number.isSafeInteger(ghId) || ghId <= 0 || !login) {
        throw errors.badRequest("GitHub 返回的用户资料不完整");
      }

      const displayName =
        typeof profile.name === "string" ? profile.name.trim().slice(0, 80) : "";
      const avatar =
        typeof profile.avatar_url === "string"
          ? profile.avatar_url.trim().slice(0, 1000)
          : "";
      const profileUrl =
        typeof profile.html_url === "string" &&
        /^https?:\/\//i.test(profile.html_url.trim())
          ? profile.html_url.trim().slice(0, 500)
          : `https://github.com/${login}`;
      const bio =
        typeof profile.bio === "string" ? profile.bio.trim().slice(0, 300) : "";

      const now = new Date();
      const row = db
        .insert(githubUser)
        .values({
          githubId: ghId,
          login,
          name: displayName,
          avatar,
          profileUrl,
          bio,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: githubUser.githubId,
          set: {
            login,
            name: displayName,
            avatar,
            profileUrl,
            bio,
            updatedAt: now,
          },
        })
        .returning()
        .get();
      if (!row) throw errors.internal("保存 GitHub 登录信息失败");

      const token = await signGithubToken({ userId: row.id, login: row.login });
      return {
        token,
        user: toPublicUser(row),
        redirectUrl: `${siteUrl}/auth/callback`,
      };
    },

    async userFromRequest(request: Request): Promise<GithubPublicUser | null> {
      const token = readCookieFromRequest(request, GITHUB_COOKIE);
      if (!token) return null;
      return userFromToken(token);
    },
  };
}
