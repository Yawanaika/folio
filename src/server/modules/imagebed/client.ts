import "server-only";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { errors } from "@/server/http/errors";
import {
  normalizeImagebedBaseUrl,
  type ImagebedRuntimeConfig,
} from "./contracts";

const REQUEST_TIMEOUT_MS = 15_000;
const LARGE_UPLOAD_TIMEOUT_MS = 60_000;
const LARGE_UPLOAD_THRESHOLD_BYTES = 2 * 1024 * 1024;
const RESPONSE_MAX_BYTES = 64 * 1024;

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
}

export interface ImagebedHttpResponse {
  status: number;
  body: string;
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

export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    return !IPV4_BLOCKED.some(([network, prefix]) =>
      inIpv4Range(address, network, prefix),
    );
  }
  if (version === 6) {
    const normalized = address.toLowerCase();
    if (
      normalized.startsWith("::ffff:") ||
      !(normalized.startsWith("2") || normalized.startsWith("3"))
    ) {
      return false;
    }
    const secondGroup = Number.parseInt(normalized.split(":")[1] || "0", 16);
    if (normalized.startsWith("2001:") && secondGroup <= 0x01ff) return false;
    if (
      normalized.startsWith("3fff:") ||
      normalized.startsWith("2001:db8:") ||
      normalized.startsWith("2002:")
    ) {
      return false;
    }
    return true;
  }
  return false;
}

function hostnameOf(baseUrl: string): string {
  return new URL(baseUrl).hostname.replace(/^\[|\]$/g, "").toLowerCase();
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

  try {
    const records = await lookup(hostname, { all: true, verbatim: true });
    if (records.length === 0 || records.some((r) => !isPublicIp(r.address))) {
      throw errors.validation("图床地址解析到内网或保留 IP，已拒绝请求");
    }
    return {
      baseUrl: normalized,
      addresses: records.map((r) => ({
        address: r.address,
        family: r.family as 4 | 6,
      })),
    };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === "VALIDATION_ERROR"
    ) {
      throw error;
    }
    throw errors.validation("无法安全解析图床域名");
  }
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

  return new Promise((resolve, reject) => {
    const req = requester(
      {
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
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer | string) => {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += bytes.length;
          if (size > RESPONSE_MAX_BYTES) {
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
      request.body && request.body.length >= LARGE_UPLOAD_THRESHOLD_BYTES
        ? LARGE_UPLOAD_TIMEOUT_MS
        : REQUEST_TIMEOUT_MS;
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
