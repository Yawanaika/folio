import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { getAuthSecret } from "@/server/env";
import {
  ADMIN_JWT_AUDIENCE,
  ADMIN_JWT_ISSUER,
  ADMIN_SESSION_TTL_SECONDS,
} from "./constants";

export interface AdminTokenClaims {
  sub: string;
  username: string;
  role: "admin";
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
