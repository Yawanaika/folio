import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { eq } from "drizzle-orm";
import { acknowledgeDbWrite } from "@/server/cache/runtime-cache";
import { createSecretBox } from "@/server/crypto/secret-box";
import type { AppDatabase } from "@/server/db/client";
import { openDatabase } from "@/server/db/open";
import { siteSetting } from "@/server/db/schema";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";
import { logError } from "@/server/http/logger";
import { assertPublicHostSync } from "@/server/storage/public-ip";
import {
  normalizeR2Prefix,
  r2HeadBucket,
  r2ListObjects,
  resolveR2ConfigFromEnv,
  uploadDatabaseBackupToR2,
  type R2BackupConfig,
  type R2ObjectSummary,
  type R2UploadResult,
} from "@/server/storage/r2-client";
import {
  updateR2BackupSettingsInput,
  type R2BackupSettingsView,
  type UpdateR2BackupSettingsInput,
} from "./contracts";

const gzipAsync = promisify(zlib.gzip);
const R2_SETTINGS_KEY = "private.backup.r2";

const r2SecretBox = createSecretBox({
  namespace: "folio-backup-r2",
  prefix: "enc:v1:",
  label: "Cloudflare R2 备份密钥",
});

interface StoredR2Settings {
  enabled: boolean;
  accountId: string;
  endpoint: string;
  bucket: string;
  accessKeyEnc: string;
  accessKeyHint: string;
  secretKeyEnc: string;
  encryptKeyEnc: string;
  prefix: string;
  retentionDays: number;
  lastSyncedAt: string | null;
  lastSyncKey: string | null;
  lastSyncBytes: number | null;
  lastSyncError: string | null;
}

function maskHint(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (s.length <= 6) return `${s.slice(0, 2)}***`;
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

function parseStored(raw: unknown): StoredR2Settings | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return {
    enabled: Boolean(o.enabled),
    accountId: typeof o.accountId === "string" ? o.accountId : "",
    endpoint: typeof o.endpoint === "string" ? o.endpoint : "",
    bucket: typeof o.bucket === "string" ? o.bucket : "",
    accessKeyEnc: typeof o.accessKeyEnc === "string" ? o.accessKeyEnc : "",
    accessKeyHint: typeof o.accessKeyHint === "string" ? o.accessKeyHint : "",
    secretKeyEnc: typeof o.secretKeyEnc === "string" ? o.secretKeyEnc : "",
    encryptKeyEnc: typeof o.encryptKeyEnc === "string" ? o.encryptKeyEnc : "",
    prefix: normalizeR2Prefix(typeof o.prefix === "string" ? o.prefix : undefined),
    retentionDays:
      typeof o.retentionDays === "number" && o.retentionDays >= 1
        ? Math.min(3650, Math.round(o.retentionDays))
        : 30,
    lastSyncedAt: typeof o.lastSyncedAt === "string" ? o.lastSyncedAt : null,
    lastSyncKey: typeof o.lastSyncKey === "string" ? o.lastSyncKey : null,
    lastSyncBytes: typeof o.lastSyncBytes === "number" ? o.lastSyncBytes : null,
    lastSyncError: typeof o.lastSyncError === "string" ? o.lastSyncError : null,
  };
}

function getDbFileSize(): number | null {
  try {
    return fs.statSync(path.resolve(env.DATABASE_PATH)).size;
  } catch {
    return null;
  }
}

export function createBackupService(db: AppDatabase) {
  function readStored(): StoredR2Settings | null {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, R2_SETTINGS_KEY))
      .get();
    if (!row) return null;
    if (typeof row.valueJson === "string") {
      try {
        return parseStored(JSON.parse(row.valueJson));
      } catch {
        return null;
      }
    }
    return parseStored(row.valueJson);
  }

  function writeStored(next: StoredR2Settings): void {
    const now = new Date();
    db.insert(siteSetting)
      .values({ key: R2_SETTINGS_KEY, valueJson: next, updatedAt: now })
      .onConflictDoUpdate({
        target: siteSetting.key,
        set: { valueJson: next, updatedAt: now },
      })
      .run();
    acknowledgeDbWrite(db);
  }

  function getRuntimeR2Config(): R2BackupConfig | null {
    const stored = readStored();
    if (stored && stored.bucket && stored.accessKeyEnc && stored.secretKeyEnc) {
      const cleanAccountId = stored.accountId.trim();
      const validAccountId = /^[a-z0-9-]{1,64}$/i.test(cleanAccountId)
        ? cleanAccountId
        : "";
      const endpoint =
        stored.endpoint.trim() ||
        (validAccountId
          ? `https://${validAccountId}.r2.cloudflarestorage.com`
          : "");
      if (endpoint) {
        return {
          endpoint: endpoint.replace(/\/+$/, ""),
          bucket: stored.bucket.trim(),
          accessKeyId: r2SecretBox.decrypt(stored.accessKeyEnc),
          secretAccessKey: r2SecretBox.decrypt(stored.secretKeyEnc),
          prefix: normalizeR2Prefix(stored.prefix),
          retentionDays: stored.retentionDays,
          encryptKey: stored.encryptKeyEnc
            ? r2SecretBox.decrypt(stored.encryptKeyEnc)
            : undefined,
        };
      }
    }
    return resolveR2ConfigFromEnv(process.env);
  }

  async function createVerifiedHotBackupFile(): Promise<{
    tempDir: string;
    dbPath: string;
    bytes: Buffer;
    meta: {
      file: string;
      createdAt: string;
      size: number;
      sha256: string;
      migration: string | null;
      integrityOk: boolean;
      foreignKeyViolations: number;
    };
  }> {
    const sourcePath = path.resolve(env.DATABASE_PATH);
    if (!fs.existsSync(sourcePath)) {
      throw errors.internal("未找到数据库文件，无法创建热备");
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "folio-hot-backup-"));
    try {
      const createdAt = new Date();
      const stamp = `folio-${createdAt.toISOString().replace(/[:.]/g, "-")}`;
      const dbPath = path.join(tempDir, `${stamp}.db`);

      const source = openDatabase(sourcePath, {
        readonly: true,
        fileMustExist: true,
      });
      try {
        await source.backup(dbPath);
      } finally {
        source.close();
      }

      let integrityOk = false;
      let foreignKeyViolations = 0;
      let migration: string | null = null;
      const verifyConn = openDatabase(dbPath, {
        readonly: true,
        fileMustExist: true,
      });
      try {
        const check = verifyConn.pragma("integrity_check") as Array<{
          integrity_check: string;
        }>;
        integrityOk = check.length === 1 && check[0]?.integrity_check === "ok";
        foreignKeyViolations = (
          verifyConn.prepare("PRAGMA foreign_key_check").all() as unknown[]
        ).length;
        const mig = verifyConn
          .prepare(
            'SELECT "filename" FROM "__migrations" ORDER BY "applied_at" DESC, "filename" DESC LIMIT 1',
          )
          .get() as { filename: string } | undefined;
        migration = mig?.filename ?? null;
      } finally {
        verifyConn.close();
      }

      if (!integrityOk || foreignKeyViolations > 0) {
        throw errors.internal("数据库热备完整性校验未通过");
      }

      const bytes = await fs.promises.readFile(dbPath);
      const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");

      return {
        tempDir,
        dbPath,
        bytes,
        meta: {
          file: path.basename(dbPath),
          createdAt: createdAt.toISOString(),
          size: bytes.length,
          sha256,
          migration,
          integrityOk,
          foreignKeyViolations,
        },
      };
    } catch (err) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      throw err;
    }
  }

  return {
    getSettings(): R2BackupSettingsView {
      const stored = readStored();
      const envCfg = resolveR2ConfigFromEnv(process.env);
      const dbSizeBytes = getDbFileSize();

      if (stored && (stored.bucket || stored.accountId || stored.endpoint)) {
        return {
          enabled: stored.enabled,
          source: "database",
          accountId: stored.accountId,
          endpoint: stored.endpoint,
          bucket: stored.bucket,
          accessKeyConfigured: Boolean(stored.accessKeyEnc),
          accessKeyHint: stored.accessKeyHint,
          secretKeyConfigured: Boolean(stored.secretKeyEnc),
          encryptKeyConfigured: Boolean(stored.encryptKeyEnc),
          prefix: stored.prefix,
          retentionDays: stored.retentionDays,
          lastSyncedAt: stored.lastSyncedAt,
          lastSyncKey: stored.lastSyncKey,
          lastSyncBytes: stored.lastSyncBytes,
          lastSyncError: stored.lastSyncError,
          dbSizeBytes,
        };
      }

      if (envCfg) {
        return {
          enabled: true,
          source: "env",
          accountId: process.env.R2_ACCOUNT_ID?.trim() || "",
          endpoint: envCfg.endpoint,
          bucket: envCfg.bucket,
          accessKeyConfigured: true,
          accessKeyHint: maskHint(envCfg.accessKeyId),
          secretKeyConfigured: true,
          encryptKeyConfigured: Boolean(envCfg.encryptKey),
          prefix: envCfg.prefix,
          retentionDays: envCfg.retentionDays,
          lastSyncedAt: stored?.lastSyncedAt ?? null,
          lastSyncKey: stored?.lastSyncKey ?? null,
          lastSyncBytes: stored?.lastSyncBytes ?? null,
          lastSyncError: stored?.lastSyncError ?? null,
          dbSizeBytes,
        };
      }

      return {
        enabled: false,
        source: "none",
        accountId: "",
        endpoint: "",
        bucket: "",
        accessKeyConfigured: false,
        accessKeyHint: "",
        secretKeyConfigured: false,
        encryptKeyConfigured: false,
        prefix: "folio-backups/",
        retentionDays: 30,
        lastSyncedAt: null,
        lastSyncKey: null,
        lastSyncBytes: null,
        lastSyncError: null,
        dbSizeBytes,
      };
    },

    updateSettings(rawInput: UpdateR2BackupSettingsInput): R2BackupSettingsView {
      const input = updateR2BackupSettingsInput.parse(rawInput);
      const prev = readStored();

      const nextAccountId = input.accountId.trim();
      if (nextAccountId && !/^[a-z0-9-]{1,64}$/i.test(nextAccountId)) {
        throw errors.validation("R2 Account ID 仅支持字母、数字与短横线");
      }

      const nextEndpoint = input.endpoint.trim();
      if (nextEndpoint) {
        let parsed: URL;
        try {
          parsed = new URL(nextEndpoint);
        } catch {
          throw errors.validation("R2 Endpoint 必须是合法的 HTTPS URL");
        }
        if (parsed.protocol !== "https:") {
          throw errors.validation("R2 Endpoint 必须使用 https:// 协议");
        }
        try {
          assertPublicHostSync(parsed.hostname, "R2 Endpoint");
        } catch (err) {
          throw errors.validation(
            err instanceof Error ? err.message : "R2 Endpoint 不可为内网地址",
          );
        }
      }

      const accessKeyEnc = input.accessKeyId?.trim()
        ? r2SecretBox.encrypt(input.accessKeyId.trim())
        : (prev?.accessKeyEnc ?? "");
      const accessKeyHint = input.accessKeyId?.trim()
        ? maskHint(input.accessKeyId.trim())
        : (prev?.accessKeyHint ?? "");
      const secretKeyEnc = input.secretAccessKey?.trim()
        ? r2SecretBox.encrypt(input.secretAccessKey.trim())
        : (prev?.secretKeyEnc ?? "");
      const encryptKeyEnc = input.clearEncryptKey
        ? ""
        : input.encryptKey?.trim()
          ? r2SecretBox.encrypt(input.encryptKey.trim())
          : (prev?.encryptKeyEnc ?? "");

      if (
        input.enabled &&
        (!input.bucket.trim() ||
          (!input.accountId.trim() && !nextEndpoint) ||
          !accessKeyEnc ||
          !secretKeyEnc)
      ) {
        throw errors.validation(
          "启用 R2 异地备份前，请填写 Account ID（或 Endpoint）、Bucket、Access Key ID 与 Secret Access Key",
        );
      }

      writeStored({
        enabled: input.enabled,
        accountId: input.accountId.trim(),
        endpoint: nextEndpoint,
        bucket: input.bucket.trim(),
        accessKeyEnc,
        accessKeyHint,
        secretKeyEnc,
        encryptKeyEnc,
        prefix: normalizeR2Prefix(input.prefix),
        retentionDays: input.retentionDays,
        lastSyncedAt: prev?.lastSyncedAt ?? null,
        lastSyncKey: prev?.lastSyncKey ?? null,
        lastSyncBytes: prev?.lastSyncBytes ?? null,
        lastSyncError: prev?.lastSyncError ?? null,
      });

      return this.getSettings();
    },

    async testR2Connection(): Promise<{ ok: true; bucket: string; objectsCount: number }> {
      const config = getRuntimeR2Config();
      if (!config) {
        throw errors.validation("尚未完成 Cloudflare R2 配置");
      }
      try {
        await r2HeadBucket(config);
        const list = await r2ListObjects(config, config.prefix, fetch, 1);
        return { ok: true, bucket: config.bucket, objectsCount: list.length };
      } catch (err) {
        logError("R2 connection test failed", err);
        throw errors.upstream(
          err instanceof Error ? err.message : "连接 Cloudflare R2 失败",
        );
      }
    },

    async listRemoteBackups(): Promise<R2ObjectSummary[]> {
      const config = getRuntimeR2Config();
      if (!config) return [];
      const objects = await r2ListObjects(config, config.prefix, fetch, 3);
      return objects.filter((o) => /\.db(?:\.gz(?:\.enc)?)?$/.test(o.key));
    },

    async triggerR2Backup(): Promise<R2UploadResult & { sha256: string }> {
      const config = getRuntimeR2Config();
      if (!config) {
        throw errors.validation("尚未完成 Cloudflare R2 配置");
      }

      const snapshot = await createVerifiedHotBackupFile();
      try {
        const result = await uploadDatabaseBackupToR2(
          config,
          snapshot.dbPath,
          snapshot.meta,
          { prune: true },
        );
        // Re-read stored settings right before writing status so concurrent
        // credential/bucket edits are never overwritten by a stale snapshot.
        // Skip SQLite status writes under SITE_READ_ONLY=1 so emergency backups still work.
        if (!env.SITE_READ_ONLY) {
          const latest = readStored();
          writeStored({
            enabled: latest?.enabled ?? false,
            accountId: latest?.accountId ?? "",
            endpoint: latest?.endpoint ?? "",
            bucket: latest?.bucket ?? "",
            accessKeyEnc: latest?.accessKeyEnc ?? "",
            accessKeyHint: latest?.accessKeyHint ?? "",
            secretKeyEnc: latest?.secretKeyEnc ?? "",
            encryptKeyEnc: latest?.encryptKeyEnc ?? "",
            prefix: latest?.prefix ?? config.prefix,
            retentionDays: latest?.retentionDays ?? config.retentionDays,
            lastSyncedAt: new Date().toISOString(),
            lastSyncKey: result.dataKey,
            lastSyncBytes: result.uploadedBytes,
            lastSyncError: null,
          });
        }
        return { ...result, sha256: snapshot.meta.sha256 };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "连接 Cloudflare R2 失败";
        logError("R2 backup upload failed", err);
        if (!env.SITE_READ_ONLY) {
          const latest = readStored();
          writeStored({
            enabled: latest?.enabled ?? false,
            accountId: latest?.accountId ?? "",
            endpoint: latest?.endpoint ?? "",
            bucket: latest?.bucket ?? "",
            accessKeyEnc: latest?.accessKeyEnc ?? "",
            accessKeyHint: latest?.accessKeyHint ?? "",
            secretKeyEnc: latest?.secretKeyEnc ?? "",
            encryptKeyEnc: latest?.encryptKeyEnc ?? "",
            prefix: latest?.prefix ?? config.prefix,
            retentionDays: latest?.retentionDays ?? config.retentionDays,
            lastSyncedAt: latest?.lastSyncedAt ?? null,
            lastSyncKey: latest?.lastSyncKey ?? null,
            lastSyncBytes: latest?.lastSyncBytes ?? null,
            lastSyncError: msg,
          });
        }
        throw errors.upstream(`上传备份到 R2 失败：${msg}`);
      } finally {
        fs.rmSync(snapshot.tempDir, { recursive: true, force: true });
      }
    },

    async createDownloadableGzipSnapshot(): Promise<{
      filename: string;
      buffer: Buffer;
      sha256: string;
      rawBytes: number;
    }> {
      const snapshot = await createVerifiedHotBackupFile();
      try {
        const compressed = await gzipAsync(snapshot.bytes, { level: 6 });
        return {
          filename: `${snapshot.meta.file}.gz`,
          buffer: compressed,
          sha256: snapshot.meta.sha256,
          rawBytes: snapshot.bytes.length,
        };
      } finally {
        fs.rmSync(snapshot.tempDir, { recursive: true, force: true });
      }
    },
  };
}
