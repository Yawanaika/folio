import "server-only";
import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  acknowledgeDbWrite,
  getGlobalSingleton,
} from "@/server/cache/runtime-cache";
import { getDb, type AppDatabase } from "@/server/db/client";
import { user, webauthnCredential } from "@/server/db/schema";
import { env, getAuthSecret, getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import { collectAllowedOrigins } from "@/server/http/origin";
import { signAdminToken } from "@/server/auth/session";
import {
  parseAndVerifyRegistration,
  verifyAuthenticationAssertion,
} from "@/server/auth/webauthn-crypto";

export const WEBAUTHN_CHALLENGE_COOKIE = "folio_webauthn_ch";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

const consumedChallenges = getGlobalSingleton<Map<string, number>>(
  "folio.webauthn.consumedChallenges",
  () => new Map<string, number>(),
);

function consumeChallengeOnce(challenge: string): boolean {
  const now = Date.now();
  for (const [k, exp] of consumedChallenges) {
    if (exp <= now) consumedChallenges.delete(k);
  }
  if (consumedChallenges.has(challenge)) return false;
  if (consumedChallenges.size > 2000) {
    const oldest = consumedChallenges.keys().next().value;
    if (oldest !== undefined) consumedChallenges.delete(oldest);
  }
  consumedChallenges.set(challenge, now + CHALLENGE_TTL_MS);
  return true;
}

interface SignedChallengePayload {
  c: string;
  t: "register" | "login";
  u?: number;
  rp: string;
  exp: number;
}

export function buildWebAuthnChallengeCookie(
  payload: SignedChallengePayload,
): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(`folio-webauthn-ch:${encoded}`)
    .digest("base64url");
  const value = `${encoded}.${sig}`;
  const parts = [
    `${WEBAUTHN_CHALLENGE_COOKIE}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${Math.floor(CHALLENGE_TTL_MS / 1000)}`,
    "SameSite=Lax",
    "HttpOnly",
  ];
  if (env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

export function clearWebAuthnChallengeCookie(): string {
  const parts = [
    `${WEBAUTHN_CHALLENGE_COOKIE}=`,
    "Path=/",
    "Max-Age=0",
    "SameSite=Lax",
    "HttpOnly",
  ];
  if (env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

export function verifyWebAuthnChallengeCookie(
  raw: string | null | undefined,
  expectedType: "register" | "login",
): SignedChallengePayload | null {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = crypto
    .createHmac("sha256", getAuthSecret())
    .update(`folio-webauthn-ch:${encoded}`)
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as SignedChallengePayload;
    if (
      parsed.t !== expectedType ||
      typeof parsed.c !== "string" ||
      typeof parsed.rp !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function resolveWebAuthnRpAndOrigins(request: Request): {
  rpId: string;
  allowedOrigins: Set<string>;
} {
  // Build allowed origins strictly from trusted server config and request host —
  // never blindly trust an unvalidated client Origin header.
  const allowedOrigins = collectAllowedOrigins(request);
  try {
    const publicOrigin = new URL(getPublicSiteUrl()).origin;
    allowedOrigins.add(publicOrigin);
  } catch {
    // ignore invalid public site URL
  }
  try {
    const reqUrl = new URL(request.url);
    if (reqUrl.protocol === "http:" || reqUrl.protocol === "https:") {
      allowedOrigins.add(reqUrl.origin);
    }
  } catch {
    // ignore invalid request URL
  }

  let rpId = "localhost";
  for (const origin of allowedOrigins) {
    try {
      const host = new URL(origin).hostname;
      if (host && host !== "localhost" && host !== "127.0.0.1") {
        rpId = host;
        break;
      }
      if (host && rpId === "localhost") {
        rpId = host;
      }
    } catch {
      // ignore
    }
  }

  const reqOrigin = request.headers.get("origin")?.trim();
  if (reqOrigin) {
    try {
      const u = new URL(reqOrigin);
      if (allowedOrigins.has(u.origin) && u.hostname) {
        rpId = u.hostname;
      }
    } catch {
      // ignore invalid origin header
    }
  }
  return { rpId, allowedOrigins };
}

export interface PasskeyDto {
  id: number;
  credentialId: string;
  label: string;
  coseAlg: number;
  transports: string[];
  lastUsedAt: string | null;
  createdAt: string;
}

export function createPasskeyService(db: AppDatabase) {
  function toDto(row: typeof webauthnCredential.$inferSelect): PasskeyDto {
    return {
      id: row.id,
      credentialId: row.credentialId,
      label: row.label,
      coseAlg: row.coseAlg,
      transports: Array.isArray(row.transportsJson) ? row.transportsJson : [],
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  return {
    listForUser(userId: number): PasskeyDto[] {
      return db
        .select()
        .from(webauthnCredential)
        .where(eq(webauthnCredential.userId, userId))
        .orderBy(desc(webauthnCredential.createdAt))
        .all()
        .map(toDto);
    },

    hasAnyEnrolled(): boolean {
      const row = db
        .select({ id: webauthnCredential.id })
        .from(webauthnCredential)
        .limit(1)
        .get();
      return Boolean(row);
    },

    beginRegistration(params: {
      userId: number;
      username: string;
      displayName: string;
      rpId: string;
      rpName: string;
    }) {
      const challenge = crypto.randomBytes(32).toString("base64url");
      const existing = db
        .select({
          credentialId: webauthnCredential.credentialId,
          transportsJson: webauthnCredential.transportsJson,
        })
        .from(webauthnCredential)
        .where(eq(webauthnCredential.userId, params.userId))
        .all();

      const options = {
        challenge,
        rp: {
          id: params.rpId,
          name: params.rpName || "Folio Admin",
        },
        user: {
          id: Buffer.from(`folio-admin-${params.userId}`, "utf8").toString(
            "base64url",
          ),
          name: params.username,
          displayName: params.displayName || params.username,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -8 },
          { type: "public-key", alg: -257 },
        ],
        timeout: 60_000,
        attestation: "none",
        excludeCredentials: existing.map((item) => ({
          type: "public-key",
          id: item.credentialId,
          transports: Array.isArray(item.transportsJson)
            ? item.transportsJson
            : undefined,
        })),
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "preferred",
        },
      };

      const cookie = buildWebAuthnChallengeCookie({
        c: challenge,
        t: "register",
        u: params.userId,
        rp: params.rpId,
        exp: Date.now() + CHALLENGE_TTL_MS,
      });

      return { options, cookie };
    },

    finishRegistration(params: {
      userId: number;
      label: string;
      attestationObject: string;
      clientDataJSON: string;
      transports?: string[];
      challengeCookieRaw: string | null | undefined;
      allowedOrigins: Set<string>;
    }): PasskeyDto {
      const ch = verifyWebAuthnChallengeCookie(
        params.challengeCookieRaw,
        "register",
      );
      if (!ch || ch.u !== params.userId) {
        throw errors.badRequest("Passkey 注册挑战已过期，请重试");
      }
      if (!consumeChallengeOnce(ch.c)) {
        throw errors.badRequest("该注册挑战已被使用，请重新发起");
      }

      let verified;
      try {
        verified = parseAndVerifyRegistration({
          attestationObjectB64Url: params.attestationObject,
          clientDataJSONB64Url: params.clientDataJSON,
          expectedChallenge: ch.c,
          expectedRpId: ch.rp,
          allowedOrigins: params.allowedOrigins,
        });
      } catch (err) {
        throw errors.badRequest(
          err instanceof Error ? `Passkey 校验失败：${err.message}` : "Passkey 校验失败",
        );
      }

      const existing = db
        .select({ id: webauthnCredential.id })
        .from(webauthnCredential)
        .where(eq(webauthnCredential.credentialId, verified.credentialId))
        .get();
      if (existing) {
        throw errors.conflict("该 Passkey 凭证已经绑定过");
      }

      const cleanLabel = params.label.trim().slice(0, 60) || "Passkey 设备";
      const cleanTransports = (params.transports ?? [])
        .filter((t): t is string => typeof t === "string" && t.length <= 24)
        .slice(0, 6);

      const created = db
        .insert(webauthnCredential)
        .values({
          userId: params.userId,
          credentialId: verified.credentialId,
          publicKeySpki: verified.publicKeySpki,
          coseAlg: verified.coseAlg,
          counter: verified.counter,
          transportsJson: cleanTransports,
          label: cleanLabel,
          aaguid: verified.aaguid,
          createdAt: new Date(),
        })
        .returning()
        .get();
      if (!created) throw errors.internal("保存 Passkey 失败");
      acknowledgeDbWrite(db);
      return toDto(created);
    },

    beginAuthentication(rpId: string) {
      const challenge = crypto.randomBytes(32).toString("base64url");
      const creds = db
        .select({
          credentialId: webauthnCredential.credentialId,
          transportsJson: webauthnCredential.transportsJson,
        })
        .from(webauthnCredential)
        .all();

      const options = {
        challenge,
        rpId,
        timeout: 60_000,
        userVerification: "preferred",
        allowCredentials: creds.map((item) => ({
          type: "public-key",
          id: item.credentialId,
          transports: Array.isArray(item.transportsJson)
            ? item.transportsJson
            : undefined,
        })),
      };

      const cookie = buildWebAuthnChallengeCookie({
        c: challenge,
        t: "login",
        rp: rpId,
        exp: Date.now() + CHALLENGE_TTL_MS,
      });

      return { options, cookie };
    },

    async finishAuthentication(params: {
      credentialId: string;
      authenticatorData: string;
      clientDataJSON: string;
      signature: string;
      challengeCookieRaw: string | null | undefined;
      allowedOrigins: Set<string>;
    }): Promise<{
      token: string;
      user: { id: number; username: string; displayName: string };
    }> {
      const ch = verifyWebAuthnChallengeCookie(
        params.challengeCookieRaw,
        "login",
      );
      if (!ch) {
        throw errors.unauthorized("Passkey 登录挑战已过期，请重新验证");
      }
      if (!consumeChallengeOnce(ch.c)) {
        throw errors.unauthorized("Passkey 登录挑战已失效，请重试");
      }

      const cred = db
        .select()
        .from(webauthnCredential)
        .where(eq(webauthnCredential.credentialId, params.credentialId))
        .get();
      if (!cred) {
        throw errors.unauthorized("未找到对应的 Passkey 凭证");
      }

      const owner = db
        .select()
        .from(user)
        .where(and(eq(user.id, cred.userId), eq(user.isAdmin, true)))
        .get();
      if (!owner) {
        throw errors.unauthorized("管理员账号不存在");
      }

      const now = Date.now();
      if (owner.lockedUntil && owner.lockedUntil.getTime() > now) {
        throw errors.rateLimited("账号临时锁定中，请稍后再试");
      }

      let verified;
      try {
        verified = verifyAuthenticationAssertion({
          authenticatorDataB64Url: params.authenticatorData,
          clientDataJSONB64Url: params.clientDataJSON,
          signatureB64Url: params.signature,
          publicKeySpki: cred.publicKeySpki,
          coseAlg: cred.coseAlg,
          storedCounter: cred.counter,
          expectedChallenge: ch.c,
          expectedRpId: ch.rp,
          allowedOrigins: params.allowedOrigins,
        });
      } catch {
        throw errors.unauthorized("Passkey 签名验证失败");
      }

      if (!env.SITE_READ_ONLY) {
        const nowDate = new Date();
        db.transaction(
          (tx) => {
            tx.update(webauthnCredential)
              .set({ counter: verified.nextCounter, lastUsedAt: nowDate })
              .where(eq(webauthnCredential.id, cred.id))
              .run();
            tx.update(user)
              .set({ failedLoginCount: 0, lockedUntil: null, updatedAt: nowDate })
              .where(eq(user.id, owner.id))
              .run();
          },
          { behavior: "immediate" },
        );
        acknowledgeDbWrite(db);
      }

      const token = await signAdminToken({
        userId: owner.id,
        username: owner.username,
        tokenVersion: owner.tokenVersion,
      });

      return {
        token,
        user: {
          id: owner.id,
          username: owner.username,
          displayName: owner.displayName,
        },
      };
    },

    deleteCredential(userId: number, id: number): void {
      const res = db
        .delete(webauthnCredential)
        .where(
          and(
            eq(webauthnCredential.id, id),
            eq(webauthnCredential.userId, userId),
          ),
        )
        .run();
      if (res.changes === 0) throw errors.notFound("Passkey 不存在");
      acknowledgeDbWrite(db);
    },
  };
}

export function getPasskeyService() {
  return createPasskeyService(getDb());
}
