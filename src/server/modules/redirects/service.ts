import "server-only";
import { desc, eq, inArray, sql } from "drizzle-orm";
import {
  acknowledgeDbWrite,
  getDbCache,
  invalidateDbCache,
} from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { isSqliteUniqueError } from "@/server/db/errors";
import {
  notFoundLog,
  redirectRule,
  type RedirectStatusCode,
} from "@/server/db/schema";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";
import {
  isSafeRedirectTarget,
  normalizeRedirectSourcePath,
  type CreateRedirectInput,
  type NotFoundLogDto,
  type RedirectRuleDto,
  type UpdateRedirectInput,
} from "./contracts";

interface ActiveRedirectEntry {
  id: number;
  targetUrl: string;
  statusCode: RedirectStatusCode;
}

const MAX_NOT_FOUND_ROWS = 500;
const MAX_REDIRECT_HOPS = 16;

function assertNoRedirectCycle(
  db: AppDatabase,
  sourcePath: string,
  targetUrl: string,
  excludeId?: number,
): void {
  if (!targetUrl.startsWith("/")) return;
  const firstHop = normalizeRedirectSourcePath(targetUrl);
  if (firstHop === sourcePath) {
    throw errors.validation("源路径与目标路径不能相同（避免循环重定向）");
  }

  const enabledRules = db
    .select({
      id: redirectRule.id,
      sourcePath: redirectRule.sourcePath,
      targetUrl: redirectRule.targetUrl,
    })
    .from(redirectRule)
    .where(eq(redirectRule.isEnabled, true))
    .all();

  const nextMap = new Map<string, string>();
  for (const rule of enabledRules) {
    if (excludeId !== undefined && rule.id === excludeId) continue;
    nextMap.set(rule.sourcePath, rule.targetUrl);
  }

  let cursor = firstHop;
  const visited = new Set<string>([sourcePath]);
  for (let hops = 0; hops < MAX_REDIRECT_HOPS; hops += 1) {
    if (visited.has(cursor)) {
      throw errors.validation("重定向目标存在循环链路，请调整目标路径");
    }
    visited.add(cursor);
    const nextTarget = nextMap.get(cursor);
    if (!nextTarget || !nextTarget.startsWith("/")) break;
    cursor = normalizeRedirectSourcePath(nextTarget);
  }
}

export function createRedirectsService(db: AppDatabase) {
  function toDto(row: typeof redirectRule.$inferSelect): RedirectRuleDto {
    return {
      id: row.id,
      sourcePath: row.sourcePath,
      targetUrl: row.targetUrl,
      statusCode: row.statusCode,
      hitCount: row.hitCount,
      isEnabled: row.isEnabled,
      note: row.note,
      lastHitAt: row.lastHitAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function getActiveLookupMap(): Map<string, ActiveRedirectEntry> {
    return getDbCache(db).getOrCompute(["redirects"], "redirects:activeMap", () => {
      const rows = db
        .select({
          id: redirectRule.id,
          sourcePath: redirectRule.sourcePath,
          targetUrl: redirectRule.targetUrl,
          statusCode: redirectRule.statusCode,
        })
        .from(redirectRule)
        .where(eq(redirectRule.isEnabled, true))
        .all();
      const map = new Map<string, ActiveRedirectEntry>();
      for (const r of rows) {
        if (!isSafeRedirectTarget(r.targetUrl)) continue;
        map.set(r.sourcePath, {
          id: r.id,
          targetUrl: r.targetUrl,
          statusCode: r.statusCode,
        });
      }
      return map;
    });
  }

  return {
    resolve(rawPath: string): ActiveRedirectEntry | null {
      const norm = normalizeRedirectSourcePath(rawPath);
      if (!norm || norm === "/") return null;
      return getActiveLookupMap().get(norm) ?? null;
    },

    recordHit(id: number): void {
      if (env.SITE_READ_ONLY) return;
      try {
        db.update(redirectRule)
          .set({
            hitCount: sql`${redirectRule.hitCount} + 1`,
            lastHitAt: new Date(),
          })
          .where(eq(redirectRule.id, id))
          .run();
        acknowledgeDbWrite(db);
      } catch {
        // Never fail an HTTP redirect if hit counter write is transiently busy.
      }
    },

    listAdmin(): RedirectRuleDto[] {
      return db
        .select()
        .from(redirectRule)
        .orderBy(desc(redirectRule.hitCount), desc(redirectRule.id))
        .all()
        .map(toDto);
    },

    create(input: CreateRedirectInput): RedirectRuleDto {
      if (input.isEnabled) {
        assertNoRedirectCycle(db, input.sourcePath, input.targetUrl);
      }
      const now = new Date();
      try {
        const created = db
          .insert(redirectRule)
          .values({
            sourcePath: input.sourcePath,
            targetUrl: input.targetUrl,
            statusCode: input.statusCode,
            isEnabled: input.isEnabled,
            note: input.note,
            hitCount: 0,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
        if (!created) throw errors.internal("创建重定向规则失败");
        // If this path existed in 404 log, clear it automatically now that it's fixed!
        db.delete(notFoundLog)
          .where(eq(notFoundLog.path, input.sourcePath))
          .run();
        invalidateDbCache(db, ["redirects", "stats"]);
        return toDto(created);
      } catch (err) {
        if (isSqliteUniqueError(err)) {
          throw errors.conflict(`源路径 "${input.sourcePath}" 已存在重定向规则`);
        }
        throw err;
      }
    },

    update(id: number, input: UpdateRedirectInput): RedirectRuleDto {
      const existing = db
        .select()
        .from(redirectRule)
        .where(eq(redirectRule.id, id))
        .get();
      if (!existing) throw errors.notFound("重定向规则不存在");

      const nextSource = input.sourcePath ?? existing.sourcePath;
      const nextTarget = input.targetUrl ?? existing.targetUrl;
      const nextEnabled = input.isEnabled ?? existing.isEnabled;
      if (normalizeRedirectSourcePath(nextTarget) === nextSource) {
        throw errors.validation("源路径与目标路径不能相同（避免循环重定向）");
      }
      if (nextEnabled) {
        assertNoRedirectCycle(db, nextSource, nextTarget, id);
      }

      try {
        const updated = db
          .update(redirectRule)
          .set({
            sourcePath: nextSource,
            targetUrl: nextTarget,
            ...(input.statusCode !== undefined
              ? { statusCode: input.statusCode }
              : {}),
            ...(input.isEnabled !== undefined
              ? { isEnabled: input.isEnabled }
              : {}),
            ...(input.note !== undefined ? { note: input.note } : {}),
            updatedAt: new Date(),
          })
          .where(eq(redirectRule.id, id))
          .returning()
          .get();
        if (!updated) throw errors.notFound("重定向规则不存在");
        invalidateDbCache(db, ["redirects"]);
        return toDto(updated);
      } catch (err) {
        if (isSqliteUniqueError(err)) {
          throw errors.conflict(`源路径 "${nextSource}" 已被其他规则占用`);
        }
        throw err;
      }
    },

    delete(id: number): void {
      const res = db
        .delete(redirectRule)
        .where(eq(redirectRule.id, id))
        .run();
      if (res.changes === 0) throw errors.notFound("重定向规则不存在");
      invalidateDbCache(db, ["redirects"]);
    },

    recordNotFound(rawPath: string, referrerHost = ""): void {
      if (env.SITE_READ_ONLY) return;
      const norm = normalizeRedirectSourcePath(rawPath).slice(0, 260);
      if (!norm || norm === "/") return;
      if (
        norm.startsWith("/admin") ||
        norm.startsWith("/api") ||
        norm.startsWith("/_next")
      ) {
        return;
      }
      const now = new Date();
      db.transaction(
        (tx) => {
          tx.insert(notFoundLog)
            .values({
              path: norm,
              hitCount: 1,
              lastReferrerHost: referrerHost.slice(0, 120),
              firstSeenAt: now,
              lastSeenAt: now,
            })
            .onConflictDoUpdate({
              target: notFoundLog.path,
              set: {
                hitCount: sql`${notFoundLog.hitCount} + 1`,
                lastReferrerHost: referrerHost
                  ? referrerHost.slice(0, 120)
                  : sql`${notFoundLog.lastReferrerHost}`,
                lastSeenAt: now,
              },
            })
            .run();

          // Bound table growth to MAX_NOT_FOUND_ROWS
          const overflow = tx
            .select({ id: notFoundLog.id })
            .from(notFoundLog)
            .orderBy(desc(notFoundLog.hitCount), desc(notFoundLog.lastSeenAt))
            .limit(200)
            .offset(MAX_NOT_FOUND_ROWS)
            .all();
          if (overflow.length > 0) {
            tx.delete(notFoundLog)
              .where(
                inArray(
                  notFoundLog.id,
                  overflow.map((r) => r.id),
                ),
              )
              .run();
          }
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["stats"]);
    },

    listTopNotFound(limit = 30): NotFoundLogDto[] {
      const capped = Math.min(100, Math.max(1, limit));
      return db
        .select()
        .from(notFoundLog)
        .orderBy(desc(notFoundLog.hitCount), desc(notFoundLog.lastSeenAt))
        .limit(capped)
        .all()
        .map((r) => ({
          id: r.id,
          path: r.path,
          hitCount: r.hitCount,
          lastReferrerHost: r.lastReferrerHost,
          firstSeenAt: r.firstSeenAt.toISOString(),
          lastSeenAt: r.lastSeenAt.toISOString(),
        }));
    },

    deleteNotFound(id?: number): void {
      if (id !== undefined) {
        db.delete(notFoundLog).where(eq(notFoundLog.id, id)).run();
      } else {
        db.delete(notFoundLog).run();
      }
      invalidateDbCache(db, ["stats"]);
    },
  };
}
