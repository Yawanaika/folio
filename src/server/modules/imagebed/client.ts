import "server-only";
import { randomBytes } from "node:crypto";
import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { getGlobalSingleton } from "@/server/cache/runtime-cache";
import { errors } from "@/server/http/errors";
import {
  normalizeImagebedBaseUrl,
  type ImagebedRuntimeConfig,
} from "./contracts";

const REQUEST_TIMEOUT_MS = 15_000;
const LARGE_UPLOAD_TIMEOUT_MS = 60_000;
const LARGE_UPLOAD_THRESHOLD_BYTES = 2 * 1024 * 1024;
const RESPONSE_MAX_BYTES = 64 * 1024;
const LIST_RESPONSE_MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_FETCH_BINARY_MAX_BYTES = 12 * 1024 * 1024;
const LIST_PAGE_SIZE = 100;
const LIST_MAX_PAGES = 100;
const LIST_DEFAULT_MAX_FILES = 5000;

const IPV4_BLOCKED = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const;

export interface ImagebedTarget {
  baseUrl: string;
  addresses: { address: string; family: 4 | 6 }[];
}

export interface ImagebedHttpRequest {
  method: "GET" | "POST" | "DELETE";
  endpoint: URL;
  target: ImagebedTarget;
  headers: Record<string, string | number>;
  body?: Buffer;
  maxResponseBytes?: number;
  timeoutMs?: number;
}

export interface ImagebedHttpResponse {
  status: number;
  body: string;
}

export interface ImagebedBinaryResponse {
  status: number;
  contentType: string;
  buffer: Buffer;
}

export interface ImagebedRemoteFile {
  remotePath: string;
  url: string;
  mime: string;
  width: number;
  height: number;
  sizeBytes: number;
  uploadChannel: string;
  uploadFolder: string;
  createdAt: Date;
}

export interface ImagebedListOptions {
  dir?: string;
  maxFiles?: number;
}

export interface ImagebedUploadResult {
  url: string;
  remotePath: string;
}

export interface ImagebedDeleteResult {
  deleted: boolean;
  alreadyGone: boolean;
}

export type ImagebedRequester = (
  request: ImagebedHttpRequest,
) => Promise<ImagebedHttpResponse>;

function ipv4ToInt(address: string): number | null {
  if (isIP(address) !== 4) return null;
  const parts = address.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)
  ) {
    return null;
  }
  const [a, b, c, d] = parts as [number, number, number, number];
  return (((a << 24) >>> 0) | (b << 16) | (c << 8) | d) >>> 0;
}

function inIpv4Range(
  address: string,
  network: string,
  prefix: number,
): boolean {
  const ip = ipv4ToInt(address);
  const base = ipv4ToInt(network);
  if (ip === null || base === null) return true;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ip & mask) === (base & mask);
}

function parseIpv6Hextets(address: string): number[] | null {
  const lower = address.toLowerCase();
  if (lower.includes(".")) {
    return null;
  }
  const halves = lower.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;
  const groups = [
    ...left,
    ...Array.from({ length: missing }, () => "0"),
    ...right,
  ];
  if (groups.length !== 8) return null;
  const nums: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(Number.parseInt(g, 16));
  }
  return nums;
}

export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    return !IPV4_BLOCKED.some(([network, prefix]) =>
      inIpv4Range(address, network, prefix),
    );
  }
  if (version === 6) {
    const hextets = parseIpv6Hextets(address);
    if (!hextets) return false;
    const first = hextets[0]!;
    const second = hextets[1]!;
    // Restrict strictly to Global Unicast 2000::/3 (0x2000..0x3fff)
    if (first < 0x2000 || first > 0x3fff) return false;
    if (first === 0x2002) return false;
    if (first === 0x3fff && second <= 0x0fff) return false;
    if (first === 0x2001 && (second <= 0x01ff || second === 0x0db8)) {
      return false;
    }
    return true;
  }
  return false;
}

function hostnameOf(baseUrl: string): string {
  return new URL(baseUrl).hostname.replace(/^\[|]$/g, "").toLowerCase();
}

const DNS_CACHE_TTL_MS = 60_000;

interface DnsCacheEntry {
  addresses: { address: string; family: 4 | 6 }[];
  expiresAt: number;
}

function getDnsCache(): Map<string, DnsCacheEntry> {
  return getGlobalSingleton("imagebed.dnsCache", () => new Map<string, DnsCacheEntry>());
}

export function getImagebedHttpAgents(): {
  httpAgent: HttpAgent;
  httpsAgent: HttpsAgent;
} {
  return getGlobalSingleton("imagebed.httpAgents", () => ({
    httpAgent: new HttpAgent({
      keepAlive: true,
      maxSockets: 64,
      maxFreeSockets: 16,
      keepAliveMsecs: 30_000,
    }),
    httpsAgent: new HttpsAgent({
      keepAlive: true,
      maxSockets: 64,
      maxFreeSockets: 16,
      keepAliveMsecs: 30_000,
    }),
  }));
}

/**
 * Validates that the target resolves exclusively to public IP addresses and
 * returns the pinned DNS answers to prevent DNS rebinding / SSRF.
 */
export async function assertPublicImagebedTarget(
  baseUrl: string,
): Promise<ImagebedTarget> {
  let normalized: string;
  try {
    normalized = normalizeImagebedBaseUrl(baseUrl);
  } catch {
    throw errors.validation("图床地址无效");
  }

  const hostname = hostnameOf(normalized);
  if (isIP(hostname)) {
    if (!isPublicIp(hostname)) {
      throw errors.validation("图床地址不能指向内网或保留 IP");
    }
    return {
      baseUrl: normalized,
      addresses: [{ address: hostname, family: isIP(hostname) as 4 | 6 }],
    };
  }

  if (
    !hostname.includes(".") ||
    hostname === "metadata.google.internal" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw errors.validation("图床地址不能指向本机或内网域名");
  }

  const dnsCache = getDnsCache();
  const now = Date.now();
  const cached = dnsCache.get(hostname);
  if (cached && cached.expiresAt > now) {
    return {
      baseUrl: normalized,
      addresses: cached.addresses,
    };
  }

  let records: LookupAddress[];
  try {
    records = await lookup(hostname, { all: true, order: "verbatim" });
  } catch {
    throw errors.validation("无法安全解析图床域名");
  }
  if (records.length === 0 || records.some((r) => !isPublicIp(r.address))) {
    throw errors.validation("图床地址解析到内网或保留 IP，已拒绝请求");
  }
  const addresses = records.map((r) => ({
    address: r.address,
    family: r.family as 4 | 6,
  }));
  if (dnsCache.size >= 64) {
    const oldest = dnsCache.keys().next().value;
    if (oldest !== undefined) dnsCache.delete(oldest);
  }
  dnsCache.set(hostname, { addresses, expiresAt: now + DNS_CACHE_TTL_MS });

  return {
    baseUrl: normalized,
    addresses,
  };
}

function sendPinnedRequest(
  request: ImagebedHttpRequest,
): Promise<ImagebedHttpResponse> {
  const pinned = request.target.addresses[0];
  if (!pinned) {
    return Promise.reject(errors.validation("图床域名没有可用的公网地址"));
  }

  const hostname = hostnameOf(request.target.baseUrl);
  const isHttps = request.endpoint.protocol === "https:";
  const requester = isHttps ? httpsRequest : httpRequest;
  const { httpAgent, httpsAgent } = getImagebedHttpAgents();

  return new Promise((resolve, reject) => {
    const req = requester(
      {
        agent: isHttps ? httpsAgent : httpAgent,
        protocol: request.endpoint.protocol,
        hostname: pinned.address,
        family: pinned.family,
        port: request.endpoint.port || undefined,
        method: request.method,
        path: request.endpoint.pathname + request.endpoint.search,
        ...(isHttps && !isIP(hostname) ? { servername: hostname } : {}),
        headers: {
          Host: request.endpoint.host,
          ...request.headers,
        },
      },
      (response) => {
        const maxBytes = request.maxResponseBytes ?? RESPONSE_MAX_BYTES;
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer | string) => {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += bytes.length;
          if (size > maxBytes) {
            req.destroy(new Error("ImgBed response exceeded maximum size"));
            return;
          }
          chunks.push(bytes);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );

    const timeoutMs =
      request.timeoutMs ??
      (request.body && request.body.length >= LARGE_UPLOAD_THRESHOLD_BYTES
        ? LARGE_UPLOAD_TIMEOUT_MS
        : REQUEST_TIMEOUT_MS);
    const deadline = setTimeout(
      () => req.destroy(new Error("ImgBed request timed out")),
      timeoutMs,
    );
    req.once("close", () => clearTimeout(deadline));
    req.setTimeout(timeoutMs, () =>
      req.destroy(new Error("ImgBed request timed out")),
    );
    req.on("error", reject);
    if (request.body) {
      req.end(request.body);
    } else {
      req.end();
    }
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstPayloadRecord(payload: unknown): Record<string, unknown> | null {
  if (Array.isArray(payload)) return asRecord(payload[0]);
  const record = asRecord(payload);
  if (!record) return null;
  const nested = record.data;
  if (Array.isArray(nested)) return asRecord(nested[0]);
  return asRecord(nested) ?? record;
}

function resolvePublicImageUrl(source: string, baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(source, `${baseUrl}/`);
  } catch {
    throw errors.upstream("图床返回了无效的图片地址");
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password
  ) {
    throw errors.upstream("图床返回了不安全的图片地址");
  }
  return url;
}

function extractRemotePath(
  record: Record<string, unknown>,
  sourceUrl: URL,
): string {
  const explicit = record.remotePath ?? record.path ?? record.id;
  if (typeof explicit === "string" && explicit.trim()) {
    return explicit.trim().replace(/^\/+/, "").slice(0, 2048);
  }
  const pathname = sourceUrl.pathname;
  const fileIdx = pathname.indexOf("/file/");
  const raw =
    fileIdx >= 0 ? pathname.slice(fileIdx + 6) : pathname.replace(/^\/+/, "");
  try {
    return decodeURIComponent(raw).slice(0, 2048);
  } catch {
    return raw.slice(0, 2048);
  }
}

function buildMultipartBody(params: {
  filename: string;
  contentType: string;
  buffer: Buffer;
  uploadFolder?: string;
}): { boundary: string; body: Buffer } {
  const boundary = `----folio-${randomBytes(16).toString("hex")}`;
  const safeName = params.filename.replace(/["\\\r\n]/g, "_");
  const chunks: Buffer[] = [];

  if (params.uploadFolder) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="uploadFolder"\r\n\r\n${params.uploadFolder}\r\n`,
      ),
    );
  }

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${params.contentType}\r\n\r\n`,
    ),
  );
  chunks.push(params.buffer, Buffer.from(`\r\n--${boundary}--\r\n`));

  return { boundary, body: Buffer.concat(chunks) };
}

/**
 * Uploads an image buffer to CloudFlare-ImgBed (`POST /upload`).
 */
export async function uploadToImagebed(
  config: ImagebedRuntimeConfig,
  input: { filename: string; buffer: Buffer; contentType: string },
  requester: ImagebedRequester = sendPinnedRequest,
  assertTarget: typeof assertPublicImagebedTarget = assertPublicImagebedTarget,
): Promise<ImagebedUploadResult> {
  const target = await assertTarget(config.baseUrl);
  const endpoint = new URL("upload", `${target.baseUrl}/`);
  endpoint.searchParams.set("returnFormat", "full");
  endpoint.searchParams.set("responseFormat", "object");

  if (config.uploadChannel && config.uploadChannel !== "default") {
    endpoint.searchParams.set("uploadChannel", config.uploadChannel);
  }
  if (config.channelName) {
    endpoint.searchParams.set("channelName", config.channelName);
  }
  if (config.uploadFolder) {
    endpoint.searchParams.set("uploadFolder", config.uploadFolder);
  }

  const headers: Record<string, string | number> = {};
  if (config.authMode === "authCode") {
    endpoint.searchParams.set("authCode", config.apiSecret);
  } else {
    headers.Authorization = `Bearer ${config.apiSecret}`;
  }

  const { boundary, body } = buildMultipartBody({
    filename: input.filename,
    contentType: input.contentType,
    buffer: input.buffer,
    uploadFolder: config.uploadFolder,
  });
  headers["Content-Type"] = `multipart/form-data; boundary=${boundary}`;
  headers["Content-Length"] = body.length;

  let response: ImagebedHttpResponse;
  try {
    response = await requester({
      method: "POST",
      endpoint,
      target,
      headers,
      body,
    });
  } catch {
    throw errors.upstream("无法连接自建图床或请求超时");
  }

  if (response.status < 200 || response.status >= 300) {
    if (response.status === 401 || response.status === 403) {
      throw errors.upstream("图床认证失败，请检查 API Token / authCode");
    }
    if (response.status === 413) {
      throw errors.payloadTooLarge("图床拒绝了该图片（超出上游大小限制）");
    }
    if (response.status === 429) {
      throw errors.rateLimited("图床请求过于频繁，请稍后重试");
    }
    throw errors.upstream(`图床上传失败（HTTP ${response.status}）`);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(response.body);
  } catch {
    throw errors.upstream("图床返回了非 JSON 响应");
  }

  const record = firstPayloadRecord(payload);
  if (!record) throw errors.upstream("图床返回了无效响应结构");

  const source =
    typeof record.publicUrl === "string" && record.publicUrl.trim()
      ? record.publicUrl.trim()
      : typeof record.src === "string"
        ? record.src.trim()
        : "";
  if (!source) throw errors.upstream("图床响应缺少图片地址");

  const imageUrl = resolvePublicImageUrl(source, target.baseUrl);
  return {
    url: imageUrl.toString(),
    remotePath: extractRemotePath(record, imageUrl),
  };
}

/**
 * Deletes an uploaded object from CloudFlare-ImgBed via `DELETE /api/manage/delete/{path}`.
 * Requires an API token with `delete` permission.
 */
export async function deleteFromImagebed(
  config: ImagebedRuntimeConfig,
  remotePath: string,
  requester: ImagebedRequester = sendPinnedRequest,
  assertTarget: typeof assertPublicImagebedTarget = assertPublicImagebedTarget,
): Promise<ImagebedDeleteResult> {
  if (config.authMode !== "token") {
    throw errors.validation("远端删除需要配置具备 delete 权限的 API Token");
  }

  const cleaned = remotePath.replace(/^\/+/, "");
  if (!cleaned) throw errors.badRequest("远端文件路径为空");

  const target = await assertTarget(config.baseUrl);
  const encodedPath = cleaned
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const endpoint = new URL(
    `api/manage/delete/${encodedPath}`,
    `${target.baseUrl}/`,
  );

  let response: ImagebedHttpResponse;
  try {
    response = await requester({
      method: "DELETE",
      endpoint,
      target,
      headers: {
        Authorization: `Bearer ${config.apiSecret}`,
      },
    });
  } catch {
    throw errors.upstream("无法连接自建图床执行删除");
  }

  if (response.status === 404) {
    return { deleted: false, alreadyGone: true };
  }
  if (response.status === 401 || response.status === 403) {
    throw errors.upstream("图床拒绝删除，请确认 API Token 具备 delete 权限");
  }
  if (response.status < 200 || response.status >= 300) {
    throw errors.upstream(`图床删除失败（HTTP ${response.status}）`);
  }

  return { deleted: true, alreadyGone: false };
}

/**
 * Verifies CloudFlare-ImgBed reachability and credentials.
 */
export async function testImagebedConnection(
  config: ImagebedRuntimeConfig,
  requester: ImagebedRequester = sendPinnedRequest,
  assertTarget: typeof assertPublicImagebedTarget = assertPublicImagebedTarget,
): Promise<{ ok: boolean; status: number; message: string }> {
  const target = await assertTarget(config.baseUrl);
  const endpoint =
    config.authMode === "token"
      ? new URL("api/manage/list?count=1", `${target.baseUrl}/`)
      : new URL("/", `${target.baseUrl}/`);

  const headers: Record<string, string | number> =
    config.authMode === "token"
      ? { Authorization: `Bearer ${config.apiSecret}` }
      : {};

  let response: ImagebedHttpResponse;
  try {
    response = await requester({
      method: "GET",
      endpoint,
      target,
      headers,
    });
  } catch {
    throw errors.upstream("无法连接到图床服务或请求超时");
  }

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      status: response.status,
      message: "图床认证失败（Token 无效或缺少 list 权限）",
    };
  }
  if (response.status >= 200 && response.status < 400) {
    return {
      ok: true,
      status: response.status,
      message:
        config.authMode === "token"
          ? "图床连接与 Token 鉴权正常"
          : "图床服务可达（authCode 模式将在上传时校验）",
    };
  }

  return {
    ok: false,
    status: response.status,
    message: `图床返回异常状态码 HTTP ${response.status}`,
  };
}

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  ogv: "video/ogg",
  ogg: "video/ogg",
};

function inferMimeFromPath(remotePath: string): string {
  const clean = remotePath.split(/[?#]/)[0] ?? "";
  const dot = clean.lastIndexOf(".");
  if (dot < 0) return "";
  const ext = clean.slice(dot + 1).toLowerCase();
  return EXT_TO_MIME[ext] ?? "";
}

function normalizeRemoteChannel(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "default";
  const lower = raw.trim().toLowerCase();
  if (lower.includes("r2")) return "cfr2";
  if (lower.includes("telegram")) return "telegram";
  if (lower === "s3" || lower.includes("aws") || lower.includes("oss")) return "s3";
  if (lower.includes("discord")) return "discord";
  if (lower.includes("hugging")) return "huggingface";
  if (lower.includes("webdav")) return "webdav";
  if (lower.includes("external")) return "external";
  return lower.slice(0, 32);
}

function parseRemoteSizeBytes(metadata: Record<string, unknown> | null): number {
  if (!metadata) return 0;

  const exactCandidates = [
    metadata.FileSizeBytes,
    metadata.fileSizeBytes,
    metadata.sizeBytes,
    metadata.size,
  ];
  for (const cand of exactCandidates) {
    if (typeof cand === "number" && Number.isFinite(cand) && cand > 0) {
      return Math.round(cand);
    }
    if (typeof cand === "string" && /^\d+$/.test(cand.trim())) {
      const parsed = Number(cand.trim());
      if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed);
    }
  }

  const rawFileSize = metadata.FileSize ?? metadata.fileSize;
  if (typeof rawFileSize === "number" && Number.isFinite(rawFileSize) && rawFileSize > 0) {
    // CloudFlare-ImgBed stores FileSize in MB (e.g. 0.35 or 1.24)
    return Math.round(rawFileSize * 1024 * 1024);
  }
  if (typeof rawFileSize === "string") {
    const trimmed = rawFileSize.trim();
    const unitMatch = /^([0-9]+(?:\.[0-9]+)?)\s*(b|kb|mb|gb)?$/i.exec(trimmed);
    if (unitMatch) {
      const num = Number(unitMatch[1]);
      if (Number.isFinite(num) && num > 0) {
        const unit = (unitMatch[2] ?? "mb").toLowerCase();
        if (unit === "b") return Math.round(num);
        if (unit === "kb") return Math.round(num * 1024);
        if (unit === "gb") return Math.round(num * 1024 * 1024 * 1024);
        return Math.round(num * 1024 * 1024);
      }
    }
  }

  return 0;
}

function parseRemoteTimestamp(raw: unknown): Date {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (typeof raw === "string" && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      const ms = num < 1e12 ? num * 1000 : num;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function parsePositiveInt(raw: unknown): number {
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

function encodeRemotePathSegments(remotePath: string): string {
  return remotePath
    .split("/")
    .map((segment) => {
      try {
        return encodeURIComponent(decodeURIComponent(segment));
      } catch {
        return encodeURIComponent(segment);
      }
    })
    .join("/");
}

function sanitizeListDir(rawDir?: string): string {
  const trimmed = (rawDir ?? "").trim().replace(/\\/g, "/");
  if (!trimmed) return "";
  if (trimmed.includes("..")) {
    throw errors.validation("目录前缀不能包含 ..");
  }
  return trimmed.replace(/^\/+/, "").replace(/\/+$/, "");
}

function parseRemoteFileEntry(
  rawEntry: unknown,
  baseUrl: string,
): ImagebedRemoteFile | null {
  const entry = asRecord(rawEntry);
  if (!entry) return null;

  const rawName =
    typeof entry.name === "string"
      ? entry.name
      : typeof entry.id === "string"
        ? entry.id
        : typeof entry.key === "string"
          ? entry.key
          : "";
  const remotePath = rawName.trim().replace(/^\/+/, "");
  if (
    !remotePath ||
    remotePath.startsWith("manage@") ||
    remotePath.startsWith("chunk_")
  ) {
    return null;
  }

  const metadata = asRecord(entry.metadata);
  const rawMime =
    typeof metadata?.FileType === "string"
      ? metadata.FileType.trim().toLowerCase()
      : typeof metadata?.fileType === "string"
        ? metadata.fileType.trim().toLowerCase()
        : typeof entry.type === "string"
          ? entry.type.trim().toLowerCase()
          : "";
  const inferredMime = inferMimeFromPath(remotePath);
  const mime =
    rawMime && rawMime !== "application/octet-stream"
      ? rawMime
      : inferredMime || rawMime || "application/octet-stream";

  const rawDir =
    typeof metadata?.Directory === "string"
      ? metadata.Directory.trim().replace(/^\/+/, "").replace(/\/+$/, "")
      : "";
  const derivedFolder = remotePath.includes("/")
    ? remotePath.slice(0, remotePath.lastIndexOf("/"))
    : "";
  const uploadFolder = rawDir || derivedFolder;

  const encodedPath = encodeRemotePathSegments(remotePath);
  const url = `${baseUrl.replace(/\/+$/, "")}/file/${encodedPath}`;

  return {
    remotePath,
    url,
    mime,
    width: parsePositiveInt(metadata?.Width ?? metadata?.width),
    height: parsePositiveInt(metadata?.Height ?? metadata?.height),
    sizeBytes: parseRemoteSizeBytes(metadata ?? entry),
    uploadChannel: normalizeRemoteChannel(
      metadata?.Channel ?? metadata?.channel ?? entry.channel,
    ),
    uploadFolder,
    createdAt: parseRemoteTimestamp(
      metadata?.TimeStamp ?? metadata?.timestamp ?? entry.uploaded,
    ),
  };
}

export interface ImagebedListResult {
  files: ImagebedRemoteFile[];
  truncated: boolean;
}

/**
 * Lists files from CloudFlare-ImgBed via `GET /api/manage/list` along with a
 * `truncated` indicator so `pruneMissing` never deletes records on partial scans.
 */
export async function listFromImagebedWithMeta(
  config: ImagebedRuntimeConfig,
  options: ImagebedListOptions = {},
  requester: ImagebedRequester = sendPinnedRequest,
  assertTarget: typeof assertPublicImagebedTarget = assertPublicImagebedTarget,
): Promise<ImagebedListResult> {
  if (config.authMode !== "token") {
    throw errors.validation("同步远端资源需要配置具备 list 权限的 API Token");
  }

  const rootDir = sanitizeListDir(options.dir);
  const maxFiles = Math.max(
    1,
    Math.min(options.maxFiles ?? LIST_DEFAULT_MAX_FILES, 20_000),
  );
  const target = await assertTarget(config.baseUrl);

  const byPath = new Map<string, ImagebedRemoteFile>();
  const dirQueue: string[] = [rootDir];
  const visitedDirs = new Set<string>([rootDir]);
  let pagesFetched = 0;
  let truncated = false;

  while (dirQueue.length > 0 && pagesFetched < LIST_MAX_PAGES && byPath.size < maxFiles) {
    const currentDir = dirQueue.shift()!;
    let start = 0;

    while (pagesFetched < LIST_MAX_PAGES && byPath.size < maxFiles) {
      pagesFetched += 1;
      const endpoint = new URL("api/manage/list", `${target.baseUrl}/`);
      endpoint.searchParams.set("start", String(start));
      endpoint.searchParams.set("count", String(LIST_PAGE_SIZE));
      endpoint.searchParams.set("recursive", "true");
      if (currentDir) {
        endpoint.searchParams.set("dir", `${currentDir}/`);
      }

      let response: ImagebedHttpResponse;
      try {
        response = await requester({
          method: "GET",
          endpoint,
          target,
          headers: {
            Authorization: `Bearer ${config.apiSecret}`,
          },
          maxResponseBytes: LIST_RESPONSE_MAX_BYTES,
          timeoutMs: 25_000,
        });
      } catch {
        throw errors.upstream("无法连接自建图床获取资源列表或请求超时");
      }

      if (response.status === 401 || response.status === 403) {
        throw errors.upstream("图床认证失败，请确认 API Token 具备 list 权限");
      }
      if (response.status < 200 || response.status >= 300) {
        throw errors.upstream(`图床资源列表拉取失败（HTTP ${response.status}）`);
      }

      let payload: unknown;
      try {
        payload = JSON.parse(response.body);
      } catch {
        throw errors.upstream("图床资源列表返回了非 JSON 响应");
      }

      const rootRecord = asRecord(payload);
      const dataRecord = asRecord(rootRecord?.data) ?? rootRecord;
      const rawFiles = Array.isArray(payload)
        ? payload
        : Array.isArray(dataRecord?.files)
          ? (dataRecord.files as unknown[])
          : [];

      for (const rawItem of rawFiles) {
        if (byPath.size >= maxFiles) {
          truncated = true;
          break;
        }
        const parsed = parseRemoteFileEntry(rawItem, target.baseUrl);
        if (parsed && !byPath.has(parsed.remotePath)) {
          byPath.set(parsed.remotePath, parsed);
        }
      }

      // If CloudFlare-ImgBed fell back to non-indexed KV listing, traverse subdirectories via BFS.
      const isIndexed =
        typeof dataRecord?.isIndexedResponse === "boolean"
          ? dataRecord.isIndexedResponse
          : true;
      if (!isIndexed && Array.isArray(dataRecord?.directories)) {
        for (const rawSub of dataRecord.directories) {
          if (typeof rawSub !== "string") continue;
          const cleanSub = rawSub.trim().replace(/^\/+/, "").replace(/\/+$/, "");
          if (cleanSub && !cleanSub.includes("..") && !visitedDirs.has(cleanSub)) {
            visitedDirs.add(cleanSub);
            dirQueue.push(cleanSub);
          }
        }
        break;
      }

      const returnedCount =
        typeof dataRecord?.returnedCount === "number"
          ? dataRecord.returnedCount
          : rawFiles.length;
      const totalCount =
        typeof dataRecord?.totalCount === "number"
          ? dataRecord.totalCount
          : undefined;

      if (returnedCount <= 0 || rawFiles.length === 0) {
        break;
      }
      start += returnedCount;
      if (totalCount !== undefined && start >= totalCount) {
        break;
      }
      if (totalCount === undefined && rawFiles.length < LIST_PAGE_SIZE) {
        break;
      }
      if (pagesFetched >= LIST_MAX_PAGES || byPath.size >= maxFiles) {
        truncated = true;
      }
    }
  }

  if (dirQueue.length > 0) {
    truncated = true;
  }

  return { files: Array.from(byPath.values()), truncated };
}

/**
 * Lists files from CloudFlare-ImgBed via `GET /api/manage/list`.
 * Requires an API token with `list` permission.
 * Handles both indexed pagination (`recursive=true`) and fallback KV directory traversal.
 */
export async function listFromImagebed(
  config: ImagebedRuntimeConfig,
  options: ImagebedListOptions = {},
  requester: ImagebedRequester = sendPinnedRequest,
  assertTarget: typeof assertPublicImagebedTarget = assertPublicImagebedTarget,
): Promise<ImagebedRemoteFile[]> {
  const result = await listFromImagebedWithMeta(
    config,
    options,
    requester,
    assertTarget,
  );
  return result.files;
}

/**
 * Fetches binary content of an imagebed object via SSRF-safe pinned DNS request.
 * Used by the server-side protected media proxy & blurred preview generator.
 */
export async function fetchImagebedFile(
  config: Pick<ImagebedRuntimeConfig, "baseUrl">,
  remotePath: string,
  options: { maxBytes?: number; timeoutMs?: number } = {},
  assertTarget: typeof assertPublicImagebedTarget = assertPublicImagebedTarget,
): Promise<ImagebedBinaryResponse> {
  const cleaned = remotePath.trim().replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("..") || cleaned.includes("\\") || cleaned.includes("\0")) {
    throw errors.badRequest("无效的远端文件路径");
  }

  const target = await assertTarget(config.baseUrl);
  const pinned = target.addresses[0];
  if (!pinned) {
    throw errors.upstream("图床域名没有可用的公网地址");
  }

  const encodedPath = encodeRemotePathSegments(cleaned);
  const endpoint = new URL(`file/${encodedPath}`, `${target.baseUrl}/`);
  const hostname = hostnameOf(target.baseUrl);
  const isHttps = endpoint.protocol === "https:";
  const requester = isHttps ? httpsRequest : httpRequest;
  const { httpAgent, httpsAgent } = getImagebedHttpAgents();
  const maxBytes = options.maxBytes ?? DEFAULT_FETCH_BINARY_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? 20_000;

  return new Promise((resolve, reject) => {
    const req = requester(
      {
        agent: isHttps ? httpsAgent : httpAgent,
        protocol: endpoint.protocol,
        hostname: pinned.address,
        family: pinned.family,
        port: endpoint.port || undefined,
        method: "GET",
        path: endpoint.pathname + endpoint.search,
        ...(isHttps && !isIP(hostname) ? { servername: hostname } : {}),
        headers: {
          Host: endpoint.host,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const contentTypeHeader = response.headers["content-type"];
        const contentType = Array.isArray(contentTypeHeader)
          ? contentTypeHeader[0] ?? ""
          : contentTypeHeader ?? "";

        response.on("data", (chunk: Buffer | string) => {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += bytes.length;
          if (size > maxBytes) {
            req.destroy(new Error("ImgBed binary exceeded maximum size"));
            return;
          }
          chunks.push(bytes);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            contentType,
            buffer: Buffer.concat(chunks),
          }),
        );
      },
    );

    const deadline = setTimeout(
      () => req.destroy(new Error("ImgBed binary request timed out")),
      timeoutMs,
    );
    req.once("close", () => clearTimeout(deadline));
    req.setTimeout(timeoutMs, () =>
      req.destroy(new Error("ImgBed binary request timed out")),
    );
    req.on("error", reject);
    req.end();
  });
}
