import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openDatabase } from "../src/server/db/open";

function flagValue(name: string): string | undefined {
  const args = process.argv.slice(2);
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const val = args[index + 1];
  if (!val || val.startsWith("--")) {
    throw new Error(`${name} requires a file path argument`);
  }
  return val;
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

function verifyChecksum(file: string, allowUnverified: boolean): void {
  const metadataPath = `${file}.meta.json`;
  if (!fs.existsSync(metadataPath)) {
    if (!allowUnverified) {
      throw new Error(
        `checksum metadata not found (${metadataPath}); pass --allow-unverified to restore anyway`,
      );
    }
    console.warn(`checksum: metadata not found, skipping (${metadataPath})`);
    return;
  }

  const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8")) as {
    sha256?: string;
  };
  if (!metadata.sha256) {
    if (!allowUnverified) {
      throw new Error(
        `checksum sha256 missing from ${metadataPath}; pass --allow-unverified to restore anyway`,
      );
    }
    console.warn(`checksum: sha256 missing from ${metadataPath}, skipping`);
    return;
  }

  const actual = sha256File(file);
  if (actual !== metadata.sha256) {
    throw new Error(
      `checksum mismatch for ${file}: expected ${metadata.sha256}, got ${actual}`,
    );
  }
  console.log(`checksum: ${actual}`);
}

function verifyDatabase(file: string): void {
  const db = openDatabase(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.pragma("integrity_check") as Array<{
      integrity_check: string;
    }>;
    if (!(integrity.length === 1 && integrity[0]?.integrity_check === "ok")) {
      throw new Error(`integrity_check failed for ${file}`);
    }

    const violations = db.prepare("PRAGMA foreign_key_check").all() as unknown[];
    if (violations.length > 0) {
      throw new Error(
        `${file} has ${violations.length} foreign key violation(s)`,
      );
    }
  } finally {
    db.close();
  }
}

function main() {
  const backupArg = process.argv[2];
  if (!backupArg || backupArg.startsWith("--")) {
    throw new Error(
      "Usage: pnpm db:restore <backup.db> [--target ./data/folio.db]",
    );
  }

  const backupPath = path.resolve(backupArg);
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup not found: ${backupPath}`);
  }

  const targetPath = path.resolve(
    flagValue("--target") || process.env.DATABASE_PATH || "./data/folio.db",
  );

  const allowUnverified = process.argv.includes("--allow-unverified");
  verifyChecksum(backupPath, allowUnverified);
  verifyDatabase(backupPath);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  const suffix = new Date().toISOString().replace(/[:.]/g, "-");
  const stagedPath = `${targetPath}.restoring-${suffix}`;
  const moved: Array<{ from: string; to: string }> = [];

  try {
    fs.copyFileSync(backupPath, stagedPath);
    fs.chmodSync(stagedPath, 0o600);
    verifyDatabase(stagedPath);
  } catch (error) {
    for (const ext of ["", "-wal", "-shm"]) {
      fs.rmSync(`${stagedPath}${ext}`, { force: true });
    }
    throw error;
  }

  try {
    for (const extension of ["", "-wal", "-shm"]) {
      const current = `${targetPath}${extension}`;
      if (!fs.existsSync(current)) continue;
      const next = `${targetPath}.pre-restore-${suffix}${extension}`;
      fs.renameSync(current, next);
      moved.push({ from: current, to: next });
    }

    fs.renameSync(stagedPath, targetPath);
    for (const ext of ["-wal", "-shm"]) {
      fs.rmSync(`${stagedPath}${ext}`, { force: true });
    }
    verifyDatabase(targetPath);
  } catch (error) {
    for (const ext of ["", "-wal", "-shm"]) {
      fs.rmSync(`${targetPath}${ext}`, { force: true });
      fs.rmSync(`${stagedPath}${ext}`, { force: true });
    }
    for (const entry of [...moved].reverse()) {
      if (fs.existsSync(entry.to)) {
        fs.renameSync(entry.to, entry.from);
      }
    }
    throw error;
  }

  console.log(`restored: ${targetPath}`);
  console.log(`from: ${backupPath}`);
  for (const entry of moved) {
    console.log(`previous file moved to: ${entry.to}`);
  }
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
