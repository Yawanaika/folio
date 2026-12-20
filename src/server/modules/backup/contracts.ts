import { z } from "zod";
import type { R2ObjectSummary } from "@/server/storage/r2-client";

export const updateR2BackupSettingsInput = z.object({
  enabled: z.boolean(),
  accountId: z.string().trim().max(120).default(""),
  endpoint: z.string().trim().max(400).default(""),
  bucket: z.string().trim().max(120).default(""),
  accessKeyId: z.string().trim().max(200).optional(),
  secretAccessKey: z.string().trim().max(256).optional(),
  prefix: z.string().trim().max(120).default("folio-backups/"),
  retentionDays: z.coerce.number().int().min(1).max(3650).default(30),
  encryptKey: z.string().trim().max(256).optional(),
  clearEncryptKey: z.boolean().optional(),
});

export const backupActionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("test_r2") }),
  z.object({ action: z.literal("sync_r2") }),
]);

export type UpdateR2BackupSettingsInput = z.infer<
  typeof updateR2BackupSettingsInput
>;
export type BackupActionInput = z.infer<typeof backupActionInput>;

export interface R2BackupSettingsView {
  enabled: boolean;
  source: "database" | "env" | "none";
  accountId: string;
  endpoint: string;
  bucket: string;
  accessKeyConfigured: boolean;
  accessKeyHint: string;
  secretKeyConfigured: boolean;
  encryptKeyConfigured: boolean;
  prefix: string;
  retentionDays: number;
  lastSyncedAt: string | null;
  lastSyncKey: string | null;
  lastSyncBytes: number | null;
  lastSyncError: string | null;
  dbSizeBytes: number | null;
  remoteBackups?: R2ObjectSummary[];
}
