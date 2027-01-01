import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import {
  assertPublicHostAndResolve,
  assertPublicHostSync,
  type PublicHostResolver,
} from "./public-ip";

export interface PinnedHttpRequestOptions {
  url: URL;
  method: "GET" | "HEAD" | "POST" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  body?: Buffer | Uint8Array | string;
  timeoutMs: number;
  maxResponseBytes: number;
  maxErrorBytes?: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  resolveHost?: PublicHostResolver;
  label?: string;
}

export interface PinnedHttpResponse {
  status: number;
  ok: boolean;
  body: Buffer;
}

const DEFAULT_MAX_ERROR_BYTES = 16 * 1024;

function mapSafeNetworkError(err: unknown, label: string): Error {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  if (code === "ECONNREFUSED") {
    return new Error(`${label}拒绝连接`);
  }
  if (code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT") {
    return new Error(`${label}连接超时`);
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return new Error(`无法解析${label}域名`);
  }
  if (
    code.startsWith("ERR_TLS_") ||
    code.startsWith("CERT_") ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT"
  ) {
    return new Error(`${label} TLS 证书校验失败`);
  }
  if (err instanceof Error) {
    const msg = err.message;
    if (
      msg.includes("超时") ||
      msg.includes("取消") ||
      msg.includes("重定向") ||
      msg.includes("公网") ||
      msg.includes("内网") ||
      msg.includes("上限") ||
      msg.includes("解析")
    ) {
      return err;
    }
  }
  return new Error(`${label}网络请求失败`);
}

async function readBoundedFetchBody(
  response: Response,
  maxBytes: number,
  throwOnOverflow: boolean,
  label: string,
): Promise<Buffer> {
  if (maxBytes <= 0 || !response.body) {
    await response.body?.cancel().catch(() => {});
    return Buffer.alloc(0);
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        if (throwOnOverflow) {
          await reader.cancel().catch(() => {});
          throw new Error(`${label}响应超出大小上限`);
        }
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(Buffer.from(value.subarray(0, remaining)));
        }
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(Buffer.from(value));
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

/**
 * Outbound HTTP(S) client with public-IP enforcement, DNS pinning (no TOCTOU
 * rebinding), redirect blocking, strict timeouts, and bounded response reading.
 * Pure Node utility (no `server-only` or `@/` imports) so CLI scripts share it.
 */
export async function sendPinnedHttpRequest(
  options: PinnedHttpRequestOptions,
): Promise<PinnedHttpResponse> {
  const label = options.label ?? "远端服务";
  const maxErrorBytes = options.maxErrorBytes ?? DEFAULT_MAX_ERROR_BYTES;
  const { url, method, timeoutMs, maxResponseBytes, signal } = options;

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`${label}仅支持 HTTP(S) 协议`);
  }

  if (signal?.aborted) {
    throw new Error(`${label}请求已取消`);
  }

  // Test/injected fetcher path: still enforce sync hostname/IP SSRF guard and
  // bounded response reading so unit tests can mock HTTP safely.
  if (options.fetcher && options.fetcher !== fetch) {
    if (!options.resolveHost) {
      assertPublicHostSync(url.hostname, label);
    }
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const combinedSignal = signal
      ? AbortSignal.any([signal, timeoutSignal])
      : timeoutSignal;
    let bodyInit: BodyInit | undefined;
    if (options.body !== undefined) {
      bodyInit =
        typeof options.body === "string"
          ? options.body
          : new Uint8Array(options.body);
    }
    let response: Response;
    try {
      response = await options.fetcher(url.toString(), {
        method,
        headers: options.headers,
        body: bodyInit,
        redirect: "error",
        signal: combinedSignal,
      });
    } catch (err) {
      throw mapSafeNetworkError(err, label);
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`${label}拒绝重定向响应 (HTTP ${response.status})`);
    }
    const ok = response.ok;
    const body = await readBoundedFetchBody(
      response,
      ok ? maxResponseBytes : maxErrorBytes,
      ok,
      label,
    );
    return { status: response.status, ok, body };
  }

  const resolveHost =
    options.resolveHost ??
    ((rawHost: string) => assertPublicHostAndResolve(rawHost, { label }));
  const pinned = await resolveHost(url.hostname);

  const payload =
    options.body === undefined
      ? undefined
      : typeof options.body === "string"
        ? Buffer.from(options.body, "utf8")
        : Buffer.from(options.body);

  const normalizedHeaders: Record<string, string> = {};
  if (options.headers) {
    for (const [k, v] of Object.entries(options.headers)) {
      if (k.toLowerCase() === "host") continue;
      normalizedHeaders[k] = v;
    }
  }
  normalizedHeaders.Host = url.host;
  if (
    payload !== undefined &&
    !Object.keys(normalizedHeaders).some(
      (k) => k.toLowerCase() === "content-length",
    )
  ) {
    normalizedHeaders["content-length"] = String(payload.byteLength);
  }

  return new Promise<PinnedHttpResponse>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener("abort", onAbort);
    };

    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };

    const isHttps = url.protocol === "https:";
    const requester = isHttps ? httpsRequest : httpRequest;

    const req = requester(
      {
        protocol: url.protocol,
        hostname: pinned.address,
        family: pinned.family,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}` || "/",
        method,
        ...(isHttps && !isIP(pinned.host) ? { servername: pinned.host } : {}),
        ...(isHttps ? { minVersion: "TLSv1.2" as const } : {}),
        headers: normalizedHeaders,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.destroy();
          req.destroy();
          done(() =>
            reject(new Error(`${label}拒绝重定向响应 (HTTP ${status})`)),
          );
          return;
        }

        const ok = status >= 200 && status < 300;
        const limit = ok ? maxResponseBytes : maxErrorBytes;
        if (method === "HEAD" || limit <= 0) {
          res.destroy();
          done(() => resolve({ status, ok, body: Buffer.alloc(0) }));
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;

        res.on("data", (chunk: Buffer) => {
          if (settled) return;
          if (total + chunk.length > limit) {
            if (ok) {
              const oversizeErr = new Error(`${label}响应超出大小上限`);
              res.destroy(oversizeErr);
              req.destroy(oversizeErr);
              done(() => reject(oversizeErr));
              return;
            }
            const remaining = limit - total;
            if (remaining > 0) {
              chunks.push(chunk.subarray(0, remaining));
            }
            res.destroy();
            done(() => resolve({ status, ok, body: Buffer.concat(chunks) }));
            return;
          }
          chunks.push(chunk);
          total += chunk.length;
        });

        res.on("end", () => {
          done(() => resolve({ status, ok, body: Buffer.concat(chunks) }));
        });

        res.on("error", (err) => {
          done(() => reject(mapSafeNetworkError(err, label)));
        });
      },
    );

    const onAbort = () => {
      req.destroy(new Error(`${label}请求已取消`));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    timer = setTimeout(() => {
      req.destroy(new Error(`${label}请求超时`));
    }, timeoutMs);

    req.on("error", (err) => {
      done(() => reject(mapSafeNetworkError(err, label)));
    });

    if (payload !== undefined) {
      req.end(payload);
    } else {
      req.end();
    }
  });
}
