import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../src/server/db/open";
import { sendOpsAlert } from "../src/server/storage/alert";
import {
  uploadDatabaseBackupToR2,
  type R2BackupConfig,
  type R2UploadResult,
} from "../src/server/storage/r2-client";
import { resolveR2BackupPlan } from "../src/server/storage/r2-config";

interface BackupGroup {
  stamp: string;
  date: Date;
  files: string[];
}

const STAMP_PATTERN =
  /^(folio-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)(?:\.db|\.db\.meta\.json)$/;

function backupTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

function parseStamp(file: string): { stamp: string; date: Date } | null {
  const match = STAMP_PATTERN.exec(file);
  if (!match || !match[1]) return null;

  const stamp = match[1];
  const raw = stamp.slice("folio-".length);
  const day = raw.slice(0, 10);
  const hour = raw.slice(11, 13);
  const minute = raw.slice(14, 16);
  const second = raw.slice(17, 19);
  const millisecond = raw.slice(20, 23);
  const date = new Date(`${day}T${hour}:${minute}:${second}.${millisecond}Z`);
  return Number.isNaN(date.getTime()) ? null : { stamp, date };
}

function listGroups(directory: string): BackupGroup[] {
  const groups = new Map<string, BackupGroup>();
  for (const file of fs.readdirSync(directory)) {
    const parsed = parseStamp(file);
    if (!parsed) continue;
    const existing = groups.get(parsed.stamp);
    if (existing) {
      existing.files.push(file);
    } else {
      groups.set(parsed.stamp, {
        stamp: parsed.stamp,
        date: parsed.date,
        files: [file],
      });
    }
  }
  return [...groups.values()].sort(
    (left, right) => right.date.getTime() - left.date.getTime(),
  );
}

function isoWeekKey(date: Date): string {
  const value = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = value.getUTCDay() || 7;
  value.setUTCDate(value.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(value.getUTCFullYear(), 0, 1);
  const week = Math.ceil(
    ((value.getTime() - yearStart) / 86_400_000 + 1) / 7,
  );
  return `${value.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * Retention: keep all backups from the last 14 days, plus one per ISO week
 * for the 8 most recent earlier weeks.
 */
export function pruneBackups(directory: string, nowMs = Date.now()): number {
  const groups = listGroups(directory);
  const dailyCutoff = nowMs - 14 * 86_400_000;
  const keep = new Set<string>();

  for (const group of groups) {
    if (group.date.getTime() >= dailyCutoff) keep.add(group.stamp);
  }

  const weekly = new Map<string, BackupGroup>();
  for (const group of groups) {
    if (group.date.getTime() >= dailyCutoff) continue;
    const key = isoWeekKey(group.date);
    if (!weekly.has(key)) weekly.set(key, group);
  }

  for (const group of [...weekly.values()]
    .sort((left, right) => right.date.getTime() - left.date.getTime())
    .slice(0, 8)) {
    keep.add(group.stamp);
  }

  let removed = 0;
  for (const group of groups) {
    if (keep.has(group.stamp)) continue;
    for (const file of group.files) {
      fs.rmSync(path.join(directory, file), { force: true });
      removed++;
    }
  }
  return removed;
}

function sha256File(file: string): string {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

export interface RunBackupOptions {
  argv?: string[];
  envSource?: Record<string, string | undefined>;
  now?: Date;
  uploadToR2?: (
    config: R2BackupConfig,
    dbFilePath: string,
    metadata: Record<string, unknown>,
    options?: { prune?: boolean },
  ) => Promise<R2UploadResult>;
}

export interface RunBackupResult {
  destination: string;
  metadataPath: string;
  size: number;
  sha256: string;
  migration: string | null;
  prunedCount: number;
  r2Uploaded: boolean;
  r2Source: string;
  r2Result?: R2UploadResult;
}

export async function runDatabaseBackup(
  options: RunBackupOptions = {},
): Promise<RunBackupResult> {
  const argv = options.argv ?? process.argv.slice(2);
  const envSource = options.envSource ?? process.env;
  const uploadFn = options.uploadToR2 ?? uploadDatabaseBackupToR2;

  const sourcePath = path.resolve(
    envSource.DATABASE_PATH || "./data/folio.db",
  );
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Database not found: ${sourcePath}`);
  }

  const backupDir = path.resolve(envSource.BACKUP_DIR || "./backups");
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

  const createdAt = options.now ?? new Date();
  const stamp = `folio-${backupTimestamp(createdAt)}`;
  const destination = path.join(backupDir, `${stamp}.db`);

  const source = openDatabase(sourcePath, {
    readonly: true,
    fileMustExist: true,
  });

  try {
    await source.backup(destination);
    fs.chmodSync(destination, 0o600);
  } finally {
    source.close();
  }

  const localOnly = argv.includes("--local-only");
  const explicitR2 = argv.includes("--r2");

  const backup = openDatabase(destination, {
    readonly: true,
    fileMustExist: true,
  });

  let integrityOk = false;
  let foreignKeyViolations = 0;
  let migration: string | null = null;
  let r2Plan: ReturnType<typeof resolveR2BackupPlan> = {
    shouldUpload: false,
    config: null,
    source: "none",
  };

  try {
    const integrity = backup.pragma("integrity_check") as Array<{
      integrity_check: string;
    }>;
    integrityOk =
      integrity.length === 1 && integrity[0]?.integrity_check === "ok";
    foreignKeyViolations = (
      backup.prepare("PRAGMA foreign_key_check").all() as unknown[]
    ).length;

    try {
      const row = backup
        .prepare(
          'SELECT "filename" FROM "__migrations" ORDER BY "applied_at" DESC, "filename" DESC LIMIT 1',
        )
        .get() as { filename: string } | undefined;
      migration = row?.filename ?? null;
    } catch {
      migration = null;
    }

    if (integrityOk && foreignKeyViolations === 0) {
      r2Plan = resolveR2BackupPlan({
        db: backup,
        envSource,
        explicitR2,
        localOnly,
      });
    }
  } finally {
    backup.close();
  }

  for (const suffix of ["-wal", "-shm"]) {
    fs.rmSync(`${destination}${suffix}`, { force: true });
  }

  if (!integrityOk || foreignKeyViolations > 0) {
    fs.rmSync(destination, { force: true });
    throw new Error(
      `backup FAILED integrity/FK checks and was removed: ${destination} (integrity=${integrityOk}, fkViolations=${foreignKeyViolations})`,
    );
  }

  const size = fs.statSync(destination).size;
  const sha256 = sha256File(destination);

  const metadata = {
    file: path.basename(destination),
    createdAt: createdAt.toISOString(),
    size,
    sha256,
    migration,
    integrityOk,
    foreignKeyViolations,
  };

  fs.writeFileSync(
    `${destination}.meta.json`,
    `${JSON.stringify(metadata, null, 2)}\n`,
    { mode: 0o600 },
  );

  console.log(`backup: ${destination}`);
  console.log(`size: ${size} bytes`);
  console.log(`sha256: ${sha256}`);
  console.log(`migration: ${migration ?? "unknown"}`);
  console.log(`integrity_check: ok`);
  console.log(`foreign_key_check: 0 violation(s)`);

  let prunedCount = 0;
  if (argv.includes("--prune")) {
    prunedCount = pruneBackups(backupDir, createdAt.getTime());
    console.log(`pruned ${prunedCount} old backup file(s)`);
  }

  let r2Result: R2UploadResult | undefined;
  if (r2Plan.shouldUpload && r2Plan.config) {
    r2Result = await uploadFn(r2Plan.config, destination, metadata, {
      prune: true,
    });
    console.log(`r2_source: ${r2Plan.source}`);
    console.log(`r2_key: ${r2Result.dataKey}`);
    console.log(
      `r2_size: ${r2Result.uploadedBytes} bytes (encrypted=${r2Result.encrypted}, pruned=${r2Result.prunedCount})`,
    );
  }

  return {
    destination,
    metadataPath: `${destination}.meta.json`,
    size,
    sha256,
    migration,
    prunedCount,
    r2Uploaded: Boolean(r2Result),
    r2Source: r2Plan.source,
    r2Result,
  };
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  runDatabaseBackup().catch(async (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    await sendOpsAlert({
      level: "error",
      title: "Folio 数据库备份失败",
      message,
    }).catch(() => {});
    process.exitCode = 1;
  });
}
