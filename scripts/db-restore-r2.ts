import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  r2GetObject,
  r2ListObjects,
  unpackBackupPayload,
  type R2BackupConfig,
  type R2ObjectSummary,
} from "../src/server/storage/r2-client";
import { resolveR2ConfigForRestore } from "../src/server/storage/r2-config";

function parseArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  const val = args[idx + 1];
  if (!val || val.startsWith("--")) {
    throw new Error(`${flag} requires a value`);
  }
  return val;
}

export interface RunRestoreR2Options {
  argv?: string[];
  envSource?: Record<string, string | undefined>;
  listObjects?: (config: R2BackupConfig) => Promise<R2ObjectSummary[]>;
  getObject?: (config: R2BackupConfig, key: string) => Promise<Buffer>;
}

export interface RunRestoreR2Result {
  mode: "list" | "download";
  configSource: "database" | "env";
  objects: R2ObjectSummary[];
  targetKey?: string;
  outputPath?: string;
  metaSaved?: boolean;
  sha256?: string;
}

export async function runRestoreFromR2(
  options: RunRestoreR2Options = {},
): Promise<RunRestoreR2Result> {
  const cliArgs = options.argv ?? process.argv.slice(2);
  const envSource = options.envSource ?? process.env;
  const listFn = options.listObjects ?? r2ListObjects;
  const getFn = options.getObject ?? r2GetObject;

  const dbPath = path.resolve(envSource.DATABASE_PATH || "./data/folio.db");
  const resolved = resolveR2ConfigForRestore({
    dbPath,
    envSource,
  });
  if (!resolved) {
    throw new Error(
      "R2 configuration incomplete. Configure R2 in Admin UI (with AUTH_SECRET set) or set R2_ACCOUNT_ID (or R2_ENDPOINT), R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY.",
    );
  }
  const { config } = resolved;

  const objects = await listFn(config);
  const dbObjects = objects.filter((o) =>
    /\.db(?:\.gz(?:\.enc)?)?$/.test(o.key),
  );

  if (cliArgs.includes("--list") || cliArgs.length === 0) {
    if (dbObjects.length === 0) {
      console.log(`No R2 backups found under prefix "${config.prefix}".`);
    } else {
      for (const obj of dbObjects) {
        console.log(`${obj.lastModified}\t${obj.size} B\t${obj.key}`);
      }
    }
    return {
      mode: "list",
      configSource: resolved.source,
      objects: dbObjects,
    };
  }

  const targetKey = cliArgs.includes("--latest")
    ? dbObjects[0]?.key
    : parseArg(cliArgs, "--key") ||
      cliArgs.find((a) => !a.startsWith("--") && a.includes("folio-"));

  if (!targetKey) {
    throw new Error("No backup object specified or found in R2.");
  }

  const backupDir = path.resolve(envSource.BACKUP_DIR || "./backups");
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

  console.log(`Downloading ${targetKey} from R2 bucket "${config.bucket}"...`);
  const payload = await getFn(config, targetKey);
  const rawDb = unpackBackupPayload(payload, config.encryptKey);

  const fileName = path
    .basename(targetKey)
    .replace(/\.gz\.enc$/, "")
    .replace(/\.gz$/, "");
  const outputPath = path.join(backupDir, fileName);
  const tempPath = `${outputPath}.downloading-${process.pid}-${Date.now()}`;
  const sha256 = crypto.createHash("sha256").update(rawDb).digest("hex");

  fs.writeFileSync(tempPath, rawDb, { mode: 0o600 });

  // Verify against companion .meta.json before atomically promoting tempPath -> outputPath.
  // Only HTTP 404 is tolerated as missing metadata; 5xx, corrupt JSON, missing sha256, or mismatch fail closed.
  const metaKey = targetKey.replace(/\.db(?:\.gz(?:\.enc)?)?$/, ".db.meta.json");
  let verifiedMetaBytes: Buffer | null = null;
  try {
    const metaBytes = await getFn(config, metaKey);
    let metaJson: { sha256?: unknown };
    try {
      metaJson = JSON.parse(metaBytes.toString("utf8")) as { sha256?: unknown };
    } catch {
      throw new Error(`Companion metadata ${metaKey} is not valid JSON.`);
    }
    if (typeof metaJson.sha256 !== "string" || !metaJson.sha256.trim()) {
      throw new Error(
        `Companion metadata ${metaKey} is missing a valid sha256 field.`,
      );
    }
    if (metaJson.sha256 !== sha256) {
      throw new Error(
        `SHA-256 mismatch! expected=${metaJson.sha256}, actual=${sha256}`,
      );
    }
    verifiedMetaBytes = metaBytes;
    console.log("Verified SHA-256 against companion .meta.json.");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("HTTP 404")) {
      console.warn(
        "Note: companion .meta.json not found (HTTP 404); downloaded raw .db only.",
      );
    } else {
      fs.rmSync(tempPath, { force: true });
      throw err;
    }
  }

  try {
    fs.renameSync(tempPath, outputPath);
    if (verifiedMetaBytes) {
      fs.writeFileSync(`${outputPath}.meta.json`, verifiedMetaBytes, {
        mode: 0o600,
      });
    }
  } catch (err) {
    fs.rmSync(tempPath, { force: true });
    throw err;
  }

  console.log(`Downloaded backup to: ${outputPath}`);
  console.log(`sha256: ${sha256}`);
  console.log(`Next step: stop Folio and run: pnpm db:restore ${outputPath}`);

  return {
    mode: "download",
    configSource: resolved.source,
    objects: dbObjects,
    targetKey,
    outputPath,
    metaSaved: Boolean(verifiedMetaBytes),
    sha256,
  };
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  runRestoreFromR2().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
