import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  sendPinnedHttpRequest,
  type PinnedHttpResponse,
} from "./pinned-http";
import type { PublicHostResolver } from "./public-ip";

export interface R2BackupConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  retentionDays: number;
  encryptKey?: string;
}

export interface R2ObjectSummary {
  key: string;
  size: number;
  lastModified: string;
  etag: string;
}

export interface R2UploadResult {
  dataKey: string;
  metaKey: string;
  uploadedBytes: number;
  encrypted: boolean;
  prunedCount: number;
}

const ENC_MAGIC_V1 = Buffer.from("FLB1", "ascii");
const ENC_MAGIC_V2 = Buffer.from("FLB2", "ascii");
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_R2_XML_BYTES = 16 * 1024 * 1024;
const MAX_R2_OBJECT_BYTES = 512 * 1024 * 1024;
const MAX_R2_ERROR_BYTES = 16 * 1024;
const MAX_UNCOMPRESSED_BACKUP_BYTES = 1024 * 1024 * 1024;

export function normalizeR2Prefix(raw: string | undefined): string {
  const cleaned = (raw ?? "folio-backups/")
    .trim()
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
  return cleaned ? `${cleaned}/` : "";
}

export function resolveR2ConfigFromEnv(
  envSource: Record<string, string | undefined> = process.env,
): R2BackupConfig | null {
  const bucket = envSource.R2_BUCKET?.trim() || "";
  const accessKeyId = envSource.R2_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = envSource.R2_SECRET_ACCESS_KEY?.trim() || "";
  const explicitEndpoint = envSource.R2_ENDPOINT?.trim() || "";
  const accountId = envSource.R2_ACCOUNT_ID?.trim() || "";
  const validAccountId = /^[a-z0-9-]{1,64}$/i.test(accountId) ? accountId : "";
  const endpoint =
    explicitEndpoint ||
    (validAccountId
      ? `https://${validAccountId}.r2.cloudflarestorage.com`
      : "");

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  const parsedRetention = Number.parseInt(
    envSource.R2_RETENTION_DAYS?.trim() || "30",
    10,
  );
  const retentionDays =
    Number.isFinite(parsedRetention) && parsedRetention >= 1
      ? Math.min(parsedRetention, 3650)
      : 30;

  return {
    endpoint: endpoint.replace(/\/+$/, ""),
    bucket,
    accessKeyId,
    secretAccessKey,
    prefix: normalizeR2Prefix(envSource.R2_PREFIX),
    retentionDays,
    encryptKey: envSource.R2_ENCRYPT_KEY?.trim() || undefined,
  };
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeS3Path(bucket: string, key?: string): string {
  const encodedBucket = encodeRfc3986(bucket);
  if (!key) return `/${encodedBucket}`;
  const encodedKey = key
    .split("/")
    .map((segment) => encodeRfc3986(segment))
    .join("/");
  return `/${encodedBucket}/${encodedKey}`;
}

export function buildSignedR2Headers(params: {
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  url: URL;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  extraHeaders?: Record<string, string>;
  now?: Date;
}): Record<string, string> {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = "auto";
  const service = "s3";

  const canonicalHeadersMap = new Map<string, string>();
  canonicalHeadersMap.set("host", params.url.host);
  canonicalHeadersMap.set("x-amz-content-sha256", params.payloadHash);
  canonicalHeadersMap.set("x-amz-date", amzDate);

  if (params.extraHeaders) {
    for (const [k, v] of Object.entries(params.extraHeaders)) {
      canonicalHeadersMap.set(k.toLowerCase(), v.trim().replace(/\s+/g, " "));
    }
  }

  const sortedHeaderKeys = [...canonicalHeadersMap.keys()].sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${canonicalHeadersMap.get(k)}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const queryPairs = [...params.url.searchParams.entries()]
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort((a, b) =>
      a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0]),
    );
  const canonicalQueryString = queryPairs
    .map(([k, v]) => `${k}=${v}`)
    .join("&");

  const canonicalRequest = [
    params.method,
    params.url.pathname,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = hmacSha256(kSigning, stringToSign).toString("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const result: Record<string, string> = {
    "x-amz-content-sha256": params.payloadHash,
    "x-amz-date": amzDate,
    Authorization: authorization,
  };
  if (params.extraHeaders) {
    for (const [k, v] of Object.entries(params.extraHeaders)) {
      result[k] = v;
    }
  }
  return result;
}

function deriveBackupAesKeyV1(passphrase: string): Buffer {
  return crypto
    .createHash("sha256")
    .update(`folio-r2-backup-aes256:${passphrase}`)
    .digest();
}

function deriveBackupAesKeyV2(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function packBackupPayload(
  rawDbBytes: Buffer,
  encryptKey?: string,
): { payload: Buffer; encrypted: boolean } {
  const compressed = zlib.gzipSync(rawDbBytes, { level: 6 });
  if (!encryptKey || !encryptKey.trim()) {
    return { payload: compressed, encrypted: false };
  }
  const salt = crypto.randomBytes(16);
  const key = deriveBackupAesKeyV2(encryptKey.trim(), salt);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    payload: Buffer.concat([ENC_MAGIC_V2, salt, iv, tag, ciphertext]),
    encrypted: true,
  };
}

export function unpackBackupPayload(
  payload: Buffer,
  encryptKey?: string,
): Buffer {
  const isV2 =
    payload.length > ENC_MAGIC_V2.length + 16 + 28 &&
    payload.subarray(0, ENC_MAGIC_V2.length).equals(ENC_MAGIC_V2);
  const isV1 =
    !isV2 &&
    payload.length > ENC_MAGIC_V1.length + 28 &&
    payload.subarray(0, ENC_MAGIC_V1.length).equals(ENC_MAGIC_V1);

  if (isV2 || isV1) {
    if (!encryptKey || !encryptKey.trim()) {
      throw new Error(
        "该备份文件已加密，请提供 R2_ENCRYPT_KEY 后再恢复",
      );
    }
    const cleanKey = encryptKey.trim();
    const key = isV2
      ? deriveBackupAesKeyV2(cleanKey, payload.subarray(4, 20))
      : deriveBackupAesKeyV1(cleanKey);
    const iv = isV2 ? payload.subarray(20, 32) : payload.subarray(4, 16);
    const tag = isV2 ? payload.subarray(32, 48) : payload.subarray(16, 32);
    const ciphertext = isV2 ? payload.subarray(48) : payload.subarray(32);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const compressed = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return zlib.gunzipSync(compressed, {
      maxOutputLength: MAX_UNCOMPRESSED_BACKUP_BYTES,
    });
  }

  if (encryptKey && encryptKey.trim()) {
    throw new Error("已配置加密口令，但备份文件未加密，已拒绝明文降级恢复");
  }

  // Raw gzip magic 1f 8b
  if (payload.length >= 2 && payload[0] === 0x1f && payload[1] === 0x8b) {
    return zlib.gunzipSync(payload, {
      maxOutputLength: MAX_UNCOMPRESSED_BACKUP_BYTES,
    });
  }

  return payload;
}

async function r2Request(params: {
  url: URL;
  method: "GET" | "HEAD" | "PUT" | "DELETE";
  headers: Record<string, string>;
  body?: Buffer;
  maxResponseBytes: number;
  fetcher?: typeof fetch;
  resolveHost?: PublicHostResolver;
  timeoutMs?: number;
}): Promise<PinnedHttpResponse> {
  if (params.url.protocol !== "https:") {
    throw new Error("R2 Endpoint 必须使用 https:// 协议");
  }
  return sendPinnedHttpRequest({
    url: params.url,
    method: params.method,
    headers: params.headers,
    body: params.body,
    timeoutMs: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxResponseBytes: params.maxResponseBytes,
    maxErrorBytes: MAX_R2_ERROR_BYTES,
    fetcher: params.fetcher,
    resolveHost: params.resolveHost,
    label: "Cloudflare R2 Endpoint",
  });
}

export async function r2HeadBucket(
  config: R2BackupConfig,
  fetcher: typeof fetch = fetch,
  resolveHost?: PublicHostResolver,
): Promise<void> {
  const url = new URL(`${config.endpoint}${encodeS3Path(config.bucket)}`);
  const headers = buildSignedR2Headers({
    method: "HEAD",
    url,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    payloadHash: sha256Hex(""),
  });
  const response = await r2Request({
    url,
    method: "HEAD",
    headers,
    maxResponseBytes: 0,
    fetcher,
    resolveHost,
  });
  if (!response.ok) {
    throw new Error(`R2 HeadBucket failed (HTTP ${response.status})`);
  }
}

export async function r2PutObject(
  config: R2BackupConfig,
  key: string,
  body: Buffer | string,
  contentType: string,
  fetcher: typeof fetch = fetch,
  resolveHost?: PublicHostResolver,
): Promise<void> {
  const payload = typeof body === "string" ? Buffer.from(body, "utf8") : body;
  const url = new URL(`${config.endpoint}${encodeS3Path(config.bucket, key)}`);
  const headers = buildSignedR2Headers({
    method: "PUT",
    url,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    payloadHash: sha256Hex(payload),
    extraHeaders: {
      "content-type": contentType,
      "content-length": String(payload.length),
    },
  });
  const response = await r2Request({
    url,
    method: "PUT",
    headers,
    body: payload,
    maxResponseBytes: MAX_R2_ERROR_BYTES,
    fetcher,
    resolveHost,
  });
  if (!response.ok) {
    throw new Error(`R2 PutObject failed (${key}, HTTP ${response.status})`);
  }
}

export async function r2GetObject(
  config: R2BackupConfig,
  key: string,
  fetcher: typeof fetch = fetch,
  resolveHost?: PublicHostResolver,
): Promise<Buffer> {
  const url = new URL(`${config.endpoint}${encodeS3Path(config.bucket, key)}`);
  const headers = buildSignedR2Headers({
    method: "GET",
    url,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    payloadHash: sha256Hex(""),
  });
  const response = await r2Request({
    url,
    method: "GET",
    headers,
    maxResponseBytes: MAX_R2_OBJECT_BYTES,
    fetcher,
    resolveHost,
  });
  if (!response.ok) {
    throw new Error(`R2 GetObject failed (${key}, HTTP ${response.status})`);
  }
  return response.body;
}

export async function r2DeleteObject(
  config: R2BackupConfig,
  key: string,
  fetcher: typeof fetch = fetch,
  resolveHost?: PublicHostResolver,
): Promise<void> {
  const url = new URL(`${config.endpoint}${encodeS3Path(config.bucket, key)}`);
  const headers = buildSignedR2Headers({
    method: "DELETE",
    url,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    payloadHash: sha256Hex(""),
  });
  const response = await r2Request({
    url,
    method: "DELETE",
    headers,
    maxResponseBytes: 0,
    fetcher,
    resolveHost,
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`R2 DeleteObject failed (${key}, HTTP ${response.status})`);
  }
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function extractXmlTag(block: string, tag: string): string {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block);
  return match?.[1] ? decodeXmlEntities(match[1].trim()) : "";
}

export function parseListObjectsV2Xml(xml: string): {
  objects: R2ObjectSummary[];
  nextContinuationToken: string | null;
} {
  const objects: R2ObjectSummary[] = [];
  const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match: RegExpExecArray | null;
  while ((match = contentsRegex.exec(xml)) !== null) {
    const block = match[1] ?? "";
    const key = extractXmlTag(block, "Key");
    if (!key) continue;
    const size = Number.parseInt(extractXmlTag(block, "Size") || "0", 10);
    const lastModified = extractXmlTag(block, "LastModified");
    const etag = extractXmlTag(block, "ETag").replace(/^"+|"+$/g, "");
    objects.push({
      key,
      size: Number.isFinite(size) ? size : 0,
      lastModified,
      etag,
    });
  }
  const truncated = extractXmlTag(xml, "IsTruncated").toLowerCase() === "true";
  const token = truncated ? extractXmlTag(xml, "NextContinuationToken") : "";
  return { objects, nextContinuationToken: token || null };
}

export async function r2ListObjects(
  config: R2BackupConfig,
  prefix = config.prefix,
  fetcher: typeof fetch = fetch,
  maxPages = 10,
  resolveHost?: PublicHostResolver,
): Promise<R2ObjectSummary[]> {
  const all: R2ObjectSummary[] = [];
  let continuationToken: string | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(`${config.endpoint}${encodeS3Path(config.bucket)}`);
    url.searchParams.set("list-type", "2");
    if (prefix) url.searchParams.set("prefix", prefix);
    if (continuationToken) {
      url.searchParams.set("continuation-token", continuationToken);
    }

    const headers = buildSignedR2Headers({
      method: "GET",
      url,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      payloadHash: sha256Hex(""),
    });

    const response = await r2Request({
      url,
      method: "GET",
      headers,
      maxResponseBytes: MAX_R2_XML_BYTES,
      fetcher,
      resolveHost,
    });
    if (!response.ok) {
      throw new Error(`R2 ListObjectsV2 failed (HTTP ${response.status})`);
    }
    const xml = response.body.toString("utf8");
    const parsed = parseListObjectsV2Xml(xml);
    all.push(...parsed.objects);
    if (!parsed.nextContinuationToken) break;
    continuationToken = parsed.nextContinuationToken;
  }

  return all.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
}

const REMOTE_BACKUP_STAMP_RE =
  /(folio-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)(?:\.db(?:\.gz(?:\.enc)?)?|\.db\.meta\.json)$/;

export async function pruneR2Backups(
  config: R2BackupConfig,
  fetcher: typeof fetch = fetch,
  nowMs = Date.now(),
): Promise<number> {
  const objects = await r2ListObjects(config, config.prefix, fetcher);
  const byStamp = new Map<string, { dateMs: number; keys: string[] }>();

  for (const obj of objects) {
    const match = REMOTE_BACKUP_STAMP_RE.exec(obj.key);
    if (!match || !match[1]) continue;
    const stamp = match[1];
    const parsedDate = Date.parse(obj.lastModified);
    const dateMs = Number.isFinite(parsedDate) ? parsedDate : nowMs;
    const group = byStamp.get(stamp);
    if (group) {
      group.keys.push(obj.key);
      if (dateMs > group.dateMs) group.dateMs = dateMs;
    } else {
      byStamp.set(stamp, { dateMs, keys: [obj.key] });
    }
  }

  const sortedGroups = [...byStamp.entries()].sort(
    (a, b) => b[1].dateMs - a[1].dateMs,
  );
  const cutoffMs = nowMs - config.retentionDays * 86_400_000;
  let pruned = 0;

  // Always retain at least the 3 most recent backup snapshots regardless of age.
  for (let i = 3; i < sortedGroups.length; i += 1) {
    const [, group] = sortedGroups[i]!;
    if (group.dateMs >= cutoffMs) continue;
    for (const key of group.keys) {
      await r2DeleteObject(config, key, fetcher);
      pruned += 1;
    }
  }
  return pruned;
}

export async function uploadDatabaseBackupToR2(
  config: R2BackupConfig,
  dbFilePath: string,
  meta: {
    file: string;
    createdAt: string;
    size: number;
    sha256: string;
    migration: string | null;
    integrityOk: boolean;
    foreignKeyViolations: number;
  },
  options: { prune?: boolean; fetcher?: typeof fetch } = {},
): Promise<R2UploadResult> {
  const fetcher = options.fetcher ?? fetch;
  const rawBytes = fs.readFileSync(dbFilePath);
  const { payload, encrypted } = packBackupPayload(rawBytes, config.encryptKey);

  const baseName = path.basename(dbFilePath);
  const ext = encrypted ? ".gz.enc" : ".gz";
  const dataKey = `${config.prefix}${baseName}${ext}`;
  const metaKey = `${config.prefix}${baseName}.meta.json`;

  const remoteMeta = {
    ...meta,
    remoteKey: dataKey,
    compressedBytes: payload.length,
    compressedSha256: sha256Hex(payload),
    encrypted,
  };

  await r2PutObject(
    config,
    dataKey,
    payload,
    encrypted ? "application/octet-stream" : "application/gzip",
    fetcher,
  );
  await r2PutObject(
    config,
    metaKey,
    `${JSON.stringify(remoteMeta, null, 2)}\n`,
    "application/json; charset=utf-8",
    fetcher,
  );

  let prunedCount = 0;
  if (options.prune !== false) {
    prunedCount = await pruneR2Backups(config, fetcher);
  }

  return {
    dataKey,
    metaKey,
    uploadedBytes: payload.length,
    encrypted,
    prunedCount,
  };
}
