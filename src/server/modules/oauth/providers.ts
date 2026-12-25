import "server-only";
import crypto from "node:crypto";
import { getGlobalSingleton } from "@/server/cache/runtime-cache";
import { errors } from "@/server/http/errors";
import {
  buildProviderProfileUrl,
  type OAuthProvider,
  type TelegramAuthPayload,
} from "./contracts";

const UPSTREAM_TIMEOUT_MS = 10_000;
const TELEGRAM_MAX_AGE_SECONDS = 5 * 60; // 5 minutes anti-replay window

export interface RuntimeProviderConfig {
  provider: OAuthProvider;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
}

export interface NormalizedOAuthProfile {
  provider: OAuthProvider;
  providerUserId: string;
  username: string;
  displayName: string;
  email: string;
  avatar: string;
  profileUrl: string;
  bio: string;
}

function safeString(v: unknown, maxLen = 500): string {
  return typeof v === "string" ? v.trim().slice(0, maxLen) : "";
}

function safeAvatarUrl(v: unknown): string {
  const s = safeString(v, 1024);
  if (!s) return "";
  if (s.startsWith("https://") || s.startsWith("http://")) return s;
  return "";
}

export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
} {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function providerRequiresPkce(provider: OAuthProvider): boolean {
  return provider === "x" || provider === "google";
}

export function buildAuthorizeUrl(params: {
  config: RuntimeProviderConfig;
  state: string;
  codeChallenge?: string;
}): string {
  const { config, state, codeChallenge } = params;
  switch (config.provider) {
    case "github": {
      const url = new URL("https://github.com/login/oauth/authorize");
      url.searchParams.set("client_id", config.clientId);
      url.searchParams.set("redirect_uri", config.callbackUrl);
      url.searchParams.set("scope", "read:user user:email");
      url.searchParams.set("state", state);
      return url.toString();
    }
    case "google": {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.searchParams.set("client_id", config.clientId);
      url.searchParams.set("redirect_uri", config.callbackUrl);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", "openid email profile");
      url.searchParams.set("state", state);
      url.searchParams.set("prompt", "select_account");
      if (codeChallenge) {
        url.searchParams.set("code_challenge", codeChallenge);
        url.searchParams.set("code_challenge_method", "S256");
      }
      return url.toString();
    }
    case "x": {
      const url = new URL("https://x.com/i/oauth2/authorize");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", config.clientId);
      url.searchParams.set("redirect_uri", config.callbackUrl);
      url.searchParams.set("scope", "users.read tweet.read");
      url.searchParams.set("state", state);
      if (codeChallenge) {
        url.searchParams.set("code_challenge", codeChallenge);
        url.searchParams.set("code_challenge_method", "S256");
      }
      return url.toString();
    }
    case "linuxdo": {
      const url = new URL("https://connect.linux.do/oauth2/authorize");
      url.searchParams.set("client_id", config.clientId);
      url.searchParams.set("redirect_uri", config.callbackUrl);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("state", state);
      return url.toString();
    }
    case "steam": {
      const returnToUrl = new URL(config.callbackUrl);
      returnToUrl.searchParams.set("state", state);
      const url = new URL("https://steamcommunity.com/openid/login");
      url.searchParams.set("openid.ns", "http://specs.openid.net/auth/2.0");
      url.searchParams.set("openid.mode", "checkid_setup");
      url.searchParams.set("openid.return_to", returnToUrl.toString());
      url.searchParams.set("openid.realm", returnToUrl.origin);
      url.searchParams.set(
        "openid.identity",
        "http://specs.openid.net/auth/2.0/identifier_select",
      );
      url.searchParams.set(
        "openid.claimed_id",
        "http://specs.openid.net/auth/2.0/identifier_select",
      );
      return url.toString();
    }
    case "telegram": {
      throw errors.badRequest("Telegram 登录请通过登录组件发起");
    }
  }
}

async function fetchJsonWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  errorPrefix: string,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    throw errors.upstream(`无法连接 ${errorPrefix}，请稍后再试`);
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    throw errors.upstream(`${errorPrefix}返回错误（HTTP ${res.status}）`);
  }

  if (typeof data !== "object" || data === null) {
    throw errors.upstream(`${errorPrefix}返回了无效的 JSON 响应`);
  }
  return data as Record<string, unknown>;
}

function basicAuthHeader(clientId: string, clientSecret: string): string {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
}

export async function exchangeCodeForProfile(params: {
  config: RuntimeProviderConfig;
  code: string;
  codeVerifier?: string;
  fetchImpl: typeof fetch;
}): Promise<NormalizedOAuthProfile> {
  const { config, code, codeVerifier, fetchImpl } = params;

  switch (config.provider) {
    case "github": {
      const tokenPayload = await fetchJsonWithTimeout(
        fetchImpl,
        "https://github.com/login/oauth/access_token",
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "User-Agent": "Folio-Blog",
          },
          body: JSON.stringify({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            code,
            redirect_uri: config.callbackUrl,
          }),
        },
        "GitHub 授权服务",
      );
      const accessToken = safeString(tokenPayload.access_token, 1024);
      if (!accessToken) {
        const desc = safeString(tokenPayload.error_description, 200);
        throw errors.unauthorized(
          desc ? `GitHub 授权失败：${desc}` : "GitHub 授权失败，请重试",
        );
      }

      const profile = await fetchJsonWithTimeout(
        fetchImpl,
        "https://api.github.com/user",
        {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${accessToken}`,
            "User-Agent": "Folio-Blog",
          },
        },
        "GitHub 用户接口",
      );

      const idNum = Number(profile.id);
      const login = safeString(profile.login, 120);
      if (!Number.isSafeInteger(idNum) || idNum <= 0 || !login) {
        throw errors.upstream("GitHub 返回了不完整的用户信息");
      }

      let email = safeString(profile.email, 200);
      if (!email) {
        try {
          const emailRes = await fetchImpl("https://api.github.com/user/emails", {
            headers: {
              Accept: "application/vnd.github+json",
              Authorization: `Bearer ${accessToken}`,
              "User-Agent": "Folio-Blog",
            },
            cache: "no-store",
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          });
          if (emailRes.ok) {
            const list = (await emailRes.json()) as Array<{
              email?: unknown;
              primary?: unknown;
              verified?: unknown;
            }>;
            if (Array.isArray(list)) {
              const primary =
                list.find((e) => e.primary && e.verified) ??
                list.find((e) => e.verified) ??
                list[0];
              email = safeString(primary?.email, 200);
            }
          }
        } catch {
          // Optional email lookup
        }
      }

      const displayName = safeString(profile.name, 120) || login;
      return {
        provider: "github",
        providerUserId: String(idNum),
        username: login,
        displayName,
        email,
        avatar: safeAvatarUrl(profile.avatar_url),
        profileUrl: buildProviderProfileUrl(
          "github",
          login,
          safeString(profile.html_url, 500),
        ),
        bio: safeString(profile.bio, 300),
      };
    }

    case "google": {
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.callbackUrl,
      });
      if (codeVerifier) form.set("code_verifier", codeVerifier);

      const tokenPayload = await fetchJsonWithTimeout(
        fetchImpl,
        "https://oauth2.googleapis.com/token",
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form.toString(),
        },
        "Google 授权服务",
      );
      const accessToken = safeString(tokenPayload.access_token, 2048);
      if (!accessToken) {
        throw errors.unauthorized("Google 授权失败，请重试");
      }

      const profile = await fetchJsonWithTimeout(
        fetchImpl,
        "https://openidconnect.googleapis.com/v1/userinfo",
        {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
        },
        "Google 用户接口",
      );

      const sub = safeString(profile.sub, 160);
      if (!sub) {
        throw errors.upstream("Google 返回了不完整的用户信息");
      }

      const email = safeString(profile.email, 200);
      const displayName =
        safeString(profile.name, 120) ||
        (email ? email.split("@")[0] ?? "Google 用户" : "Google 用户");
      return {
        provider: "google",
        providerUserId: sub,
        username: email ? email.split("@")[0] ?? "" : "",
        displayName,
        email,
        avatar: safeAvatarUrl(profile.picture),
        profileUrl: "",
        bio: "",
      };
    }

    case "x": {
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: config.callbackUrl,
        client_id: config.clientId,
      });
      if (codeVerifier) form.set("code_verifier", codeVerifier);

      const tokenPayload = await fetchJsonWithTimeout(
        fetchImpl,
        "https://api.x.com/2/oauth2/token",
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: basicAuthHeader(config.clientId, config.clientSecret),
          },
          body: form.toString(),
        },
        "X 授权服务",
      );
      const accessToken = safeString(tokenPayload.access_token, 2048);
      if (!accessToken) {
        throw errors.unauthorized("X 授权失败，请重试");
      }

      const payload = await fetchJsonWithTimeout(
        fetchImpl,
        "https://api.x.com/2/users/me?user.fields=profile_image_url,description,username,name,confirmed_email",
        {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
        },
        "X 用户接口",
      );

      const data =
        typeof payload.data === "object" && payload.data !== null
          ? (payload.data as Record<string, unknown>)
          : payload;
      const id = safeString(data.id, 120);
      const username = safeString(data.username, 120);
      if (!id || !username) {
        throw errors.upstream("X 返回了不完整的用户信息");
      }

      // Upgrade `_normal` 48x48 avatar to higher-resolution `_200x200` if present
      const rawAvatar = safeAvatarUrl(data.profile_image_url);
      const avatar = rawAvatar.replace(/_normal(\.[a-z]+)$/i, "_200x200$1");

      return {
        provider: "x",
        providerUserId: id,
        username,
        displayName: safeString(data.name, 120) || username,
        email: safeString(data.confirmed_email, 200),
        avatar,
        profileUrl: buildProviderProfileUrl("x", username),
        bio: safeString(data.description, 300),
      };
    }

    case "linuxdo": {
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: config.callbackUrl,
      });

      const tokenPayload = await fetchJsonWithTimeout(
        fetchImpl,
        "https://connect.linux.do/oauth2/token",
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: basicAuthHeader(config.clientId, config.clientSecret),
            "User-Agent": "Folio-Blog",
          },
          body: form.toString(),
        },
        "LINUX DO 授权服务",
      );
      const accessToken = safeString(tokenPayload.access_token, 2048);
      if (!accessToken) {
        throw errors.unauthorized("LINUX DO 授权失败，请重试");
      }

      const profile = await fetchJsonWithTimeout(
        fetchImpl,
        "https://connect.linux.do/api/user",
        {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${accessToken}`,
            "User-Agent": "Folio-Blog",
          },
        },
        "LINUX DO 用户接口",
      );

      if (profile.active === false || profile.silenced === true) {
        throw errors.forbidden("该 LINUX DO 账号当前未激活或处于禁言状态");
      }

      const idRaw =
        typeof profile.id === "number" || typeof profile.id === "string"
          ? String(profile.id).trim()
          : "";
      const username = safeString(profile.username, 120);
      if (!idRaw || !username) {
        throw errors.upstream("LINUX DO 返回了不完整的用户信息");
      }

      let avatar = safeAvatarUrl(profile.avatar_url);
      if (!avatar) {
        const template = safeString(profile.avatar_template, 500);
        if (template) {
          const sized = template.replace("{size}", "240");
          avatar = sized.startsWith("http")
            ? sized
            : `https://linux.do${sized.startsWith("/") ? "" : "/"}${sized}`;
        }
      }

      return {
        provider: "linuxdo",
        providerUserId: idRaw,
        username,
        displayName: safeString(profile.name, 120) || username,
        email: safeString(profile.email, 200),
        avatar,
        profileUrl: buildProviderProfileUrl("linuxdo", username),
        bio:
          typeof profile.trust_level === "number"
            ? `TL${profile.trust_level}`
            : "",
      };
    }

    case "telegram":
      throw errors.badRequest("Telegram 回调请使用签名校验流程");

    case "steam":
      throw errors.badRequest("Steam 回调请使用 OpenID 2.0 校验流程");
  }
}

/**
 * Verifies a Steam OpenID 2.0 callback via `check_authentication` against
 * Steam Community and fetches the player's public summary (nickname, avatar,
 * profile URL) via Steam Web API.
 */
const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";
const STEAM_NONCE_MAX_SKEW_MS = 5 * 60_000;
const STEAM_NONCE_CACHE_MAX = 2_000;
const STEAM_REQUIRED_SIGNED_FIELDS = [
  "op_endpoint",
  "claimed_id",
  "identity",
  "return_to",
  "response_nonce",
  "assoc_handle",
] as const;

function getConsumedSteamNonces(): Map<string, number> {
  return getGlobalSingleton(
    "oauth.steamConsumedNonces",
    () => new Map<string, number>(),
  );
}

function reserveSteamNonce(nonce: string, nowMs = Date.now()): void {
  // OpenID 2.0 §10.1: YYYY-MM-DDTHH:MM:SSZ<unique>
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z).{1,200}$/.exec(nonce);
  if (!match?.[1]) {
    throw errors.unauthorized("Steam OpenID 防重放凭证格式无效");
  }
  const issuedAtMs = Date.parse(match[1]);
  if (!Number.isFinite(issuedAtMs)) {
    throw errors.unauthorized("Steam OpenID 防重放凭证时间无效");
  }
  if (Math.abs(nowMs - issuedAtMs) > STEAM_NONCE_MAX_SKEW_MS) {
    throw errors.unauthorized("Steam OpenID 登录凭证已过期，请重新登录");
  }

  const consumedSteamNonces = getConsumedSteamNonces();
  for (const [key, expiresAt] of consumedSteamNonces) {
    if (expiresAt <= nowMs) consumedSteamNonces.delete(key);
  }
  if (consumedSteamNonces.has(nonce)) {
    throw errors.unauthorized("Steam OpenID 登录凭证已被使用，请重新登录");
  }
  // Reserve synchronously BEFORE the async upstream check_authentication call
  // to eliminate concurrent replay TOCTOU windows across chunks.
  consumedSteamNonces.set(nonce, nowMs + STEAM_NONCE_MAX_SKEW_MS);
  while (consumedSteamNonces.size > STEAM_NONCE_CACHE_MAX) {
    const oldest = consumedSteamNonces.keys().next().value;
    if (oldest === undefined) break;
    consumedSteamNonces.delete(oldest);
  }
}

function releaseSteamNonce(nonce: string): void {
  getConsumedSteamNonces().delete(nonce);
}

export async function verifySteamOpenIdAndFetchProfile(params: {
  config: RuntimeProviderConfig;
  queryParams: URLSearchParams;
  fetchImpl: typeof fetch;
  expectedState?: string;
}): Promise<NormalizedOAuthProfile> {
  const { config, queryParams, fetchImpl, expectedState } = params;

  // Reject HTTP Parameter Pollution on any OpenID / state parameter.
  const seenKeys = new Set<string>();
  for (const [k] of queryParams.entries()) {
    if (k === "state" || k.startsWith("openid.")) {
      if (seenKeys.has(k)) {
        throw errors.unauthorized("Steam OpenID 回调包含重复参数，已拒绝");
      }
      seenKeys.add(k);
    }
  }

  const mode = queryParams.get("openid.mode")?.trim() ?? "";
  if (mode === "cancel") {
    throw errors.badRequest("你已取消或拒绝 Steam 登录授权");
  }
  if (mode !== "id_res") {
    throw errors.unauthorized("Steam OpenID 回调参数无效");
  }

  const opEndpoint = queryParams.get("openid.op_endpoint")?.trim() ?? "";
  if (opEndpoint !== STEAM_OPENID_ENDPOINT) {
    throw errors.unauthorized("Steam OpenID 服务端点不匹配");
  }

  const returnTo = queryParams.get("openid.return_to")?.trim() ?? "";
  if (!returnTo) {
    throw errors.unauthorized("Steam OpenID 缺少回调地址参数");
  }
  let actualReturn: URL;
  let expectedReturn: URL;
  try {
    actualReturn = new URL(returnTo);
    expectedReturn = new URL(config.callbackUrl);
  } catch {
    throw errors.unauthorized("Steam OpenID 回调地址格式无效");
  }
  if (
    actualReturn.origin !== expectedReturn.origin ||
    actualReturn.pathname !== expectedReturn.pathname
  ) {
    throw errors.unauthorized("Steam OpenID 回调地址校验失败");
  }
  if (
    expectedState !== undefined &&
    actualReturn.searchParams.get("state")?.trim() !== expectedState
  ) {
    throw errors.unauthorized("Steam OpenID 回调状态不匹配");
  }

  const signedRaw = queryParams.get("openid.signed")?.trim() ?? "";
  const signedFields = new Set(
    signedRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  for (const reqField of STEAM_REQUIRED_SIGNED_FIELDS) {
    if (!signedFields.has(reqField)) {
      throw errors.unauthorized("Steam OpenID 签名覆盖字段不完整");
    }
  }

  const responseNonce = queryParams.get("openid.response_nonce")?.trim() ?? "";
  const nowMs = Date.now();
  reserveSteamNonce(responseNonce, nowMs);

  const verifyForm = new URLSearchParams();
  for (const [k, v] of queryParams.entries()) {
    if (k.startsWith("openid.")) {
      verifyForm.set(k, v);
    }
  }

  const claimedId = verifyForm.get("openid.claimed_id")?.trim() ?? "";
  const identity = verifyForm.get("openid.identity")?.trim() ?? "";
  if (!claimedId || claimedId !== identity) {
    releaseSteamNonce(responseNonce);
    throw errors.unauthorized("Steam OpenID 身份标识不一致");
  }
  const idMatch = claimedId.match(
    /^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/i,
  );
  if (!idMatch?.[1]) {
    releaseSteamNonce(responseNonce);
    throw errors.unauthorized("无法识别 Steam 用户 ID");
  }
  const steamId64 = idMatch[1];

  verifyForm.set("openid.mode", "check_authentication");

  let verifyRes: Response;
  try {
    verifyRes = await fetchImpl(STEAM_OPENID_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "text/plain",
      },
      body: verifyForm.toString(),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    releaseSteamNonce(responseNonce);
    throw errors.upstream("无法连接 Steam OpenID 校验服务，请稍后再试");
  }

  const verifyText = await verifyRes.text().catch(() => "");
  if (!verifyRes.ok || !/^is_valid\s*:\s*true$/m.test(verifyText)) {
    releaseSteamNonce(responseNonce);
    throw errors.unauthorized("Steam OpenID 签名校验失败，请重新登录");
  }

  const summaryUrl = new URL(
    "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/",
  );
  summaryUrl.searchParams.set("key", config.clientSecret);
  summaryUrl.searchParams.set("steamids", steamId64);

  const summaryPayload = await fetchJsonWithTimeout(
    fetchImpl,
    summaryUrl.toString(),
    { headers: { Accept: "application/json" } },
    "Steam Web API",
  );

  const responseObj =
    typeof summaryPayload.response === "object" && summaryPayload.response !== null
      ? (summaryPayload.response as Record<string, unknown>)
      : null;
  const players = Array.isArray(responseObj?.players)
    ? (responseObj.players as Array<Record<string, unknown>>)
    : [];
  const player = players[0] ?? {};

  const displayName =
    safeString(player.personaname, 120) || `Steam_${steamId64.slice(-6)}`;
  const avatar =
    safeAvatarUrl(player.avatarfull) ||
    safeAvatarUrl(player.avatarmedium) ||
    safeAvatarUrl(player.avatar);
  const profileUrl =
    safeAvatarUrl(player.profileurl) ||
    `https://steamcommunity.com/profiles/${steamId64}`;
  const vanityMatch = profileUrl.match(
    /^https?:\/\/steamcommunity\.com\/id\/([^/?#]+)/i,
  );
  let username = steamId64;
  if (vanityMatch?.[1]) {
    try {
      username = decodeURIComponent(vanityMatch[1]);
    } catch {
      username = vanityMatch[1];
    }
  }

  return {
    provider: "steam",
    providerUserId: steamId64,
    username: username.slice(0, 120),
    displayName,
    email: "",
    avatar,
    profileUrl,
    bio: "",
  };
}

/**
 * Verifies a Telegram Login Widget payload using HMAC-SHA256 with
 * `SHA256(botToken)` as secret key and enforces a 5-minute replay window.
 */
export function verifyTelegramAuthPayload(
  payload: TelegramAuthPayload,
  botToken: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): NormalizedOAuthProfile {
  const authDate = Number(payload.auth_date);
  if (
    !Number.isSafeInteger(authDate) ||
    Math.abs(nowSeconds - authDate) > TELEGRAM_MAX_AGE_SECONDS
  ) {
    throw errors.unauthorized("Telegram 登录凭证已过期，请重新授权");
  }

  const fields: Array<[string, string]> = [];
  const entries: Record<string, string> = {
    auth_date: String(payload.auth_date),
    id: String(payload.id),
  };
  if (payload.first_name) entries.first_name = payload.first_name;
  if (payload.last_name) entries.last_name = payload.last_name;
  if (payload.username) entries.username = payload.username;
  if (payload.photo_url) entries.photo_url = payload.photo_url;

  for (const key of Object.keys(entries).sort()) {
    fields.push([key, entries[key]!]);
  }
  const dataCheckString = fields.map(([k, v]) => `${k}=${v}`).join("\n");

  const secretKey = crypto.createHash("sha256").update(botToken).digest();
  const expectedHex = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = Buffer.from(payload.hash.toLowerCase(), "hex");
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    throw errors.unauthorized("Telegram 登录签名校验失败");
  }

  const username = safeString(payload.username, 120).replace(/^@/, "");
  const displayName =
    [payload.first_name, payload.last_name]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" ") ||
    username ||
    `Telegram #${payload.id}`;

  return {
    provider: "telegram",
    providerUserId: String(payload.id),
    username,
    displayName: displayName.slice(0, 120),
    email: "",
    avatar: safeAvatarUrl(payload.photo_url),
    profileUrl: buildProviderProfileUrl("telegram", username),
    bio: "",
  };
}
