import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { getAuthSecret } from "@/server/env";
import {
  ADMIN_JWT_AUDIENCE,
  ADMIN_JWT_ISSUER,
  ADMIN_SESSION_TTL_SECONDS,
  GITHUB_JWT_AUDIENCE,
  GITHUB_SESSION_TTL_SECONDS,
  OAUTH_JWT_AUDIENCE,
  OAUTH_SESSION_TTL_SECONDS,
  OAUTH_STATE_JWT_AUDIENCE,
  OAUTH_STATE_TTL_SECONDS,
} from "./constants";

export interface AdminTokenClaims {
  sub: string;
  username: string;
  role: "admin";
}

export interface GithubTokenClaims {
  sub: string;
  login: string;
  role: "github";
}

export interface OAuthTokenClaims {
  sub: string;
  provider: string;
  role: "oauth";
}

export interface OAuthStateClaims {
  nonce: string;
  provider: string;
  intent: "visitor" | "admin" | "bind_admin";
  returnTo: string;
  codeVerifier?: string;
}

export async function signAdminToken(payload: {
  userId: number;
  username: string;
}): Promise<string> {
  return new SignJWT({
    username: payload.username,
    role: "admin",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ADMIN_JWT_ISSUER)
    .setAudience(ADMIN_JWT_AUDIENCE)
    .setSubject(String(payload.userId))
    .setIssuedAt()
    .setExpirationTime(`${ADMIN_SESSION_TTL_SECONDS}s`)
    .sign(getAuthSecret());
}

export async function verifyAdminToken(
  token: string,
): Promise<AdminTokenClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getAuthSecret(), {
      algorithms: ["HS256"],
      issuer: ADMIN_JWT_ISSUER,
      audience: ADMIN_JWT_AUDIENCE,
    });

    if (
      payload.role !== "admin" ||
      typeof payload.sub !== "string" ||
      typeof payload.username !== "string"
    ) {
      return null;
    }

    return {
      sub: payload.sub,
      username: payload.username,
      role: "admin",
    };
  } catch {
    return null;
  }
}

export async function signGithubToken(payload: {
  userId: number;
  login: string;
}): Promise<string> {
  return new SignJWT({
    login: payload.login,
    role: "github",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ADMIN_JWT_ISSUER)
    .setAudience(GITHUB_JWT_AUDIENCE)
    .setSubject(String(payload.userId))
    .setIssuedAt()
    .setExpirationTime(`${GITHUB_SESSION_TTL_SECONDS}s`)
    .sign(getAuthSecret());
}

export async function verifyGithubToken(
  token: string,
): Promise<GithubTokenClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getAuthSecret(), {
      algorithms: ["HS256"],
      issuer: ADMIN_JWT_ISSUER,
      audience: GITHUB_JWT_AUDIENCE,
    });

    if (
      payload.role !== "github" ||
      typeof payload.sub !== "string" ||
      typeof payload.login !== "string" ||
      !payload.sub ||
      !payload.login
    ) {
      return null;
    }

    return {
      sub: payload.sub,
      login: payload.login,
      role: "github",
    };
  } catch {
    return null;
  }
}

export async function signOAuthToken(payload: {
  accountId: number;
  provider: string;
}): Promise<string> {
  return new SignJWT({
    provider: payload.provider,
    role: "oauth",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ADMIN_JWT_ISSUER)
    .setAudience(OAUTH_JWT_AUDIENCE)
    .setSubject(String(payload.accountId))
    .setIssuedAt()
    .setExpirationTime(`${OAUTH_SESSION_TTL_SECONDS}s`)
    .sign(getAuthSecret());
}

export async function verifyOAuthToken(
  token: string,
): Promise<OAuthTokenClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getAuthSecret(), {
      algorithms: ["HS256"],
      issuer: ADMIN_JWT_ISSUER,
      audience: OAUTH_JWT_AUDIENCE,
    });

    if (
      payload.role !== "oauth" ||
      typeof payload.sub !== "string" ||
      typeof payload.provider !== "string" ||
      !payload.sub ||
      !payload.provider
    ) {
      return null;
    }

    return {
      sub: payload.sub,
      provider: payload.provider,
      role: "oauth",
    };
  } catch {
    return null;
  }
}

export async function signOAuthStateToken(
  payload: OAuthStateClaims,
): Promise<string> {
  return new SignJWT({
    nonce: payload.nonce,
    provider: payload.provider,
    intent: payload.intent,
    returnTo: payload.returnTo,
    ...(payload.codeVerifier ? { codeVerifier: payload.codeVerifier } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ADMIN_JWT_ISSUER)
    .setAudience(OAUTH_STATE_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${OAUTH_STATE_TTL_SECONDS}s`)
    .sign(getAuthSecret());
}

export async function verifyOAuthStateToken(
  token: string,
): Promise<OAuthStateClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getAuthSecret(), {
      algorithms: ["HS256"],
      issuer: ADMIN_JWT_ISSUER,
      audience: OAUTH_STATE_JWT_AUDIENCE,
    });
    if (
      typeof payload.nonce !== "string" ||
      typeof payload.provider !== "string" ||
      (payload.intent !== "visitor" &&
        payload.intent !== "admin" &&
        payload.intent !== "bind_admin") ||
      typeof payload.returnTo !== "string"
    ) {
      return null;
    }
    return {
      nonce: payload.nonce,
      provider: payload.provider,
      intent: payload.intent,
      returnTo: payload.returnTo,
      codeVerifier:
        typeof payload.codeVerifier === "string"
          ? payload.codeVerifier
          : undefined,
    };
  } catch {
    return null;
  }
}
