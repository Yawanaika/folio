import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  r2GetObject,
  r2ListObjects,
  unpackBackupPayload,
} from "../src/server/storage/r2-client";
import { resolveR2ConfigForRestore } from "../src/server/storage/r2-config";

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return undefined;
}

async function main() {
  const dbPath = path.resolve(process.env.DATABASE_PATH || "./data/folio.db");
  const resolved = resolveR2ConfigForRestore({
    dbPath,
    envSource: process.env,
  });
  if (!resolved) {
    throw new Error(
      "R2 configuration incomplete. Configure R2 in Admin UI (with AUTH_SECRET set) or set R2_ACCOUNT_ID (or R2_ENDPOINT), R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY.",
    );
  }
  const { config } = resolved;

  const objects = await r2ListObjects(config);
  const dbObjects = objects.filter((o) =>
    /\.db(?:\.gz(?:\.enc)?)?$/.test(o.key),
  );

  if (process.argv.includes("--list") || process.argv.length <= 2) {
    if (dbObjects.length === 0) {
      console.log(`No R2 backups found under prefix "${config.prefix}".`);
      return;
    }
    for (const obj of dbObjects) {
      console.log(`${obj.lastModified}\t${obj.size} B\t${obj.key}`);
    }
    return;
  }

  const targetKey = process.argv.includes("--latest")
    ? dbObjects[0]?.key
    : parseArg("--key") || process.argv.find((a) => a.includes("folio-"));

  if (!targetKey) {
    throw new Error("No backup object specified or found in R2.");
  }

  const backupDir = path.resolve(process.env.BACKUP_DIR || "./backups");
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

  console.log(`Downloading ${targetKey} from R2 bucket "${config.bucket}"...`);
  const payload = await r2GetObject(config, targetKey);
  const rawDb = unpackBackupPayload(payload, config.encryptKey);

  const fileName = path
    .basename(targetKey)
    .replace(/\.gz\.enc$/, "")
    .replace(/\.gz$/, "");
  const outputPath = path.join(backupDir, fileName);
  fs.writeFileSync(outputPath, rawDb, { mode: 0o600 });

  const sha256 = crypto.createHash("sha256").update(rawDb).digest("hex");

  // Also try downloading companion meta file to verify SHA-256 against original DB hash.
  const metaKey = targetKey.replace(/\.db(?:\.gz(?:\.enc)?)?$/, ".db.meta.json");
  try {
    const metaBytes = await r2GetObject(config, metaKey);
    const metaJson = JSON.parse(metaBytes.toString("utf8")) as {
      sha256?: string;
    };
    if (metaJson.sha256 && metaJson.sha256 !== sha256) {
      fs.rmSync(outputPath, { force: true });
      throw new Error(
        `SHA-256 mismatch! expected=${metaJson.sha256}, actual=${sha256}`,
      );
    }
    fs.writeFileSync(`${outputPath}.meta.json`, metaBytes, { mode: 0o600 });
    console.log("Verified SHA-256 against companion .meta.json.");
  } catch (err) {
    if (err instanceof Error && err.message.includes("SHA-256 mismatch")) {
      throw err;
    }
    console.warn("Note: companion .meta.json not found; downloaded raw .db only.");
  }

  console.log(`Downloaded backup to: ${outputPath}`);
  console.log(`sha256: ${sha256}`);
  console.log(`Next step: stop Folio and run: pnpm db:restore ${outputPath}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
