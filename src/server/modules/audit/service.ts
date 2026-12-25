import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { acknowledgeDbWrite } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { auditLog, user } from "@/server/db/schema";
import type {
  AuditListQuery,
  PaginatedAuditDto,
  RecordAuditInput,
} from "./contracts";

export function createAuditService(db: AppDatabase) {
  return {
    record(input: RecordAuditInput): void {
      db.insert(auditLog)
        .values({
          actorId: input.actorId,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId ?? "",
          metadataJson: input.metadata ?? null,
        })
        .run();
      acknowledgeDbWrite(db);
    },

    list(query: AuditListQuery): PaginatedAuditDto {
      const whereClause = query.resourceType
        ? eq(auditLog.resourceType, query.resourceType)
        : undefined;

      const countRow = db
        .select({ count: sql<number>`count(*)` })
        .from(auditLog)
        .where(whereClause)
        .get();
      const total = Number(countRow?.count ?? 0);
      const offset = (query.page - 1) * query.size;

      const rows = db
        .select({
          id: auditLog.id,
          actorId: auditLog.actorId,
          actorUsername: user.username,
          action: auditLog.action,
          resourceType: auditLog.resourceType,
          resourceId: auditLog.resourceId,
          metadataJson: auditLog.metadataJson,
          createdAt: auditLog.createdAt,
        })
        .from(auditLog)
        .leftJoin(user, eq(auditLog.actorId, user.id))
        .where(whereClause)
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
        .limit(query.size)
        .offset(offset)
        .all();

      return {
        items: rows.map((row) => ({
          id: row.id,
          actorId: row.actorId,
          actorUsername: row.actorUsername ?? null,
          action: row.action,
          resourceType: row.resourceType,
          resourceId: row.resourceId,
          metadata: row.metadataJson ?? null,
          createdAt: row.createdAt.toISOString(),
        })),
        total,
        page: query.page,
        size: query.size,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.size),
      };
    },
  };
}
