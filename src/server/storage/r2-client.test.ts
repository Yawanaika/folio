import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildSignedR2Headers,
  packBackupPayload,
  parseListObjectsV2Xml,
  pruneR2Backups,
  unpackBackupPayload,
  uploadDatabaseBackupToR2,
  type R2BackupConfig,
} from "./r2-client";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const TEST_CONFIG: R2BackupConfig = {
  endpoint: "https://test-account.r2.cloudflarestorage.com",
  bucket: "folio-backups",
  accessKeyId: "AKIA_TEST_KEY",
  secretAccessKey: "SECRET_TEST_KEY_VALUE",
  prefix: "folio-backups/",
  retentionDays: 7,
};

describe("Cloudflare R2 backup client", () => {
  it("produces valid AWS SigV4 Authorization headers", () => {
    const headers = buildSignedR2Headers({
      method: "PUT",
      url: new URL("https://test-account.r2.cloudflarestorage.com/folio-backups/test.db.gz"),
      accessKeyId: TEST_CONFIG.accessKeyId,
      secretAccessKey: TEST_CONFIG.secretAccessKey,
      payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      now: new Date("2026-12-20T00:00:00.000Z"),
    });

    expect(headers["x-amz-date"]).toBe("20261220T000000Z");
    expect(headers.Authorization).toContain(
      "AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY/20261220/auto/s3/aws4_request",
    );
    expect(headers.Authorization).toContain("SignedHeaders=host;x-amz-content-sha256;x-amz-date");
    expect(headers.Authorization).toMatch(/Signature=[a-f0-9]{64}$/);
  });

  it("compresses, optionally AES-256-GCM encrypts, and round-trips backup payloads", () => {
    const raw = Buffer.from("SQLite format 3\0".repeat(200), "utf8");

    const plainPacked = packBackupPayload(raw);
    expect(plainPacked.encrypted).toBe(false);
    expect(unpackBackupPayload(plainPacked.payload).equals(raw)).toBe(true);

    const encPacked = packBackupPayload(raw, "my-strong-passphrase");
    expect(encPacked.encrypted).toBe(true);
    expect(encPacked.payload.subarray(0, 4).toString("ascii")).toBe("FLB2");
    expect(
      unpackBackupPayload(encPacked.payload, "my-strong-passphrase").equals(raw),
    ).toBe(true);
    expect(() => unpackBackupPayload(encPacked.payload)).toThrow(/加密/);
    expect(() => unpackBackupPayload(encPacked.payload, "wrong-key")).toThrow();
    expect(() =>
      unpackBackupPayload(plainPacked.payload, "my-strong-passphrase"),
    ).toThrow(/未加密/);
  });

  it("parses S3 ListObjectsV2 XML and prunes old snapshots while preserving at least 3 latest", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult>
  <IsTruncated>false</IsTruncated>
  <Contents>
    <Key>folio-backups/folio-2026-12-19T00-00-00-000Z.db.gz</Key>
    <LastModified>2026-12-19T00:00:00.000Z</LastModified>
    <ETag>"etag1"</ETag>
    <Size>1024</Size>
  </Contents>
  <Contents>
    <Key>folio-backups/folio-2026-12-01T00-00-00-000Z.db.gz</Key>
    <LastModified>2026-12-01T00:00:00.000Z</LastModified>
    <ETag>"etag2"</ETag>
    <Size>1024</Size>
  </Contents>
  <Contents>
    <Key>folio-backups/folio-2026-11-20T00-00-00-000Z.db.gz</Key>
    <LastModified>2026-11-20T00:00:00.000Z</LastModified>
    <ETag>"etag3"</ETag>
    <Size>1024</Size>
  </Contents>
  <Contents>
    <Key>folio-backups/folio-2026-10-01T00-00-00-000Z.db.gz</Key>
    <LastModified>2026-10-01T00:00:00.000Z</LastModified>
    <ETag>"etag4"</ETag>
    <Size>1024</Size>
  </Contents>
  <Contents>
    <Key>folio-backups/folio-2026-10-01T00-00-00-000Z.db.meta.json</Key>
    <LastModified>2026-10-01T00:00:00.000Z</LastModified>
    <ETag>"etag5"</ETag>
    <Size>256</Size>
  </Contents>
</ListBucketResult>`;

    const parsed = parseListObjectsV2Xml(xml);
    expect(parsed.objects).toHaveLength(5);
    expect(parsed.nextContinuationToken).toBeNull();

    const deletedKeys: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (init?.method === "GET") {
        return new Response(xml, { status: 200 });
      }
      if (init?.method === "DELETE") {
        deletedKeys.push(new URL(url).pathname);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 200 });
    };

    const pruned = await pruneR2Backups(
      TEST_CONFIG,
      mockFetch,
      Date.parse("2026-12-20T00:00:00.000Z"),
    );
    expect(pruned).toBe(2);
    expect(deletedKeys).toHaveLength(2);
    expect(deletedKeys.every((k) => k.includes("2026-10-01"))).toBe(true);
  });

  it("uploads database backup and companion metadata to R2", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "folio-r2-test-"));
    tempDirs.push(dir);
    const dbPath = path.join(dir, "folio-2026-12-20T00-00-00-000Z.db");
    fs.writeFileSync(dbPath, Buffer.from("SQLite-mock-bytes"));

    const uploaded: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (init?.method === "PUT") {
        uploaded.push(new URL(url).pathname);
        return new Response(null, { status: 200 });
      }
      return new Response("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>", {
        status: 200,
      });
    };

    const res = await uploadDatabaseBackupToR2(
      { ...TEST_CONFIG, encryptKey: "enc-pass" },
      dbPath,
      {
        file: path.basename(dbPath),
        createdAt: "2026-12-20T00:00:00.000Z",
        size: 17,
        sha256: "abc",
        migration: "0013_operations_and_security.sql",
        integrityOk: true,
        foreignKeyViolations: 0,
      },
      { fetcher: mockFetch },
    );

    expect(res.encrypted).toBe(true);
    expect(res.dataKey).toMatch(/\.db\.gz\.enc$/);
    expect(uploaded).toHaveLength(2);
  });
});
