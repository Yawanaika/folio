import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { siteSetting } from "@/server/db/schema";
import { env } from "@/server/env";
import type { R2BackupConfig, R2ObjectSummary } from "@/server/storage/r2-client";

const r2HeadBucketMock = vi.fn();
const r2ListObjectsMock = vi.fn();
const uploadDatabaseBackupToR2Mock = vi.fn();

vi.mock("@/server/storage/r2-client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/storage/r2-client")>();
  return {
    ...actual,
    r2HeadBucket: (...args: unknown[]) => r2HeadBucketMock(...args),
    r2ListObjects: (...args: unknown[]) => r2ListObjectsMock(...args),
    uploadDatabaseBackupToR2: (...args: unknown[]) =>
      uploadDatabaseBackupToR2Mock(...args),
  };
});

import { createBackupService } from "./service";

const R2_ENV_KEYS = [
  "R2_ACCOUNT_ID",
  "R2_ENDPOINT",
  "R2_BUCKET",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_PREFIX",
  "R2_RETENTION_DAYS",
  "R2_ENCRYPT_KEY",
] as const;

const originalDbPath = env.DATABASE_PATH;
const originalReadOnly = env.SITE_READ_ONLY;
const savedR2Env: Record<string, string | undefined> = {};
for (const k of R2_ENV_KEYS) savedR2Env[k] = process.env[k];
const tempDirs: string[] = [];

function createTempDiskDb(): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "folio-backup-svc-test-"));
  tempDirs.push(dir);
  const dbPath = path.join(dir, "folio.db");
  const sqlite = openDatabase(dbPath);
  try {
    runMigrations(sqlite);
    sqlite
      .prepare(
        `INSERT OR REPLACE INTO "site_setting" ("key", "value_json", "updated_at") VALUES ('site.title', '"Backup Test"', ?)`,
      )
      .run(Date.now());
  } finally {
    sqlite.close();
  }
  return { dir, dbPath };
}

afterEach(() => {
  env.DATABASE_PATH = originalDbPath;
  env.SITE_READ_ONLY = originalReadOnly;
  for (const k of R2_ENV_KEYS) {
    if (savedR2Env[k] === undefined) delete process.env[k];
    else process.env[k] = savedR2Env[k];
  }
  r2HeadBucketMock.mockReset();
  r2ListObjectsMock.mockReset();
  uploadDatabaseBackupToR2Mock.mockReset();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("createBackupService", () => {
  it("resolves settings hierarchy (none -> env -> database), encrypts secrets, and validates SSRF/fields", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const service = createBackupService(db);

    try {
      for (const k of R2_ENV_KEYS) delete process.env[k];
      expect(service.getSettings()).toMatchObject({
        enabled: false,
        source: "none",
        accessKeyConfigured: false,
        secretKeyConfigured: false,
        encryptKeyConfigured: false,
      });

      // Env fallback exposes masked hint only
      process.env.R2_ACCOUNT_ID = "acct-env-01";
      process.env.R2_BUCKET = "env-bucket";
      process.env.R2_ACCESS_KEY_ID = "mock-env-access-9999";
      process.env.R2_SECRET_ACCESS_KEY = "mock-env-secret-value";
      process.env.R2_ENCRYPT_KEY = "mock-env-passphrase";
      expect(service.getSettings()).toMatchObject({
        enabled: true,
        source: "env",
        bucket: "env-bucket",
        accessKeyConfigured: true,
        accessKeyHint: "mock…9999",
        secretKeyConfigured: true,
        encryptKeyConfigured: true,
      });

      // Rejects invalid accountId, non-HTTPS endpoint, SSRF internal endpoint, and incomplete enabled config
      expect(() =>
        service.updateSettings({
          enabled: false,
          accountId: "bad account/id",
          endpoint: "",
          bucket: "b",
          prefix: "folio-backups/",
          retentionDays: 30,
        }),
      ).toThrow(/Account ID/);

      expect(() =>
        service.updateSettings({
          enabled: false,
          accountId: "",
          endpoint: "http://r2.example.com",
          bucket: "b",
          prefix: "folio-backups/",
          retentionDays: 30,
        }),
      ).toThrow(/https:\/\//);

      expect(() =>
        service.updateSettings({
          enabled: false,
          accountId: "",
          endpoint: "https://169.254.169.254/latest",
          bucket: "b",
          prefix: "folio-backups/",
          retentionDays: 30,
        }),
      ).toThrow(/内网|保留|公网/);

      expect(() =>
        service.updateSettings({
          enabled: true,
          accountId: "acct-db-01",
          endpoint: "",
          bucket: "db-bucket",
          prefix: "folio-backups/",
          retentionDays: 30,
        }),
      ).toThrow(/Access Key/);

      // Database settings override env and encrypt secrets at rest
      const saved = service.updateSettings({
        enabled: true,
        accountId: "acct-db-01",
        endpoint: "",
        bucket: "db-bucket",
        accessKeyId: "mock-db-access-7890",
        secretAccessKey: "mock-db-secret-value",
        encryptKey: "mock-backup-passphrase",
        prefix: "custom-prefix",
        retentionDays: 45,
      });

      expect(saved).toMatchObject({
        enabled: true,
        source: "database",
        accountId: "acct-db-01",
        bucket: "db-bucket",
        accessKeyConfigured: true,
        accessKeyHint: "mock…7890",
        secretKeyConfigured: true,
        encryptKeyConfigured: true,
        prefix: "custom-prefix/",
        retentionDays: 45,
      });

      const rawRow = db
        .select()
        .from(siteSetting)
        .where(eq(siteSetting.key, "private.backup.r2"))
        .get();
      const serialized = JSON.stringify(rawRow?.valueJson);
      expect(serialized).not.toContain("mock-db-access-7890");
      expect(serialized).not.toContain("mock-db-secret-value");
      expect(serialized).not.toContain("mock-backup-passphrase");
      expect(serialized).toContain("enc:v1:");

      // Partial update preserves existing secrets and clearEncryptKey clears only encryption passphrase
      const cleared = service.updateSettings({
        enabled: true,
        accountId: "acct-db-01",
        endpoint: "",
        bucket: "db-bucket",
        prefix: "custom-prefix/",
        retentionDays: 60,
        clearEncryptKey: true,
      });
      expect(cleared.accessKeyConfigured).toBe(true);
      expect(cleared.secretKeyConfigured).toBe(true);
      expect(cleared.encryptKeyConfigured).toBe(false);
      expect(cleared.retentionDays).toBe(60);
    } finally {
      sqlite.close();
    }
  });

  it("creates a verified downloadable gzip hot-backup snapshot and cleans up temp directory", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const { dbPath } = createTempDiskDb();
    env.DATABASE_PATH = dbPath;
    const service = createBackupService(db);

    try {
      const snap = await service.createDownloadableGzipSnapshot();
      expect(snap.filename).toMatch(/^folio-.*\.db\.gz$/);
      const rawDb = zlib.gunzipSync(snap.buffer);
      expect(rawDb.length).toBe(snap.rawBytes);
      expect(crypto.createHash("sha256").update(rawDb).digest("hex")).toBe(
        snap.sha256,
      );

      // Verify restored bytes open as a valid SQLite database containing seeded row
      const verifyDir = fs.mkdtempSync(
        path.join(os.tmpdir(), "folio-snap-verify-"),
      );
      tempDirs.push(verifyDir);
      const restoredPath = path.join(verifyDir, "restored.db");
      fs.writeFileSync(restoredPath, rawDb);
      const checkConn = openDatabase(restoredPath, {
        readonly: true,
        fileMustExist: true,
      });
      try {
        const row = checkConn
          .prepare(
            `SELECT "value_json" AS v FROM "site_setting" WHERE "key" = 'site.title'`,
          )
          .get() as { v: string };
        expect(row.v).toBe('"Backup Test"');
      } finally {
        checkConn.close();
      }

      // Missing source DB throws clear error
      env.DATABASE_PATH = path.join(verifyDir, "does-not-exist.db");
      await expect(service.createDownloadableGzipSnapshot()).rejects.toThrow(
        /未找到数据库文件/,
      );
    } finally {
      sqlite.close();
    }
  });

  it("tests R2 connection, filters remote backups, persists upload status, and skips status write in read-only mode", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const { dbPath } = createTempDiskDb();
    env.DATABASE_PATH = dbPath;
    const service = createBackupService(db);

    try {
      for (const k of R2_ENV_KEYS) delete process.env[k];
      await expect(service.testR2Connection()).rejects.toThrow(
        /尚未完成 Cloudflare R2 配置/,
      );
      expect(await service.listRemoteBackups()).toEqual([]);

      service.updateSettings({
        enabled: true,
        accountId: "acct-sync-01",
        endpoint: "",
        bucket: "sync-bucket",
        accessKeyId: "mock-sync-access-key",
        secretAccessKey: "mock-sync-secret-key",
        encryptKey: "mock-sync-passphrase",
        prefix: "folio-backups/",
        retentionDays: 14,
      });

      const remoteItems: R2ObjectSummary[] = [
        {
          key: "folio-backups/folio-2027-01-01.db.gz.enc",
          size: 4096,
          lastModified: "2027-01-01T00:00:00.000Z",
          etag: "e1",
        },
        {
          key: "folio-backups/folio-2027-01-01.db.meta.json",
          size: 256,
          lastModified: "2027-01-01T00:00:00.000Z",
          etag: "e2",
        },
      ];
      r2HeadBucketMock.mockResolvedValueOnce(undefined);
      r2ListObjectsMock.mockResolvedValueOnce(remoteItems);

      const testResult = await service.testR2Connection();
      expect(testResult).toEqual({
        ok: true,
        bucket: "sync-bucket",
        objectsCount: 2,
      });
      // Confirm decrypted credentials were passed to r2HeadBucket
      const passedConfig = r2HeadBucketMock.mock.calls[0]?.[0] as R2BackupConfig;
      expect(passedConfig.accessKeyId).toBe("mock-sync-access-key");
      expect(passedConfig.secretAccessKey).toBe("mock-sync-secret-key");
      expect(passedConfig.encryptKey).toBe("mock-sync-passphrase");

      // listRemoteBackups filters out .meta.json
      r2ListObjectsMock.mockResolvedValueOnce(remoteItems);
      const listed = await service.listRemoteBackups();
      expect(listed).toHaveLength(1);
      expect(listed[0]?.key).toBe("folio-backups/folio-2027-01-01.db.gz.enc");

      // triggerR2Backup success persists sync metadata
      uploadDatabaseBackupToR2Mock.mockResolvedValueOnce({
        dataKey: "folio-backups/folio-ok.db.gz.enc",
        metaKey: "folio-backups/folio-ok.db.meta.json",
        uploadedBytes: 12345,
        encrypted: true,
        prunedCount: 1,
      });
      const uploadOk = await service.triggerR2Backup();
      expect(uploadOk.dataKey).toBe("folio-backups/folio-ok.db.gz.enc");
      expect(uploadOk.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(service.getSettings()).toMatchObject({
        lastSyncKey: "folio-backups/folio-ok.db.gz.enc",
        lastSyncBytes: 12345,
        lastSyncError: null,
      });

      // triggerR2Backup failure records lastSyncError and throws 502 upstream
      uploadDatabaseBackupToR2Mock.mockRejectedValueOnce(
        new Error("R2 PUT 503"),
      );
      await expect(service.triggerR2Backup()).rejects.toMatchObject({
        status: 502,
        message: expect.stringContaining("R2 PUT 503"),
      });
      expect(service.getSettings().lastSyncError).toBe("R2 PUT 503");

      // Under SITE_READ_ONLY=true, emergency triggerR2Backup still uploads without writing status
      env.SITE_READ_ONLY = true;
      uploadDatabaseBackupToR2Mock.mockResolvedValueOnce({
        dataKey: "folio-backups/folio-ro.db.gz.enc",
        metaKey: "folio-backups/folio-ro.db.meta.json",
        uploadedBytes: 9999,
        encrypted: true,
        prunedCount: 0,
      });
      const roResult = await service.triggerR2Backup();
      expect(roResult.dataKey).toBe("folio-backups/folio-ro.db.gz.enc");
      // SQLite row stayed untouched (still has previous error & previous sync key)
      expect(service.getSettings().lastSyncKey).toBe(
        "folio-backups/folio-ok.db.gz.enc",
      );
      expect(service.getSettings().lastSyncError).toBe("R2 PUT 503");
    } finally {
      sqlite.close();
    }
  });
});
