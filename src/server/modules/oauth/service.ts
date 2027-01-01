import "server-only";
import crypto from "node:crypto";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { GITHUB_COOKIE, OAUTH_COOKIE } from "@/server/auth/constants";
import { readCookieFromRequest } from "@/server/auth/cookies";
import {
  signAdminToken,
  signOAuthStateToken,
  signOAuthToken,
  signTotpChallengeToken,
  verifyGithubToken,
  verifyOAuthStateToken,
  verifyOAuthToken,
} from "@/server/auth/session";
import {
  acknowledgeDbWrite,
  invalidateDbCache,
} from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import {
  githubUser,
  oauthAccount,
  siteSetting,
  user as adminUserTable,
} from "@/server/db/schema";
import { env, getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import {
  buildProviderProfileUrl,
  OAUTH_PROVIDER_LABELS,
  OAUTH_PROVIDERS,
  oauthProviderSettingsInput,
  sanitizeReturnTo,
  telegramAuthPayloadSchema,
  type OAuthAdminBindingDto,
  type OAuthLoginIntent,
  type OAuthProvider,
  type OAuthProviderSettingsInput,
  type OAuthProviderSettingsView,
  type OAuthPublicProviderInfo,
  type OAuthPublicUser,
  type TelegramAuthPayload,
} from "./contracts";
import {
  buildAuthorizeUrl,
  exchangeCodeForProfile,
  generatePkcePair,
  providerRequiresPkce,
  verifySteamOpenIdAndFetchProfile,
  verifyTelegramAuthPayload,
  type NormalizedOAuthProfile,
  type RuntimeProviderConfig,
} from "./providers";
import { decryptOAuthSecret, encryptOAuthSecret } from "./secrets";

const OAUTH_PROVIDERS_SETTING_KEY = "private.oauthProviders";
const LEGACY_GITHUB_SETTING_KEY = "private.githubOauth";

interface StoredProviderConfig {
  enabled: boolean;
  clientId: string;
  clientSecretEnc: string;
  callbackUrl: string;
}

type StoredProvidersMap = Partial<Record<OAuthProvider, StoredProviderConfig>>;

export interface OAuthServiceOptions {
  siteUrl?: string;
  fetchImpl?: typeof fetch;
}

export type OAuthCallbackOutcome =
  | {
      intent: "visitor";
      user: OAuthPublicUser;
      token: string;
      returnTo: string;
    }
  | {
      intent: "bind_admin";
      user: OAuthPublicUser;
      returnTo: string;
    }
  | {
      intent: "admin";
      requiresTotp: false;
      adminUser: { id: number; username: string; displayName: string };
      adminToken: string;
      returnTo: string;
    }
  | {
      intent: "admin";
      requiresTotp: true;
      adminUser: { id: number; username: string; displayName: string };
      challengeToken: string;
      provider: OAuthProvider;
      returnTo: string;
    };

function emptyStoredConfig(): StoredProviderConfig {
  return {
    enabled: false,
    clientId: "",
    clientSecretEnc: "",
    callbackUrl: "",
  };
}

function parseStoredProvider(raw: unknown): StoredProviderConfig {
  if (typeof raw !== "object" || raw === null) return emptyStoredConfig();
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

function toPublicUser(row: typeof oauthAccount.$inferSelect): OAuthPublicUser {
  return {
    id: row.id,
    provider: row.provider,
    providerUserId: row.providerUserId,
    username: row.username,
    displayName: row.displayName || row.username,
    avatar: row.avatar,
    profileUrl:
      row.profileUrl || buildProviderProfileUrl(row.provider, row.username),
    bio: row.bio,
  };
}

function toAdminBindingDto(
  row: typeof oauthAccount.$inferSelect,
): OAuthAdminBindingDto {
  return {
    id: row.id,
    provider: row.provider,
    providerLabel: OAUTH_PROVIDER_LABELS[row.provider],
    providerUserId: row.providerUserId,
    username: row.username,
    displayName: row.displayName || row.username,
    email: row.email,
    avatar: row.avatar,
    profileUrl:
      row.profileUrl || buildProviderProfileUrl(row.provider, row.username),
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function createOAuthService(
  db: AppDatabase,
  options: OAuthServiceOptions = {},
) {
  const siteUrl = (options.siteUrl ?? getPublicSiteUrl()).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;

  function defaultCallbackUrlFor(provider: OAuthProvider): string {
    return `${siteUrl}/api/auth/oauth/${provider}/callback`;
  }

  function readAllStored(): Record<OAuthProvider, StoredProviderConfig> {
    const unifiedRow = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, OAUTH_PROVIDERS_SETTING_KEY))
      .get();

    const mapObj =
      typeof unifiedRow?.valueJson === "object" &&
      unifiedRow?.valueJson !== null
        ? (unifiedRow.valueJson as StoredProvidersMap)
        : {};

    const result = {} as Record<OAuthProvider, StoredProviderConfig>;
    for (const provider of OAUTH_PROVIDERS) {
      if (mapObj[provider]) {
        result[provider] = parseStoredProvider(mapObj[provider]);
      } else if (provider === "github") {
        // Fallback to legacy GitHub OAuth setting seamlessly
        const legacyRow = db
          .select()
          .from(siteSetting)
          .where(eq(siteSetting.key, LEGACY_GITHUB_SETTING_KEY))
          .get();
        result.github = parseStoredProvider(legacyRow?.valueJson);
      } else {
        result[provider] = emptyStoredConfig();
      }
    }
    return result;
  }

  function writeAllStored(next: Record<OAuthProvider, StoredProviderConfig>) {
    const now = new Date();
    db.insert(siteSetting)
      .values({
        key: OAUTH_PROVIDERS_SETTING_KEY,
        valueJson: next,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteSetting.key,
        set: { valueJson: next, updatedAt: now },
      })
      .run();
  }

  function extractTelegramBotId(secretEnc: string): string | undefined {
    if (!secretEnc) return undefined;
    try {
      const token = decryptOAuthSecret(secretEnc);
      const colonIdx = token.indexOf(":");
      if (colonIdx <= 0) return undefined;
      const candidate = token.slice(0, colonIdx).trim();
      return /^\d+$/.test(candidate) ? candidate : undefined;
    } catch {
      return undefined;
    }
  }

  function isStoredProviderConfigured(
    provider: OAuthProvider,
    stored: StoredProviderConfig,
  ): boolean {
    if (!stored.enabled || !stored.clientSecretEnc) return false;
    if (provider === "steam") return true;
    return Boolean(stored.clientId);
  }

  function toView(
    provider: OAuthProvider,
    stored: StoredProviderConfig,
  ): OAuthProviderSettingsView {
    return {
      provider,
      label: OAUTH_PROVIDER_LABELS[provider],
      enabled: stored.enabled,
      clientId: stored.clientId,
      callbackUrl: stored.callbackUrl,
      defaultCallbackUrl: defaultCallbackUrlFor(provider),
      secretConfigured: stored.clientSecretEnc.length > 0,
      ...(provider === "telegram"
        ? { telegramBotId: extractTelegramBotId(stored.clientSecretEnc) }
        : {}),
    };
  }

  function getRuntimeConfig(
    provider: OAuthProvider,
  ): RuntimeProviderConfig | null {
    const stored = readAllStored()[provider];
    if (!isStoredProviderConfigured(provider, stored)) {
      return null;
    }
    return {
      provider,
      clientId:
        provider === "telegram"
          ? stored.clientId.replace(/^@/, "")
          : stored.clientId,
      clientSecret: decryptOAuthSecret(stored.clientSecretEnc),
      callbackUrl: stored.callbackUrl || defaultCallbackUrlFor(provider),
    };
  }

  function upsertAccount(
    profile: NormalizedOAuthProfile,
  ): typeof oauthAccount.$inferSelect {
    const now = new Date();
    const upserted = db
      .insert(oauthAccount)
      .values({
        provider: profile.provider,
        providerUserId: profile.providerUserId,
        username: profile.username,
        displayName: profile.displayName,
        email: profile.email,
        avatar: profile.avatar,
        profileUrl: profile.profileUrl,
        bio: profile.bio,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [oauthAccount.provider, oauthAccount.providerUserId],
        set: {
          username: profile.username,
          displayName: profile.displayName,
          ...(profile.email ? { email: profile.email } : {}),
          ...(profile.avatar ? { avatar: profile.avatar } : {}),
          profileUrl: profile.profileUrl,
          ...(profile.bio ? { bio: profile.bio } : {}),
          lastLoginAt: now,
          updatedAt: now,
        },
      })
      .returning()
      .get();
    if (!upserted) throw errors.internal("保存第三方账号信息失败");
    acknowledgeDbWrite(db);
    return upserted;
  }

  function resolveAccountForIntent(
    profile: NormalizedOAuthProfile,
    intent: OAuthLoginIntent,
  ): typeof oauthAccount.$inferSelect {
    if (env.SITE_READ_ONLY) {
      if (intent !== "admin") {
        throw errors.readOnly();
      }
      const existing = db
        .select()
        .from(oauthAccount)
        .where(
          and(
            eq(oauthAccount.provider, profile.provider),
            eq(oauthAccount.providerUserId, profile.providerUserId),
          ),
        )
        .get();
      if (!existing) {
        throw errors.forbidden(
          "该第三方账号尚未绑定管理员，请在维护模式结束后登录后台绑定",
        );
      }
      return existing;
    }
    return upsertAccount(profile);
  }

  async function finalizeIdentity(params: {
    account: typeof oauthAccount.$inferSelect;
    intent: OAuthLoginIntent;
    returnTo: string;
    currentAdminId?: number | null;
  }): Promise<OAuthCallbackOutcome> {
    const { account, intent, returnTo, currentAdminId } = params;

    if (intent === "bind_admin") {
      if (!currentAdminId) {
        throw errors.unauthorized("请先登录管理后台后再执行账号绑定");
      }
      if (account.adminUserId && account.adminUserId !== currentAdminId) {
        throw errors.conflict("该第三方账号已绑定其他管理员");
      }
      const updated = db
        .update(oauthAccount)
        .set({ adminUserId: currentAdminId, updatedAt: new Date() })
        .where(eq(oauthAccount.id, account.id))
        .returning()
        .get();
      if (account.provider === "steam") {
        invalidateDbCache(db, ["games"]);
      } else {
        acknowledgeDbWrite(db);
      }
      return {
        intent: "bind_admin",
        user: toPublicUser(updated ?? account),
        returnTo: sanitizeReturnTo(returnTo, "/admin/settings#oauth"),
      };
    }

    if (intent === "admin") {
      if (!account.adminUserId) {
        throw errors.forbidden(
          "该第三方账号尚未绑定本站管理员，请先使用账号密码登录后台并在设置中绑定",
        );
      }
      const adminRow = db
        .select()
        .from(adminUserTable)
        .where(eq(adminUserTable.id, account.adminUserId))
        .get();
      if (!adminRow || !adminRow.isAdmin) {
        throw errors.forbidden("关联的管理员账号无效或已被禁用");
      }

      const nowMs = Date.now();
      const lockedUntilMs = adminRow.lockedUntil?.getTime() ?? 0;
      if (lockedUntilMs > nowMs) {
        const retryAfterMs = lockedUntilMs - nowMs;
        const mins = Math.max(1, Math.ceil(retryAfterMs / 60_000));
        throw errors.rateLimited(
          `连续登录失败次数过多，账号已临时锁定，请约 ${mins} 分钟后重试`,
          retryAfterMs,
        );
      }

      const safeReturnTo = sanitizeReturnTo(returnTo, "/admin");

      if (adminRow.totpEnabled) {
        const challengeToken = await signTotpChallengeToken({
          userId: adminRow.id,
          username: adminRow.username,
          tokenVersion: adminRow.tokenVersion,
          provider: account.provider,
          returnTo: safeReturnTo,
        });
        return {
          intent: "admin",
          requiresTotp: true,
          adminUser: {
            id: adminRow.id,
            username: adminRow.username,
            displayName: adminRow.displayName,
          },
          challengeToken,
          provider: account.provider as OAuthProvider,
          returnTo: safeReturnTo,
        };
      }

      if (!env.SITE_READ_ONLY && (adminRow.failedLoginCount > 0 || adminRow.lockedUntil !== null)) {
        db.update(adminUserTable)
          .set({
            failedLoginCount: 0,
            lockedUntil: null,
            updatedAt: new Date(nowMs),
          })
          .where(eq(adminUserTable.id, adminRow.id))
          .run();
        acknowledgeDbWrite(db);
      }

      const adminToken = await signAdminToken({
        userId: adminRow.id,
        username: adminRow.username,
        tokenVersion: adminRow.tokenVersion,
      });
      return {
        intent: "admin",
        requiresTotp: false,
        adminUser: {
          id: adminRow.id,
          username: adminRow.username,
          displayName: adminRow.displayName,
        },
        adminToken,
        returnTo: safeReturnTo,
      };
    }

    const token = await signOAuthToken({
      accountId: account.id,
      provider: account.provider,
    });
    return {
      intent: "visitor",
      user: toPublicUser(account),
      token,
      returnTo: sanitizeReturnTo(returnTo, "/"),
    };
  }

  return {
    getAllSettings(): OAuthProviderSettingsView[] {
      const stored = readAllStored();
      return OAUTH_PROVIDERS.map((provider) =>
        toView(provider, stored[provider]),
      );
    },

    saveProviderSettings(
      provider: OAuthProvider,
      input: OAuthProviderSettingsInput,
    ): OAuthProviderSettingsView {
      const parsed = oauthProviderSettingsInput.parse(input);
      const all = readAllStored();
      const current = all[provider];

      if (parsed.clearClientSecret && parsed.clientSecret) {
        throw errors.validation("清除密钥时不能同时提交新的 Secret / Token");
      }

      const clientSecretEnc = parsed.clearClientSecret
        ? ""
        : parsed.clientSecret
          ? encryptOAuthSecret(parsed.clientSecret)
          : current.clientSecretEnc;

      const enabled = parsed.clearClientSecret ? false : parsed.enabled;
      const clientId =
        provider === "telegram"
          ? parsed.clientId.trim().replace(/^@/, "")
          : parsed.clientId.trim();
      const callbackUrl = parsed.callbackUrl.trim();

      if (enabled) {
        if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) {
          throw errors.validation(
            "请先配置至少 32 个字符的 AUTH_SECRET，再启用第三方登录",
          );
        }
        if (provider === "steam") {
          if (!clientSecretEnc) {
            throw errors.validation(
              "启用 Steam 登录前必须填写 Steam Web API Key",
            );
          }
        } else if (!clientId || !clientSecretEnc) {
          throw errors.validation(
            provider === "telegram"
              ? "启用 Telegram 登录前必须填写 Bot 用户名和 Bot Token"
              : `启用 ${OAUTH_PROVIDER_LABELS[provider]} 登录前必须填写 Client ID 和 Client Secret`,
          );
        }
      }

      all[provider] = {
        enabled,
        clientId,
        clientSecretEnc,
        callbackUrl,
      };
      writeAllStored(all);
      if (provider === "steam") {
        invalidateDbCache(db, ["games"]);
      } else {
        acknowledgeDbWrite(db);
      }

      return toView(provider, all[provider]);
    },

    listEnabledProviders(): OAuthPublicProviderInfo[] {
      const all = readAllStored();
      const list: OAuthPublicProviderInfo[] = [];
      for (const provider of OAUTH_PROVIDERS) {
        const cfg = all[provider];
        if (!isStoredProviderConfigured(provider, cfg)) continue;
        list.push({
          provider,
          label: OAUTH_PROVIDER_LABELS[provider],
          ...(provider === "telegram"
            ? {
                telegramBotUsername: cfg.clientId.replace(/^@/, ""),
                telegramBotId: extractTelegramBotId(cfg.clientSecretEnc),
              }
            : {}),
        });
      }
      return list;
    },

    async createAuthorizationRequest(params: {
      provider: OAuthProvider;
      intent: OAuthLoginIntent;
      returnTo: string;
    }): Promise<{ authorizeUrl: string; stateToken: string }> {
      const config = getRuntimeConfig(params.provider);
      if (!config) {
        throw errors.badRequest(
          `站长尚未开启 ${OAUTH_PROVIDER_LABELS[params.provider]} 登录`,
        );
      }

      const nonce = crypto.randomBytes(24).toString("base64url");
      const pkce = providerRequiresPkce(params.provider)
        ? generatePkcePair()
        : null;

      const stateToken = await signOAuthStateToken({
        nonce,
        provider: params.provider,
        intent: params.intent,
        returnTo: sanitizeReturnTo(
          params.returnTo,
          params.intent === "admin"
            ? "/admin"
            : params.intent === "bind_admin"
              ? "/admin/settings#oauth"
              : "/",
        ),
        codeVerifier: pkce?.codeVerifier,
      });

      const authorizeUrl = buildAuthorizeUrl({
        config,
        state: nonce,
        codeChallenge: pkce?.codeChallenge,
      });

      return { authorizeUrl, stateToken };
    },

    async completeOAuthCallback(params: {
      provider: OAuthProvider;
      code: string;
      state: string;
      stateCookieToken: string | null;
      currentAdminId?: number | null;
    }): Promise<OAuthCallbackOutcome> {
      const config = getRuntimeConfig(params.provider);
      if (!config) {
        throw errors.badRequest(
          `站长尚未开启 ${OAUTH_PROVIDER_LABELS[params.provider]} 登录`,
        );
      }

      if (!params.stateCookieToken) {
        throw errors.unauthorized("登录状态已失效，请重新发起授权");
      }
      const stateClaims = await verifyOAuthStateToken(params.stateCookieToken);
      if (
        !stateClaims ||
        stateClaims.provider !== params.provider ||
        stateClaims.nonce !== params.state
      ) {
        throw errors.unauthorized("OAuth 状态校验失败，请重新发起登录");
      }

      const profile = await exchangeCodeForProfile({
        config,
        code: params.code,
        codeVerifier: stateClaims.codeVerifier,
        fetchImpl,
      });

      const account = resolveAccountForIntent(profile, stateClaims.intent);
      return finalizeIdentity({
        account,
        intent: stateClaims.intent,
        returnTo: stateClaims.returnTo,
        currentAdminId: params.currentAdminId,
      });
    },

    async completeTelegramAuth(params: {
      payload: TelegramAuthPayload;
      intent: OAuthLoginIntent;
      returnTo: string;
      currentAdminId?: number | null;
      nowSeconds?: number;
    }): Promise<OAuthCallbackOutcome> {
      const config = getRuntimeConfig("telegram");
      if (!config) {
        throw errors.badRequest("站长尚未开启 Telegram 登录");
      }
      const parsed = telegramAuthPayloadSchema.parse(params.payload);
      const profile = verifyTelegramAuthPayload(
        parsed,
        config.clientSecret,
        params.nowSeconds,
      );
      const account = resolveAccountForIntent(profile, params.intent);
      return finalizeIdentity({
        account,
        intent: params.intent,
        returnTo: params.returnTo,
        currentAdminId: params.currentAdminId,
      });
    },

    async completeSteamOpenIdCallback(params: {
      queryParams: URLSearchParams;
      stateCookieToken: string | null;
      currentAdminId?: number | null;
    }): Promise<OAuthCallbackOutcome> {
      const config = getRuntimeConfig("steam");
      if (!config) {
        throw errors.badRequest("站长尚未开启 Steam 登录");
      }

      if (!params.stateCookieToken) {
        throw errors.unauthorized("登录状态已失效，请重新发起授权");
      }
      const stateClaims = await verifyOAuthStateToken(params.stateCookieToken);
      const stateParam = params.queryParams.get("state")?.trim() ?? "";
      if (
        !stateClaims ||
        stateClaims.provider !== "steam" ||
        !stateParam ||
        stateClaims.nonce !== stateParam
      ) {
        throw errors.unauthorized("Steam 登录状态校验失败，请重新发起登录");
      }

      const profile = await verifySteamOpenIdAndFetchProfile({
        config,
        queryParams: params.queryParams,
        fetchImpl,
        expectedState: stateParam,
      });
      const account = resolveAccountForIntent(profile, stateClaims.intent);
      return finalizeIdentity({
        account,
        intent: stateClaims.intent,
        returnTo: stateClaims.returnTo,
        currentAdminId: params.currentAdminId,
      });
    },

    async userFromRequest(request: Request): Promise<OAuthPublicUser | null> {
      const oauthToken = readCookieFromRequest(request, OAUTH_COOKIE);
      if (oauthToken) {
        const claims = await verifyOAuthToken(oauthToken);
        if (claims) {
          const id = Number(claims.sub);
          if (Number.isSafeInteger(id) && id > 0) {
            const row = db
              .select()
              .from(oauthAccount)
              .where(eq(oauthAccount.id, id))
              .get();
            if (row) return toPublicUser(row);
          }
        }
      }

      // Backward compatibility for visitors still holding legacy folio_github cookie
      const legacyToken = readCookieFromRequest(request, GITHUB_COOKIE);
      if (legacyToken) {
        const claims = await verifyGithubToken(legacyToken);
        if (claims) {
          const id = Number(claims.sub);
          if (Number.isSafeInteger(id) && id > 0) {
            const ghRow = db
              .select()
              .from(githubUser)
              .where(eq(githubUser.id, id))
              .get();
            if (ghRow) {
              const unified = db
                .select()
                .from(oauthAccount)
                .where(
                  and(
                    eq(oauthAccount.provider, "github"),
                    eq(oauthAccount.providerUserId, String(ghRow.githubId)),
                  ),
                )
                .get();
              if (unified) return toPublicUser(unified);
              return {
                id: 0,
                provider: "github",
                providerUserId: String(ghRow.githubId),
                username: ghRow.login,
                displayName: ghRow.name || ghRow.login,
                avatar: ghRow.avatar,
                profileUrl:
                  ghRow.profileUrl ||
                  buildProviderProfileUrl("github", ghRow.login),
                bio: ghRow.bio,
              };
            }
          }
        }
      }

      return null;
    },

    listAdminBindings(adminUserId: number): OAuthAdminBindingDto[] {
      return db
        .select()
        .from(oauthAccount)
        .where(eq(oauthAccount.adminUserId, adminUserId))
        .orderBy(desc(oauthAccount.updatedAt))
        .all()
        .map(toAdminBindingDto);
    },

    unbindAdminAccount(adminUserId: number, accountId: number) {
      const updated = db
        .update(oauthAccount)
        .set({ adminUserId: null, updatedAt: new Date() })
        .where(
          and(
            eq(oauthAccount.id, accountId),
            eq(oauthAccount.adminUserId, adminUserId),
          ),
        )
        .returning({ provider: oauthAccount.provider })
        .get();
      if (!updated) {
        throw errors.notFound("未找到对应的管理员绑定记录");
      }
      if (updated.provider === "steam") {
        invalidateDbCache(db, ["games"]);
      } else {
        acknowledgeDbWrite(db);
      }
      return { provider: updated.provider };
    },

    /**
     * Reads the configured Steam Web API key (even if visitor Steam OAuth login is
     * toggled off, as long as an encrypted key is stored) and any admin-bound Steam
     * account so server-only modules like the Games showcase can sync Steam data.
     */
    getSteamRuntimeCredential(): {
      apiKey: string | null;
      steamLoginEnabled: boolean;
      boundAccount: OAuthAdminBindingDto | null;
    } {
      const stored = readAllStored().steam;
      let apiKey: string | null = null;
      if (stored.clientSecretEnc) {
        try {
          const decrypted = decryptOAuthSecret(stored.clientSecretEnc).trim();
          if (decrypted) apiKey = decrypted;
        } catch {
          apiKey = null;
        }
      }

      const boundRow = db
        .select()
        .from(oauthAccount)
        .where(
          and(
            eq(oauthAccount.provider, "steam"),
            isNotNull(oauthAccount.adminUserId),
          ),
        )
        .orderBy(desc(oauthAccount.updatedAt))
        .get();

      return {
        apiKey,
        steamLoginEnabled: isStoredProviderConfigured("steam", stored),
        boundAccount: boundRow ? toAdminBindingDto(boundRow) : null,
      };
    },
  };
}
