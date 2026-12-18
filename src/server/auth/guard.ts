import "server-only";
import { cookies } from "next/headers";
import type { user as userTable } from "@/server/db/schema";
import { setAuditActor } from "@/server/http/audit-context";
import { errors } from "@/server/http/errors";
import { extractBearerToken, verifyBotApiToken } from "./bot-token";
import { ADMIN_COOKIE } from "./constants";

export type AdminUser = typeof userTable.$inferSelect;

/**
 * Validates the admin session on every request. Checks JWT signature, issuer,
 * audience, role, and re-verifies against SQLite that the user still exists
 * and holds admin privileges.
 */
export async function getAdminSession(): Promise<AdminUser | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;

  const { verifyAdminToken } = await import("./session");
  const claims = await verifyAdminToken(token);
  if (!claims) return null;

  const id = Number(claims.sub);
  if (!Number.isSafeInteger(id) || id <= 0) return null;

  const [{ getDb }, { user }, { eq }] = await Promise.all([
    import("@/server/db/client"),
    import("@/server/db/schema"),
    import("drizzle-orm"),
  ]);

  const admin = getDb().select().from(user).where(eq(user.id, id)).get();
  if (!admin?.isAdmin) return null;
  if (admin.tokenVersion !== claims.ver) return null;
  return admin;
}

/**
 * Validates server-to-server Bearer token auth for trusted Bot integrations.
 * Reads the active token from Admin Bot Settings (database first, env fallback)
 * and binds to the primary admin account while tagging audit logs distinctly.
 */
export async function getBotAdminSession(): Promise<AdminUser | null> {
  let authHeader: string | null = null;
  try {
    const nextHeaders = await import("next/headers");
    if (typeof nextHeaders.headers !== "function") {
      return null;
    }
    authHeader = (await nextHeaders.headers()).get("authorization");
  } catch {
    return null;
  }

  if (!extractBearerToken(authHeader)) {
    return null;
  }

  const { getBotService } = await import("@/server/modules/bot");
  const configuredToken = getBotService().getRuntimeApiToken();
  if (!configuredToken || !verifyBotApiToken(authHeader, configuredToken)) {
    return null;
  }

  const [{ getDb }, { user }, { asc, eq }] = await Promise.all([
    import("@/server/db/client"),
    import("@/server/db/schema"),
    import("drizzle-orm"),
  ]);

  const admin = getDb()
    .select()
    .from(user)
    .where(eq(user.isAdmin, true))
    .orderBy(asc(user.id))
    .limit(1)
    .get();
  return admin ?? null;
}

/**
 * Requires an interactive admin session cookie (rejects Bot Bearer tokens).
 * Use on sensitive security/configuration routes (password change, OAuth,
 * Bot/Imagebed secrets, site settings, audit log).
 */
export async function requireAdminSession(): Promise<AdminUser> {
  const admin = await getAdminSession();
  if (admin) {
    setAuditActor({ id: admin.id, username: admin.username });
    return admin;
  }

  throw errors.unauthorized();
}

export async function requireAdmin(): Promise<AdminUser> {
  const admin = await getAdminSession();
  if (admin) {
    setAuditActor({ id: admin.id, username: admin.username });
    return admin;
  }

  const botAdmin = await getBotAdminSession();
  if (botAdmin) {
    setAuditActor({ id: botAdmin.id, username: `${botAdmin.username}(bot)` });
    return botAdmin;
  }

  throw errors.unauthorized();
}
