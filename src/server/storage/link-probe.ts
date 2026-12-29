import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { isPublicIp } from "./public-ip";

export interface LinkProbeResult {
  url: string;
  ok: boolean;
  statusCode: number | null;
  error: string;
}

const DEFAULT_TIMEOUT_MS = 8_000;

/**
 * @internal Exposed for unit tests to verify pinned socket behavior on Node 20+.
 * Callers MUST validate SSRF / public IP rules before calling this helper.
 */
export function sendPinnedHttpProbe(
  parsed: URL,
  pinnedAddress: string,
  pinnedFamily: 4 | 6,
  method: "HEAD" | "GET",
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("请求已取消"));
      return;
    }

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

    const isHttps = parsed.protocol === "https:";
    const requester = isHttps ? httpsRequest : httpRequest;
    const bareHost = parsed.hostname.replace(/^\[|\]$/g, "");

    const req = requester(
      {
        protocol: parsed.protocol,
        hostname: pinnedAddress,
        family: pinnedFamily,
        port: parsed.port || undefined,
        path: `${parsed.pathname}${parsed.search}` || "/",
        method,
        ...(isHttps && !isIP(bareHost) ? { servername: bareHost } : {}),
        headers: {
          Host: parsed.host,
          "user-agent": "Folio-LinkCheck/1.0",
          accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        res.destroy();
        req.destroy();
        done(() => resolve({ status }));
      },
    );

    const onAbort = () => {
      req.destroy(new Error("请求已取消"));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => {
      req.destroy(new Error("请求超时"));
    }, timeoutMs);

    req.on("error", (err) => done(() => reject(err)));
    req.end();
  });
}

/**
 * SSRF-safe HTTP(S) external link liveness probe with DNS pinning (no private/loopback IPs,
 * no automatic redirect following into internal networks, HEAD with fallback to GET).
 * Pure Node utility (no `server-only` or `@/` imports) so CLI scripts can reuse it.
 */
export async function probeExternalLink(
  rawUrl: string,
  options: { timeoutMs?: number; fetcher?: typeof fetch; signal?: AbortSignal } = {},
): Promise<LinkProbeResult> {
  if (options.signal?.aborted) {
    return { url: rawUrl, ok: false, statusCode: null, error: "请求已取消" };
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { url: rawUrl, ok: false, statusCode: null, error: "URL 格式无效" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      url: rawUrl,
      ok: false,
      statusCode: null,
      error: "仅支持 HTTP(S) 链接",
    };
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return {
      url: rawUrl,
      ok: false,
      statusCode: null,
      error: "拒绝探测本地或内网域名",
    };
  }

  const buildFetchSignal = () => {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    return options.signal
      ? AbortSignal.any([options.signal, timeoutSignal])
      : timeoutSignal;
  };

  if (options.fetcher) {
    // Test / injected fetcher path (still enforces IP literal SSRF checks)
    if (isIP(host) && !isPublicIp(host)) {
      return {
        url: rawUrl,
        ok: false,
        statusCode: null,
        error: "拒绝探测内网地址",
      };
    }
    try {
      let res = await options.fetcher(parsed.toString(), {
        method: "HEAD",
        redirect: "manual",
        signal: buildFetchSignal(),
      });
      if (res.status === 405 || res.status === 403 || res.status === 501) {
        res = await options.fetcher(parsed.toString(), {
          method: "GET",
          redirect: "manual",
          signal: buildFetchSignal(),
        });
      }
      const ok = res.status >= 200 && res.status < 400;
      return {
        url: rawUrl,
        ok,
        statusCode: res.status,
        error: ok ? "" : `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        url: rawUrl,
        ok: false,
        statusCode: null,
        error: err instanceof Error ? err.message.slice(0, 120) : "网络不可达",
      };
    }
  }

  let pinnedAddress = "";
  let pinnedFamily: 4 | 6 = 4;
  if (isIP(host)) {
    if (!isPublicIp(host)) {
      return {
        url: rawUrl,
        ok: false,
        statusCode: null,
        error: "拒绝探测内网 IP 地址",
      };
    }
    pinnedAddress = host;
    pinnedFamily = isIP(host) === 6 ? 6 : 4;
  } else {
    try {
      const resolved = await lookup(host, { all: true, verbatim: true });
      if (resolved.length === 0) {
        return { url: rawUrl, ok: false, statusCode: null, error: "DNS 解析失败" };
      }
      for (const entry of resolved) {
        if (!isPublicIp(entry.address)) {
          return {
            url: rawUrl,
            ok: false,
            statusCode: null,
            error: "域名解析指向内网地址，已拦截",
          };
        }
      }
      pinnedAddress = resolved[0]!.address;
      pinnedFamily = resolved[0]!.family === 6 ? 6 : 4;
    } catch {
      return { url: rawUrl, ok: false, statusCode: null, error: "DNS 解析失败" };
    }
  }

  try {
    let res = await sendPinnedHttpProbe(
      parsed,
      pinnedAddress,
      pinnedFamily,
      "HEAD",
      timeoutMs,
      options.signal,
    );
    if (res.status === 405 || res.status === 403 || res.status === 501) {
      res = await sendPinnedHttpProbe(
        parsed,
        pinnedAddress,
        pinnedFamily,
        "GET",
        timeoutMs,
        options.signal,
      );
    }
    const ok = res.status >= 200 && res.status < 400;
    return {
      url: rawUrl,
      ok,
      statusCode: res.status,
      error: ok ? "" : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      url: rawUrl,
      ok: false,
      statusCode: null,
      error: err instanceof Error ? err.message.slice(0, 120) : "连接失败",
    };
  }
}

/**
 * Extracts unique external http(s):// URLs from Markdown content while skipping
 * fenced code blocks and inline code spans.
 */
export function extractExternalUrlsFromMarkdown(content: string): string[] {
  const withoutCode = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]+`/g, " ");
  const urls = new Set<string>();
  const re = /https?:\/\/[^\s<>()[\]"'`]+/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(withoutCode)) !== null) {
    const cleaned = m[0].replace(/[.,;:!?)'"]+$/, "");
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        urls.add(parsed.toString());
      }
    } catch {
      // ignore malformed URL
    }
  }
  return [...urls];
}
