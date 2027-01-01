import crypto from "node:crypto";
import fs from "node:fs";
import type Database from "better-sqlite3";
import { openDatabase } from "../db/open";
import {
  normalizeR2Prefix,
  resolveR2ConfigFromEnv,
  type R2BackupConfig,
} from "./r2-client";

const R2_SETTINGS_KEY = "private.backup.r2";
const R2_SECRET_NAMESPACE = "folio-backup-r2";
const R2_SECRET_PREFIX = "enc:v1:";

export interface DatabaseR2ConfigState {
  hasStoredRecord: boolean;
  enabled: boolean;
  configured: boolean;
  config: R2BackupConfig | null;
  decryptError: string | null;
}

export interface ResolvedR2CliBackupPlan {
  shouldUpload: boolean;
  config: R2BackupConfig | null;
  source: "database" | "env" | "none";
}

function decryptR2Secret(
  encoded: string,
  authSecret: string | undefined,
): string {
  const secret = authSecret ?? "";
  if (secret.length < 32) {
    throw new Error(
      "后台已保存 Cloudflare R2 备份配置，但当前环境缺少至少 32 字符的 AUTH_SECRET，无法解密密钥",
    );
  }
  if (!encoded.startsWith(R2_SECRET_PREFIX)) {
    throw new Error("后台保存的 Cloudflare R2 备份密钥加密格式无效，请在后台重新保存");
  }
  const parts = encoded.slice(R2_SECRET_PREFIX.length).split(".");
  const ivText = parts[0];
  const tagText = parts[1];
  const ciphertextText = parts[2];
  if (
    parts.length !== 3 ||
    !ivText ||
    !tagText ||
    ciphertextText === undefined
  ) {
    throw new Error("后台保存的 Cloudflare R2 备份密钥数据损坏，请在后台重新保存");
  }

  const iv = Buffer.from(ivText, "base64url");
  const tag = Buffer.from(tagText, "base64url");
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("后台保存的 Cloudflare R2 备份密钥数据损坏，请在后台重新保存");
  }

  const key = crypto
    .createHash("sha256")
    .update(`${R2_SECRET_NAMESPACE}:${secret}`)
    .digest();

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextText, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error(
      "无法解密后台保存的 Cloudflare R2 备份密钥，请确认 AUTH_SECRET 与站点一致",
    );
  }
}

interface ParsedStoredR2 {
  enabled: boolean;
  accountId: string;
  endpoint: string;
  bucket: string;
  accessKeyEnc: string;
  secretKeyEnc: string;
  encryptKeyEnc: string;
  prefix: string;
  retentionDays: number;
}

function parseStoredR2(raw: unknown): ParsedStoredR2 | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return {
    enabled: Boolean(o.enabled),
    accountId: typeof o.accountId === "string" ? o.accountId : "",
    endpoint: typeof o.endpoint === "string" ? o.endpoint : "",
    bucket: typeof o.bucket === "string" ? o.bucket : "",
    accessKeyEnc: typeof o.accessKeyEnc === "string" ? o.accessKeyEnc : "",
    secretKeyEnc: typeof o.secretKeyEnc === "string" ? o.secretKeyEnc : "",
    encryptKeyEnc: typeof o.encryptKeyEnc === "string" ? o.encryptKeyEnc : "",
    prefix: normalizeR2Prefix(
      typeof o.prefix === "string" ? o.prefix : undefined,
    ),
    retentionDays:
      typeof o.retentionDays === "number" && o.retentionDays >= 1
        ? Math.min(3650, Math.round(o.retentionDays))
        : 30,
  };
}

function readRawSettingFromSqlite(db: Database.Database): unknown {
  const hasTable = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'site_setting'",
    )
    .get();
  if (!hasTable) return null;
  const row = db
    .prepare('SELECT "value_json" FROM "site_setting" WHERE "key" = ?')
    .get(R2_SETTINGS_KEY) as { value_json?: unknown } | undefined;
  if (!row || row.value_json === undefined || row.value_json === null) {
    return null;
  }
  if (typeof row.value_json === "string") {
    try {
      return JSON.parse(row.value_json);
    } catch {
      return null;
    }
  }
  return row.value_json;
}

/**
 * Reads the admin-configured `private.backup.r2` row directly from SQLite so
 * standalone CLI scripts (db-backup, db-restore-r2, maintenance.sh) work inside
 * Docker without importing Next.js/server-only modules.
 */
export function readR2ConfigFromDatabase(
  source: Database.Database | string | undefined,
  envSource: Record<string, string | undefined> = process.env,
): DatabaseR2ConfigState {
  const empty: DatabaseR2ConfigState = {
    hasStoredRecord: false,
    enabled: false,
    configured: false,
    config: null,
    decryptError: null,
  };
  if (!source) return empty;

  let ownedConn: Database.Database | null = null;
  let db: Database.Database;
  if (typeof source === "string") {
    if (!fs.existsSync(source)) return empty;
    try {
      ownedConn = openDatabase(source, { readonly: true, fileMustExist: true });
      db = ownedConn;
    } catch {
      return empty;
    }
  } else {
    db = source;
  }

  let parsed: ParsedStoredR2 | null = null;
  try {
    parsed = parseStoredR2(readRawSettingFromSqlite(db));
  } catch {
    return empty;
  } finally {
    ownedConn?.close();
  }

  if (!parsed) return empty;

  const hasStoredRecord = Boolean(
    parsed.bucket.trim() ||
      parsed.accountId.trim() ||
      parsed.endpoint.trim() ||
      parsed.accessKeyEnc ||
      parsed.secretKeyEnc,
  );
  if (!hasStoredRecord) return empty;

  const cleanAccountId = parsed.accountId.trim();
  const validAccountId = /^[a-z0-9-]{1,64}$/i.test(cleanAccountId)
    ? cleanAccountId
    : "";
  const endpoint =
    parsed.endpoint.trim() ||
    (validAccountId
      ? `https://${validAccountId}.r2.cloudflarestorage.com`
      : "");
  const configured = Boolean(
    endpoint &&
      parsed.bucket.trim() &&
      parsed.accessKeyEnc &&
      parsed.secretKeyEnc,
  );

  if (!configured) {
    return {
      hasStoredRecord: true,
      enabled: parsed.enabled,
      configured: false,
      config: null,
      decryptError: null,
    };
  }

  try {
    const accessKeyId = decryptR2Secret(
      parsed.accessKeyEnc,
      envSource.AUTH_SECRET,
    ).trim();
    const secretAccessKey = decryptR2Secret(
      parsed.secretKeyEnc,
      envSource.AUTH_SECRET,
    ).trim();
    const encryptKey = parsed.encryptKeyEnc
      ? decryptR2Secret(parsed.encryptKeyEnc, envSource.AUTH_SECRET).trim() ||
        undefined
      : undefined;

    if (!accessKeyId || !secretAccessKey) {
      return {
        hasStoredRecord: true,
        enabled: parsed.enabled,
        configured: false,
        config: null,
        decryptError: null,
      };
    }

    return {
      hasStoredRecord: true,
      enabled: parsed.enabled,
      configured: true,
      config: {
        endpoint: endpoint.replace(/\/+$/, ""),
        bucket: parsed.bucket.trim(),
        accessKeyId,
        secretAccessKey,
        prefix: parsed.prefix,
        retentionDays: parsed.retentionDays,
        encryptKey,
      },
      decryptError: null,
    };
  } catch (err) {
    return {
      hasStoredRecord: true,
      enabled: parsed.enabled,
      configured: true,
      config: null,
      decryptError: err instanceof Error ? err.message : String(err),
    };
  }
}

export function resolveR2BackupPlan(options: {
  db?: Database.Database;
  dbPath?: string;
  envSource?: Record<string, string | undefined>;
  explicitR2?: boolean;
  localOnly?: boolean;
}): ResolvedR2CliBackupPlan {
  if (options.localOnly) {
    return { shouldUpload: false, config: null, source: "none" };
  }

  const envSource = options.envSource ?? process.env;
  const dbState = readR2ConfigFromDatabase(
    options.db ?? options.dbPath,
    envSource,
  );
  const envConfig = resolveR2ConfigFromEnv(envSource);

  const rawEnvFlag = (envSource.R2_BACKUP_ENABLED ?? "").trim().toLowerCase();
  const envExplicitlyEnabled = rawEnvFlag === "1" || rawEnvFlag === "true";
  const envExplicitlyDisabled = rawEnvFlag === "0" || rawEnvFlag === "false";

  if (options.explicitR2) {
    if (dbState.configured) {
      if (dbState.config) {
        return {
          shouldUpload: true,
          config: dbState.config,
          source: "database",
        };
      }
      if (dbState.decryptError && (dbState.enabled || !envConfig)) {
        throw new Error(dbState.decryptError);
      }
    }
    if (envConfig) {
      return { shouldUpload: true, config: envConfig, source: "env" };
    }
    throw new Error(
      "R2 backup requested but neither Admin UI (private.backup.r2) nor env vars (R2_BUCKET / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_ACCOUNT_ID or R2_ENDPOINT) are complete",
    );
  }

  // Automatic sync mode (e.g. maintenance.sh or plain `pnpm db:backup`):
  // Admin UI DB settings take precedence over env vars, matching backup/service.ts.
  if (dbState.hasStoredRecord) {
    if (!dbState.enabled) {
      return { shouldUpload: false, config: null, source: "none" };
    }
    if (dbState.config) {
      return {
        shouldUpload: true,
        config: dbState.config,
        source: "database",
      };
    }
    if (dbState.decryptError) {
      throw new Error(dbState.decryptError);
    }
    if (envExplicitlyEnabled && envConfig) {
      return { shouldUpload: true, config: envConfig, source: "env" };
    }
    throw new Error(
      "后台已开启 Cloudflare R2 备份，但配置不完整（缺少 Endpoint/Account ID、Bucket 或密钥）",
    );
  }

  if (envExplicitlyDisabled) {
    return { shouldUpload: false, config: null, source: "none" };
  }

  if (envExplicitlyEnabled) {
    if (envConfig) {
      return { shouldUpload: true, config: envConfig, source: "env" };
    }
    throw new Error(
      "R2_BACKUP_ENABLED is enabled but R2_BUCKET / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / (R2_ACCOUNT_ID or R2_ENDPOINT) are incomplete",
    );
  }

  return { shouldUpload: false, config: null, source: "none" };
}

export function resolveR2ConfigForRestore(options: {
  db?: Database.Database;
  dbPath?: string;
  envSource?: Record<string, string | undefined>;
}): { config: R2BackupConfig; source: "database" | "env" } | null {
  const envSource = options.envSource ?? process.env;
  const dbState = readR2ConfigFromDatabase(
    options.db ?? options.dbPath,
    envSource,
  );
  if (dbState.config) {
    return { config: dbState.config, source: "database" };
  }
  const envConfig = resolveR2ConfigFromEnv(envSource);
  if (envConfig) {
    return { config: envConfig, source: "env" };
  }
  if (dbState.decryptError) {
    throw new Error(dbState.decryptError);
  }
  return null;
}
