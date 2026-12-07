import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { getAuthSecret } from "@/server/env";
import {
  ADMIN_JWT_AUDIENCE,
  ADMIN_JWT_ISSUER,
  ADMIN_SESSION_TTL_SECONDS,
  GITHUB_JWT_AUDIENCE,
  GITHUB_SESSION_TTL_SECONDS,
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
