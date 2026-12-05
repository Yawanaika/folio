import "server-only";
import { cookies } from "next/headers";
import type { user as userTable } from "@/server/db/schema";
import { setAuditActor } from "@/server/http/audit-context";
import { errors } from "@/server/http/errors";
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
  return admin?.isAdmin ? admin : null;
}

export async function requireAdmin(): Promise<AdminUser> {
  const admin = await getAdminSession();
  if (!admin) throw errors.unauthorized();
  setAuditActor({ id: admin.id, username: admin.username });
  return admin;
}
