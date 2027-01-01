import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hashPassword, verifyPassword } from "../src/server/auth/password";
import { createSecretBox } from "../src/server/crypto/secret-box";
import { runMigrations } from "../src/server/db/migrate";
import { openDatabase } from "../src/server/db/open";
import { env } from "../src/server/env";
import {
  packBackupPayload,
  type R2BackupConfig,
  type R2ObjectSummary,
} from "../src/server/storage/r2-client";
import { parseCliScope, runCheckDeadLinks } from "./check-dead-links";
import { pruneBackups, runDatabaseBackup } from "./db-backup";
import { runDatabaseRestore } from "./db-restore";
import { runRestoreFromR2 } from "./db-restore-r2";
import { upsertAdminUser } from "./db-seed-admin";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createSeededDiskDb(
  dir: string,
  name = "folio.db",
  marker = "v1",
): string {
  const dbPath = path.join(dir, name);
  const sqlite = openDatabase(dbPath);
  try {
    runMigrations(sqlite);
    sqlite
      .prepare(
        `INSERT OR REPLACE INTO "site_setting" ("key", "value_json", "updated_at") VALUES ('test.marker', ?, ?)`,
      )
      .run(JSON.stringify(marker), Date.now());
  } finally {
    sqlite.close();
  }
  return dbPath;
}

function seedEncryptedR2Setting(dbPath: string, enabled: boolean): void {
  const box = createSecretBox({
    namespace: "folio-backup-r2",
    prefix: "enc:v1:",
    label: "Cloudflare R2 备份密钥",
  });
  const sqlite = openDatabase(dbPath);
  try {
    sqlite
      .prepare(
        `INSERT OR REPLACE INTO "site_setting" ("key", "value_json", "updated_at") VALUES ('private.backup.r2', ?, ?)`,
      )
      .run(
        JSON.stringify({
          enabled,
          accountId: "acct-cli-01",
          endpoint: "",
          bucket: "cli-bucket",
          accessKeyEnc: box.encrypt("demo-r2-access-key-cli"),
          accessKeyHint: "demo…-cli",
          secretKeyEnc: box.encrypt("demo-r2-secret-key-cli"),
          encryptKeyEnc: box.encrypt("demo-encrypt-pass-cli"),
          prefix: "folio-backups/",
          retentionDays: 30,
        }),
        Date.now(),
      );
  } finally {
    sqlite.close();
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("db-backup & db-restore end-to-end", () => {
  it("creates verified WAL hot backup with meta.json, respects --local-only vs DB R2 config, and prunes by retention policy", async () => {
    const dir = makeTempDir("folio-ops-backup-");
    const dbPath = createSeededDiskDb(dir, "folio.db", "snapshot-a");
    seedEncryptedR2Setting(dbPath, true);
    const backupDir = path.join(dir, "backups");

    const uploadToR2 = vi.fn().mockResolvedValue({
      dataKey: "folio-backups/folio-2027.db.gz.enc",
      metaKey: "folio-backups/folio-2027.db.meta.json",
      uploadedBytes: 2048,
      encrypted: true,
      prunedCount: 0,
    });

    // 1. Default run reads private.backup.r2 from SQLite via AUTH_SECRET and uploads to R2
    const now = new Date("2027-01-15T04:00:00.000Z");
    const resAuto = await runDatabaseBackup({
      argv: [],
      envSource: {
        DATABASE_PATH: dbPath,
        BACKUP_DIR: backupDir,
        AUTH_SECRET: env.AUTH_SECRET,
      },
      now,
      uploadToR2,
    });

    expect(fs.existsSync(resAuto.destination)).toBe(true);
    expect(fs.existsSync(resAuto.metadataPath)).toBe(true);
    expect(fs.existsSync(`${resAuto.destination}-wal`)).toBe(false);
    expect(resAuto.r2Uploaded).toBe(true);
    expect(resAuto.r2Source).toBe("database");
    expect(uploadToR2).toHaveBeenCalledTimes(1);
    const usedCfg = uploadToR2.mock.calls[0]?.[0] as R2BackupConfig;
    expect(usedCfg.bucket).toBe("cli-bucket");
    expect(usedCfg.accessKeyId).toBe("demo-r2-access-key-cli");
    expect(usedCfg.encryptKey).toBe("demo-encrypt-pass-cli");

    const meta = JSON.parse(fs.readFileSync(resAuto.metadataPath, "utf8")) as {
      sha256: string;
      integrityOk: boolean;
      foreignKeyViolations: number;
    };
    expect(meta.sha256).toBe(resAuto.sha256);
    expect(meta.integrityOk).toBe(true);
    expect(meta.foreignKeyViolations).toBe(0);

    // 2. --local-only suppresses R2 upload even when DB R2 config is enabled
    const resLocal = await runDatabaseBackup({
      argv: ["--local-only"],
      envSource: {
        DATABASE_PATH: dbPath,
        BACKUP_DIR: backupDir,
        AUTH_SECRET: env.AUTH_SECRET,
      },
      now: new Date("2027-01-15T05:00:00.000Z"),
      uploadToR2,
    });
    expect(resLocal.r2Uploaded).toBe(false);
    expect(uploadToR2).toHaveBeenCalledTimes(1);

    // 3. pruneBackups keeps last 14 days + 8 weekly snapshots and deletes older duplicates
    const pruneDir = path.join(dir, "prune-test");
    fs.mkdirSync(pruneDir, { recursive: true });
    const baseMs = Date.parse("2027-03-01T00:00:00.000Z");
    const touchGroup = (daysAgo: number, extraHours = 0) => {
      const d = new Date(baseMs - daysAgo * 86_400_000 + extraHours * 3_600_000);
      const stamp = `folio-${d.toISOString().replace(/[:.]/g, "-")}`;
      fs.writeFileSync(path.join(pruneDir, `${stamp}.db`), "db");
      fs.writeFileSync(path.join(pruneDir, `${stamp}.db.meta.json`), "{}");
      return stamp;
    };

    const recentA = touchGroup(1);
    const recentB = touchGroup(10);
    // Two backups in the same ISO week 20 days ago -> keep newest, prune older
    const week1Keep = touchGroup(20, 12);
    const week1Drop = touchGroup(20, 1);
    // 10 distinct earlier weeks -> only 8 most recent earlier weeks survive
    const keptWeeks: string[] = [];
    for (let w = 1; w <= 7; w += 1) {
      keptWeeks.push(touchGroup(20 + w * 7));
    }
    const tooOld = touchGroup(20 + 9 * 7);

    const removedFiles = pruneBackups(pruneDir, baseMs);
    // week1Drop (2 files) + tooOld (2 files) = 4 files removed
    expect(removedFiles).toBe(4);
    expect(fs.existsSync(path.join(pruneDir, `${recentA}.db`))).toBe(true);
    expect(fs.existsSync(path.join(pruneDir, `${recentB}.db`))).toBe(true);
    expect(fs.existsSync(path.join(pruneDir, `${week1Keep}.db`))).toBe(true);
    expect(fs.existsSync(path.join(pruneDir, `${week1Drop}.db`))).toBe(false);
    expect(fs.existsSync(path.join(pruneDir, `${tooOld}.db`))).toBe(false);
    for (const stamp of keptWeeks) {
      expect(fs.existsSync(path.join(pruneDir, `${stamp}.db`))).toBe(true);
    }

    // 4. Missing source DB throws
    await expect(
      runDatabaseBackup({
        envSource: { DATABASE_PATH: path.join(dir, "missing.db") },
      }),
    ).rejects.toThrow(/Database not found/);
  });

  it("restores verified backup, rejects tampered/unverified/corrupt files, validates --target, and rolls back on swap error", async () => {
    const dir = makeTempDir("folio-ops-restore-");
    const dbPath = createSeededDiskDb(dir, "folio.db", "state-before-backup");
    const backupDir = path.join(dir, "backups");

    const backupRes = await runDatabaseBackup({
      argv: ["--local-only"],
      envSource: { DATABASE_PATH: dbPath, BACKUP_DIR: backupDir },
    });

    // Mutate live DB to a newer marker so we can prove restore reverts it
    const liveConn = openDatabase(dbPath);
    try {
      liveConn
        .prepare(
          `UPDATE "site_setting" SET "value_json" = '"state-after-mutation"' WHERE "key" = 'test.marker'`,
        )
        .run();
    } finally {
      liveConn.close();
    }

    // Missing --target value throws
    expect(() =>
      runDatabaseRestore({
        argv: [backupRes.destination, "--target", "--allow-unverified"],
      }),
    ).toThrow(/--target requires/);

    // Tampered checksum is rejected without touching live DB
    const origMetaRaw = fs.readFileSync(backupRes.metadataPath, "utf8");
    fs.writeFileSync(
      backupRes.metadataPath,
      JSON.stringify({ sha256: "0".repeat(64) }),
    );
    expect(() =>
      runDatabaseRestore({
        argv: [backupRes.destination, "--target", dbPath],
      }),
    ).toThrow(/checksum mismatch/);
    fs.writeFileSync(backupRes.metadataPath, origMetaRaw);

    // Rollback preserves previous DB and sidecar -wal/-shm when post-swap verify fails
    fs.writeFileSync(`${dbPath}-wal`, "fake-wal");
    expect(() =>
      runDatabaseRestore({
        argv: [backupRes.destination, "--target", dbPath],
        verifyRestored: () => {
          throw new Error("simulated post-swap failure");
        },
      }),
    ).toThrow(/simulated post-swap failure/);
    expect(fs.existsSync(dbPath)).toBe(true);
    expect(fs.existsSync(`${dbPath}-wal`)).toBe(true);
    fs.rmSync(`${dbPath}-wal`, { force: true });

    // Real restore succeeds and restores marker back to "state-before-backup"
    const restored = runDatabaseRestore({
      argv: [backupRes.destination, "--target", dbPath],
    });
    expect(restored.moved.length).toBeGreaterThanOrEqual(1);
    const check = openDatabase(dbPath, { readonly: true, fileMustExist: true });
    try {
      const row = check
        .prepare(
          `SELECT "value_json" AS v FROM "site_setting" WHERE "key" = 'test.marker'`,
        )
        .get() as { v: string };
      expect(row.v).toBe('"state-before-backup"');
    } finally {
      check.close();
    }

    // Missing metadata requires --allow-unverified; corrupt SQLite is rejected even with --allow-unverified
    const unverifiedCopy = path.join(dir, "unverified.db");
    fs.copyFileSync(backupRes.destination, unverifiedCopy);
    expect(() =>
      runDatabaseRestore({ argv: [unverifiedCopy, "--target", dbPath] }),
    ).toThrow(/--allow-unverified/);
    expect(
      runDatabaseRestore({
        argv: [unverifiedCopy, "--target", dbPath, "--allow-unverified"],
      }).targetPath,
    ).toBe(dbPath);

    const corruptFile = path.join(dir, "corrupt.db");
    fs.writeFileSync(corruptFile, "not a sqlite database");
    expect(() =>
      runDatabaseRestore({
        argv: [corruptFile, "--target", dbPath, "--allow-unverified"],
      }),
    ).toThrow();
  });
});

describe("db-restore-r2 CLI logic", () => {
  it("lists filtered objects, decrypts FLB2 backup using DB R2 config, verifies meta, and fails closed on non-404/mismatch", async () => {
    const dir = makeTempDir("folio-ops-r2-");
    const dbPath = createSeededDiskDb(dir, "folio.db", "r2-source");
    seedEncryptedR2Setting(dbPath, true);
    const backupDir = path.join(dir, "downloads");

    const rawDbBytes = fs.readFileSync(dbPath);
    const rawSha = crypto.createHash("sha256").update(rawDbBytes).digest("hex");
    const { payload: encryptedPayload } = packBackupPayload(
      rawDbBytes,
      "demo-encrypt-pass-cli",
    );

    const remoteObjects: R2ObjectSummary[] = [
      {
        key: "folio-backups/folio-2027-01-15T00-00-00-000Z.db.gz.enc",
        size: encryptedPayload.length,
        lastModified: "2027-01-15T00:00:00.000Z",
        etag: "e1",
      },
      {
        key: "folio-backups/folio-2027-01-15T00-00-00-000Z.db.meta.json",
        size: 128,
        lastModified: "2027-01-15T00:00:00.000Z",
        etag: "e2",
      },
    ];
    const listObjects = vi.fn().mockResolvedValue(remoteObjects);

    // 1. --list filters out .meta.json and reads config from DB
    const listRes = await runRestoreFromR2({
      argv: ["--list"],
      envSource: {
        DATABASE_PATH: dbPath,
        BACKUP_DIR: backupDir,
        AUTH_SECRET: env.AUTH_SECRET,
      },
      listObjects,
    });
    expect(listRes.mode).toBe("list");
    expect(listRes.configSource).toBe("database");
    expect(listRes.objects).toHaveLength(1);

    // 2. --latest downloads, decrypts FLB2, verifies sha256 against .meta.json, writes both files
    const getObjectOk = vi.fn(async (_cfg: R2BackupConfig, key: string) => {
      if (key.endsWith(".meta.json")) {
        return Buffer.from(JSON.stringify({ sha256: rawSha }), "utf8");
      }
      return encryptedPayload;
    });
    const dlOk = await runRestoreFromR2({
      argv: ["--latest"],
      envSource: {
        DATABASE_PATH: dbPath,
        BACKUP_DIR: backupDir,
        AUTH_SECRET: env.AUTH_SECRET,
      },
      listObjects,
      getObject: getObjectOk,
    });
    expect(dlOk.mode).toBe("download");
    expect(dlOk.metaSaved).toBe(true);
    expect(dlOk.sha256).toBe(rawSha);
    expect(fs.readFileSync(dlOk.outputPath!)).toEqual(rawDbBytes);
    expect(fs.existsSync(`${dlOk.outputPath}.meta.json`)).toBe(true);

    // 3. Companion metadata HTTP 500 or SHA-256 mismatch fails closed and preserves existing output file
    const sentinel = Buffer.from("existing-good-local-file");
    fs.writeFileSync(dlOk.outputPath!, sentinel);

    const getObject500 = vi.fn(async (_cfg: R2BackupConfig, key: string) => {
      if (key.endsWith(".meta.json")) {
        throw new Error("R2 GET failed: HTTP 500");
      }
      return encryptedPayload;
    });
    await expect(
      runRestoreFromR2({
        argv: ["--latest"],
        envSource: {
          DATABASE_PATH: dbPath,
          BACKUP_DIR: backupDir,
          AUTH_SECRET: env.AUTH_SECRET,
        },
        listObjects,
        getObject: getObject500,
      }),
    ).rejects.toThrow(/HTTP 500/);
    expect(fs.readFileSync(dlOk.outputPath!)).toEqual(sentinel);

    // 4. Companion metadata HTTP 404 is tolerated (downloads raw .db without .meta.json)
    fs.rmSync(`${dlOk.outputPath}.meta.json`, { force: true });
    const getObject404 = vi.fn(async (_cfg: R2BackupConfig, key: string) => {
      if (key.endsWith(".meta.json")) {
        throw new Error("R2 GET failed: HTTP 404");
      }
      return encryptedPayload;
    });
    const dl404 = await runRestoreFromR2({
      argv: ["--key", remoteObjects[0]!.key],
      envSource: {
        DATABASE_PATH: dbPath,
        BACKUP_DIR: backupDir,
        AUTH_SECRET: env.AUTH_SECRET,
      },
      listObjects,
      getObject: getObject404,
    });
    expect(dl404.metaSaved).toBe(false);
    expect(fs.readFileSync(dl404.outputPath!)).toEqual(rawDbBytes);
    expect(fs.existsSync(`${dl404.outputPath}.meta.json`)).toBe(false);
  });
});

describe("db-seed-admin, check-dead-links & maintenance.sh", () => {
  it("upsertAdminUser creates admin and resets password while incrementing token_version and clearing lockout", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    try {
      const hash1 = await hashPassword("InitialStrongPass123!");
      const created = upsertAdminUser(sqlite, {
        username: "owner",
        passwordHash: hash1,
        displayName: "站长",
      });
      expect(created).toBe("created");

      // Simulate brute-force lockout prior to CLI reset
      sqlite
        .prepare(
          `UPDATE "user" SET "failed_login_count" = 5, "locked_until" = ? WHERE "username" = 'owner'`,
        )
        .run(Date.now() + 60_000);

      const hash2 = await hashPassword("RotatedStrongPass456!");
      const updated = upsertAdminUser(sqlite, {
        username: "owner",
        passwordHash: hash2,
        displayName: "站长更新",
      });
      expect(updated).toBe("updated");

      const row = sqlite
        .prepare(
          `SELECT "password_hash", "display_name", "is_admin", "token_version", "failed_login_count", "locked_until" FROM "user" WHERE "username" = 'owner'`,
        )
        .get() as {
        password_hash: string;
        display_name: string;
        is_admin: number;
        token_version: number;
        failed_login_count: number;
        locked_until: number | null;
      };
      expect(row.is_admin).toBe(1);
      expect(row.display_name).toBe("站长更新");
      expect(row.token_version).toBe(2);
      expect(row.failed_login_count).toBe(0);
      expect(row.locked_until).toBeNull();
      expect(await verifyPassword("RotatedStrongPass456!", row.password_hash)).toBe(
        true,
      );
    } finally {
      sqlite.close();
    }
  });

  it("check-dead-links scans deduplicated bookmark & published post URLs and skips writes in read-only mode", async () => {
    expect(parseCliScope([])).toBe("all");
    expect(parseCliScope(["--scope=bookmarks"])).toBe("bookmarks");
    expect(parseCliScope(["--scope", "posts"])).toBe("posts");

    const dir = makeTempDir("folio-ops-links-");
    const dbPath = createSeededDiskDb(dir, "folio.db");
    const sqlite = openDatabase(dbPath);
    try {
      const now = Date.now();
      sqlite
        .prepare(
          `INSERT INTO "bookmark" ("title", "url", "description", "tags", "created_at", "updated_at")
           VALUES ('Good BM', 'https://good.example.com', '', '[]', ?, ?),
                  ('Dead BM', 'https://dead.example.com/404', '', '[]', ?, ?)`,
        )
        .run(now, now, now, now);
      sqlite
        .prepare(
          `INSERT INTO "post" ("slug", "title", "content", "summary", "status", "kind", "visibility", "created_at", "updated_at")
           VALUES ('pub-1', '公开文章', '见 [好链接](https://good.example.com) 和 [坏链接](https://dead-post.example.com)', '', 'published', 'post', 'public', ?, ?),
                  ('draft-1', '草稿', '草稿 [忽略](https://draft-only.example.com)', '', 'draft', 'post', 'public', ?, ?)`,
        )
        .run(now, now, now, now);
    } finally {
      sqlite.close();
    }

    const probed: string[] = [];
    const probeLink = vi.fn(async (url: string) => {
      probed.push(url);
      if (url.includes("dead")) {
        return { url, ok: false, statusCode: 404, error: "HTTP 404" };
      }
      return { url, ok: true, statusCode: 200, error: "" };
    });

    // Normal mode writes private.deadLinkReport
    const report = await runCheckDeadLinks({
      argv: ["--scope=all"],
      envSource: { DATABASE_PATH: dbPath, SITE_READ_ONLY: "0" },
      probeLink,
    });
    expect(report.totalScanned).toBe(3); // deduplicated good.example.com + 2 dead, draft skipped
    expect(report.okCount).toBe(1);
    expect(report.brokenCount).toBe(2);
    expect(probed).not.toContain("https://draft-only.example.com");

    // Read-only mode ("true") opens DB read-only and does NOT overwrite stored report
    const roReport = await runCheckDeadLinks({
      argv: ["--scope", "bookmarks"],
      envSource: { DATABASE_PATH: dbPath, SITE_READ_ONLY: "true" },
      probeLink,
    });
    expect(roReport.scope).toBe("bookmarks");
    expect(roReport.totalScanned).toBe(2);

    const checkConn = openDatabase(dbPath, { readonly: true });
    try {
      const saved = checkConn
        .prepare(
          `SELECT "value_json" AS v FROM "site_setting" WHERE "key" = 'private.deadLinkReport'`,
        )
        .get() as { v: string };
      expect(JSON.parse(saved.v)).toMatchObject({ scope: "all", brokenCount: 2 });
    } finally {
      checkConn.close();
    }

    await expect(
      runCheckDeadLinks({
        envSource: { DATABASE_PATH: path.join(dir, "nope.db") },
        probeLink,
      }),
    ).rejects.toThrow(/Database not found/);
  });

  it("maintenance.sh orchestrates backup/reconcile/sync, respects SITE_READ_ONLY=true and SKIP_FRIEND_FEED_SYNC=1, and alerts on failure", () => {
    const dir = makeTempDir("folio-ops-maint-");
    const shimBin = path.join(dir, "bin");
    fs.mkdirSync(shimBin, { recursive: true });
    const logFile = path.join(dir, "calls.log");
    const dbPath = path.join(dir, "data", "folio.db");
    const backupDir = path.join(dir, "backups");
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });

    // Shim pnpm to log every invocation and simulate configurable step failures
    const pnpmShim = path.join(shimBin, "pnpm");
    fs.writeFileSync(
      pnpmShim,
      `#!/usr/bin/env bash
echo "pnpm $*" >> "${logFile}"
if [[ "$1" == "db:backup" && "\${SIMULATE_FAIL_BACKUP:-0}" == "1" ]]; then
  exit 2
fi
if [[ "$1" == "friends:sync-feeds" && "\${SIMULATE_FAIL_FEEDS:-0}" == "1" ]]; then
  exit 3
fi
exit 0
`,
      { mode: 0o755 },
    );

    const scriptPath = path.resolve("scripts/maintenance.sh");
    const runMaint = (extraEnv: Record<string, string>) => {
      fs.writeFileSync(logFile, "");
      return execFileSync("bash", [scriptPath], {
        env: {
          ...process.env,
          PATH: `${shimBin}:${process.env.PATH ?? ""}`,
          DATABASE_PATH: dbPath,
          BACKUP_DIR: backupDir,
          ...extraEnv,
        },
        encoding: "utf8",
      });
    };

    // 1. Default run executes backup -> reconcile -> sync-feeds (and tolerates sync-feeds error)
    runMaint({ SITE_READ_ONLY: "0", SIMULATE_FAIL_FEEDS: "1" });
    expect(fs.readFileSync(logFile, "utf8").trim().split("\n")).toEqual([
      "pnpm db:backup --prune",
      "pnpm db:reconcile",
      "pnpm friends:sync-feeds",
    ]);

    // 2. SITE_READ_ONLY=true skips reconcile and friend feed sync
    runMaint({ SITE_READ_ONLY: "true" });
    expect(fs.readFileSync(logFile, "utf8").trim().split("\n")).toEqual([
      "pnpm db:backup --prune",
    ]);

    // 3. SKIP_FRIEND_FEED_SYNC=1 skips only friend feed sync
    runMaint({ SITE_READ_ONLY: "0", SKIP_FRIEND_FEED_SYNC: "1" });
    expect(fs.readFileSync(logFile, "utf8").trim().split("\n")).toEqual([
      "pnpm db:backup --prune",
      "pnpm db:reconcile",
    ]);

    // 4. Backup failure exits non-zero and invokes alert helper via pnpm exec tsx
    let failed = false;
    try {
      runMaint({
        SITE_READ_ONLY: "0",
        SIMULATE_FAIL_BACKUP: "1",
        ALERT_WEBHOOK_URL: "https://hooks.example.com/ops",
      });
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
    const failLog = fs.readFileSync(logFile, "utf8");
    expect(failLog).toContain("pnpm db:backup --prune");
    expect(failLog).toContain("pnpm exec tsx -e");
  });
});
