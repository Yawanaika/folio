import { z } from "zod";

export const auditListQuery = z.object({
  resourceType: z.string().trim().min(1).max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(30),
});

export type AuditListQuery = z.infer<typeof auditListQuery>;

export interface RecordAuditInput {
  actorId: number | null;
  action: string;
  resourceType: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditLogDto {
  id: number;
  actorId: number | null;
  actorUsername: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface PaginatedAuditDto {
  items: AuditLogDto[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
}
