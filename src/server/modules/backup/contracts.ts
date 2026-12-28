import { z } from "zod";
import type { R2ObjectSummary } from "@/server/storage/r2-client";
import type { ReconcileSummary } from "@/server/storage/reconcile-core";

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

export type ReadableArchiveFormat = "json" | "markdown";

export interface StoredReconcileRecord {
  ranAt: string;
  elapsedMs: number;
  summary: ReconcileSummary;
}

export interface SystemHealthOverview {
  checkedAt: string;
  healthy: boolean;
  anomalies: string[];
  database: {
    name: string;
    isMemory: boolean;
    dbBytes: number | null;
    walBytes: number | null;
    shmBytes: number | null;
    totalBytes: number | null;
    journalMode: string;
    pageSize: number;
    pageCount: number;
    freelistCount: number;
    latestMigration: string | null;
    readOnlyMode: boolean;
  };
  backups: {
    r2Enabled: boolean;
    r2Source: "database" | "env" | "none";
    r2Bucket: string;
    r2LastSyncedAt: string | null;
    r2LastSyncBytes: number | null;
    r2LastSyncError: string | null;
    localBackupCount: number;
    localLatestFile: string | null;
    localLatestAt: string | null;
    localLatestBytes: number | null;
  };
  syncs: {
    friends: {
      total: number;
      pendingApplications: number;
      rssSubscribed: number;
      rssErrorCount: number;
      checkFailedCount: number;
      lastSyncedAt: string | null;
      errors: Array<{ id: number; name: string; error: string }>;
    };
    anime: {
      enabled: boolean;
      configured: boolean;
      status: "ok" | "error" | "never";
      syncedAt: string | null;
      lastError: string | null;
      itemCount: number;
    };
    games: {
      enabled: boolean;
      configured: boolean;
      status: "ok" | "error" | "never";
      syncedAt: string | null;
      lastError: string | null;
      totalGames: number;
    };
    deadLinks: {
      lastCheckedAt: string | null;
      totalScanned: number;
      brokenCount: number;
    };
  };
  lastReconcile: StoredReconcileRecord | null;
}

export interface OnlineReconcileResult {
  ranAt: string;
  elapsedMs: number;
  summary: ReconcileSummary;
}

export interface ReadableArchiveCounts {
  posts: number;
  notes: number;
  pages: number;
  memos: number;
  books: number;
  bookmarks: number;
  albums: number;
  photos: number;
  projects: number;
  friends: number;
  externalLinks: number;
  musicPlaylists: number;
  redirects: number;
}

export interface ReadableArchiveResult {
  format: ReadableArchiveFormat;
  filename: string;
  contentType: string;
  buffer: Buffer;
  counts: ReadableArchiveCounts;
}
