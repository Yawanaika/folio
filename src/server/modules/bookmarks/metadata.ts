import "server-only";
import { lookup } from "node:dns/promises";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import {
  createBrotliDecompress,
  createGunzip,
  createInflate,
} from "node:zlib";
import { isPublicIp } from "@/server/modules/imagebed/client";
import type {
  BookmarkMetadataDto,
  CreateBookmarkInput,
  UpdateBookmarkInput,
} from "./contracts";

const PAGE_TIMEOUT_MS = 6_000;
const ICON_PROBE_TIMEOUT_MS = 2_500;
const TOTAL_DEADLINE_MS = 8_500;
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 256 * 1024;
const MAX_RAW_BYTES = 256 * 1024;
const MAX_TITLE_LENGTH = 120;
const MAX_ICON_URL_LENGTH = 2048;

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  middot: "·",
  bull: "•",
  hellip: "…",
  copy: "©",
  reg: "®",
  trade: "™",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  times: "×",
};

export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

export type HostResolver = (hostname: string) => Promise<PinnedAddress[]>;

export interface MetadataHttpRequest {
  method: "GET" | "HEAD";
  url: URL;
  address: PinnedAddress;
  headers: Record<string, string>;
  timeoutMs: number;
  maxBytes: number;
  stopAtHeadEnd?: boolean;
}

export interface MetadataHttpResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export type MetadataRequester = (
  request: MetadataHttpRequest,
) => Promise<MetadataHttpResponse>;

export interface FetchBookmarkMetadataOptions {
  resolver?: HostResolver;
  requester?: MetadataRequester;
}

export function fallbackTitleFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.replace(/^\[|]$/g, "").replace(/^www\./i, "");
    return (host || parsed.host || rawUrl.trim()).slice(0, MAX_TITLE_LENGTH);
  } catch {
    return rawUrl.trim().slice(0, MAX_TITLE_LENGTH);
  }
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, token: string) => {
      if (token.startsWith("#x") || token.startsWith("#X")) {
        const code = Number.parseInt(token.slice(2), 16);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      if (token.startsWith("#")) {
        const code = Number.parseInt(token.slice(1), 10);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      return NAMED_HTML_ENTITIES[token.toLowerCase()] ?? match;
    },
  );
}

function cleanTitle(raw: string): string {
  const decoded = decodeHtmlEntities(raw)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!decoded) return "";
  return decoded.slice(0, MAX_TITLE_LENGTH).trim();
}

function parseTagAttributes(tagText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  // Skip the tag name itself
  const startIdx = tagText.search(/\s/);
  if (startIdx < 0) return attrs;
  const attrSlice = tagText.slice(startIdx);

  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrSlice)) !== null) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    attrs[name] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
}

function parseLargestIconDimension(sizes: string | undefined): number {
  if (!sizes) return 0;
  if (sizes.toLowerCase().includes("any")) return 512;
  let best = 0;
  const regex = /(\d+)\s*x\s*(\d+)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(sizes)) !== null) {
    const w = Number.parseInt(match[1] ?? "0", 10);
    const h = Number.parseInt(match[2] ?? "0", 10);
    const size = Math.max(w, h);
    if (Number.isFinite(size) && size > best) {
      best = size;
    }
  }
  return best;
}

function resolveHttpHref(href: string, baseUrl: string): string | null {
  const trimmed = decodeHtmlEntities(href).trim();
  if (!trimmed) return null;
  if (/^(?:data|javascript|mailto|blob|about):/i.test(trimmed)) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return null;
    }
    if (resolved.username || resolved.password) {
      return null;
    }
    const serialized = resolved.toString();
    if (serialized.length > MAX_ICON_URL_LENGTH) {
      return null;
    }
    return serialized;
  } catch {
    return null;
  }
}

function scoreIconCandidate(
  relTokens: string[],
  type: string,
  sizes: string,
  resolvedUrl: string,
): number {
  const lowerType = type.toLowerCase();
  const pathname = new URL(resolvedUrl).pathname.toLowerCase();
  const isSvg =
    lowerType.includes("svg") ||
    pathname.endsWith(".svg") ||
    sizes.toLowerCase().includes("any");
  const isPngOrWebp =
    lowerType.includes("png") ||
    lowerType.includes("webp") ||
    pathname.endsWith(".png") ||
    pathname.endsWith(".webp");

  const hasIcon = relTokens.includes("icon");
  const hasApple = relTokens.includes("apple-touch-icon");
  const hasApplePre = relTokens.includes("apple-touch-icon-precomposed");
  const hasFluid = relTokens.includes("fluid-icon");
  const hasMask = relTokens.includes("mask-icon");

  let score = 0;
  if (hasIcon && isSvg) {
    score = 100;
  } else if (hasIcon && isPngOrWebp) {
    score = 90;
  } else if (hasApple) {
    score = 85;
  } else if (hasApplePre) {
    score = 82;
  } else if (hasIcon) {
    score = 75;
  } else if (hasFluid) {
    score = 70;
  } else if (hasMask) {
    score = 40;
  } else {
    return 0;
  }

  if (!isSvg) {
    const dim = parseLargestIconDimension(sizes);
    if (dim >= 64 && dim <= 180) {
      score += 10;
    } else if (dim >= 32 && dim <= 192) {
      score += 8;
    } else if (dim > 192) {
      score += 3;
    } else if (dim > 0 && dim < 32) {
      score -= 5;
    }
  }

  return score;
}

function stripHtmlCommentsLinear(html: string): string {
  let result = "";
  let cursor = 0;
  while (cursor < html.length) {
    const start = html.indexOf("<!--", cursor);
    if (start === -1) {
      result += html.slice(cursor);
      break;
    }
    result += html.slice(cursor, start);
    const end = html.indexOf("-->", start + 4);
    if (end === -1) {
      break;
    }
    cursor = end + 3;
  }
  return result;
}

export function extractBookmarkMetadataFromHtml(
  html: string,
  pageUrl: string,
): { title: string; icon: string } {
  const cleaned = stripHtmlCommentsLinear(html);

  // Resolve <base href="..."> if present
  let baseUrl = pageUrl;
  const baseMatch = cleaned.match(/<base\b[^<>]*>/i);
  if (baseMatch) {
    const baseAttrs = parseTagAttributes(baseMatch[0]);
    if (baseAttrs.href) {
      const candidateBase = resolveHttpHref(baseAttrs.href, pageUrl);
      if (candidateBase) {
        baseUrl = candidateBase;
      }
    }
  }

  // 1. Title: prefer <title>, then og:title, twitter:title, og:site_name, application-name
  let title = "";
  const titleMatch = cleaned.match(/<title(?:\s[^<>]*)?>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    title = cleanTitle(titleMatch[1]);
  }

  if (!title) {
    const metaTitles = new Map<string, string>();
    const metaRegex = /<meta\b[^<>]*>/gi;
    let metaMatch: RegExpExecArray | null;
    while ((metaMatch = metaRegex.exec(cleaned)) !== null) {
      const attrs = parseTagAttributes(metaMatch[0]);
      const key = (attrs.property || attrs.name || "").trim().toLowerCase();
      const content = attrs.content ? cleanTitle(attrs.content) : "";
      if (key && content && !metaTitles.has(key)) {
        metaTitles.set(key, content);
      }
    }

    title =
      metaTitles.get("og:title") ||
      metaTitles.get("twitter:title") ||
      metaTitles.get("og:site_name") ||
      metaTitles.get("application-name") ||
      "";
  }

  // 2. Icon: inspect <link rel="..."> tags and pick highest-scoring valid http(s) URL
  let bestIcon = "";
  let bestScore = 0;
  const linkRegex = /<link\b[^<>]*>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(cleaned)) !== null) {
    const attrs = parseTagAttributes(linkMatch[0]);
    const rel = attrs.rel?.trim().toLowerCase();
    const href = attrs.href;
    if (!rel || !href) continue;

    const relTokens = rel.split(/\s+/).filter(Boolean);
    const isIconRel = relTokens.some(
      (token) =>
        token === "icon" ||
        token === "apple-touch-icon" ||
        token === "apple-touch-icon-precomposed" ||
        token === "fluid-icon" ||
        token === "mask-icon",
    );
    if (!isIconRel) continue;

    const resolved = resolveHttpHref(href, baseUrl);
    if (!resolved) continue;

    const score = scoreIconCandidate(
      relTokens,
      attrs.type ?? "",
      attrs.sizes ?? "",
      resolved,
    );
    if (score > bestScore) {
      bestScore = score;
      bestIcon = resolved;
    }
  }

  return { title, icon: bestIcon };
}

function normalizeCharset(raw: string | undefined): string {
  if (!raw) return "utf-8";
  const cleaned = raw
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .toLowerCase();
  if (!cleaned) return "utf-8";
  if (cleaned === "utf8" || cleaned === "utf-8") return "utf-8";
  if (cleaned === "gb2312" || cleaned === "gbk" || cleaned === "gb18030") {
    return "gb18030";
  }
  return cleaned;
}

function detectHtmlCharset(
  buffer: Buffer,
  contentType: string | undefined,
): string {
  if (contentType) {
    const headerMatch = contentType.match(/charset\s*=\s*([^;\s]+)/i);
    if (headerMatch?.[1]) {
      return normalizeCharset(headerMatch[1]);
    }
  }

  const headSample = buffer.subarray(0, 2048).toString("latin1");
  const metaCharset =
    headSample.match(/<meta\b[^>]*charset\s*=\s*["']?([^"'\s/>;]+)/i)?.[1] ??
    headSample.match(
      /<meta\b[^>]*content\s*=\s*["'][^"']*charset\s*=\s*([^"'\s;]+)/i,
    )?.[1];
  return normalizeCharset(metaCharset);
}

export function decodeHtmlBuffer(
  buffer: Buffer,
  contentType?: string,
): string {
  const charset = detectHtmlCharset(buffer, contentType);
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return new TextDecoder("utf-8").decode(buffer);
  }
}

async function defaultResolvePublicHost(
  hostname: string,
): Promise<PinnedAddress[]> {
  const records = await lookup(hostname, { all: true, order: "verbatim" });
  return records.map((r) => ({
    address: r.address,
    family: r.family as 4 | 6,
  }));
}

async function resolveSafePublicTarget(
  url: URL,
  resolver: HostResolver,
): Promise<PinnedAddress | null> {
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;

  const hostname = url.hostname.replace(/^\[|]$/g, "").toLowerCase();
  if (!hostname) return null;

  const ipVersion = isIP(hostname);
  if (ipVersion) {
    if (!isPublicIp(hostname)) return null;
    return { address: hostname, family: ipVersion as 4 | 6 };
  }

  if (
    !hostname.includes(".") ||
    hostname === "localhost" ||
    hostname === "metadata.google.internal" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    return null;
  }

  try {
    const records = await resolver(hostname);
    if (records.length === 0) return null;
    if (records.some((r) => !isPublicIp(r.address))) return null;
    return records[0] ?? null;
  } catch {
    return null;
  }
}

function sendPinnedMetadataRequest(
  request: MetadataHttpRequest,
): Promise<MetadataHttpResponse> {
  const hostname = request.url.hostname.replace(/^\[|]$/g, "").toLowerCase();
  const isHttps = request.url.protocol === "https:";
  const requester = isHttps ? httpsRequest : httpRequest;

  return new Promise((resolve, reject) => {
    let settled = false;
    let deadline: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (deadline) {
        clearTimeout(deadline);
        deadline = null;
      }
    };

    const finish = (response: MetadataHttpResponse) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(response);
    };

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error("Request failed"));
    };

    const req = requester(
      {
        protocol: request.url.protocol,
        hostname: request.address.address,
        family: request.address.family,
        port: request.url.port || undefined,
        method: request.method,
        path: request.url.pathname + request.url.search,
        ...(isHttps && !isIP(hostname) ? { servername: hostname } : {}),
        headers: {
          Host: request.url.host,
          ...request.headers,
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const headers = res.headers;

        if (
          request.method === "HEAD" ||
          (status >= 300 && status < 400 && headers.location)
        ) {
          res.resume();
          finish({ status, headers, body: Buffer.alloc(0) });
          return;
        }

        const encoding = String(headers["content-encoding"] ?? "")
          .trim()
          .toLowerCase();
        const stream =
          encoding === "gzip" || encoding === "x-gzip"
            ? res.pipe(createGunzip())
            : encoding === "deflate"
              ? res.pipe(createInflate())
              : encoding === "br"
                ? res.pipe(createBrotliDecompress())
                : res;

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let headScanTail = "";

        let rawBytes = 0;
        if (stream !== res) {
          res.on("data", (rawChunk: Buffer | string) => {
            rawBytes += Buffer.isBuffer(rawChunk)
              ? rawChunk.length
              : Buffer.byteLength(rawChunk);
            if (rawBytes > MAX_RAW_BYTES && !settled) {
              finish({ status, headers, body: Buffer.concat(chunks) });
              stream.destroy();
              res.destroy();
              req.destroy();
            }
          });
          res.on("error", () => {
            if (!settled) {
              finish({ status, headers, body: Buffer.concat(chunks) });
            }
          });
        }

        stream.on("data", (chunk: Buffer | string) => {
          if (settled) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          const remaining = request.maxBytes - totalBytes;
          if (remaining <= 0) {
            finish({ status, headers, body: Buffer.concat(chunks) });
            stream.destroy();
            res.destroy();
            req.destroy();
            return;
          }

          const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
          chunks.push(slice);
          totalBytes += slice.length;

          if (request.stopAtHeadEnd) {
            const text = (headScanTail + slice.toString("latin1")).toLowerCase();
            if (text.includes("</head>")) {
              finish({ status, headers, body: Buffer.concat(chunks) });
              stream.destroy();
              res.destroy();
              req.destroy();
              return;
            }
            headScanTail = text.slice(-16);
          }

          if (totalBytes >= request.maxBytes) {
            finish({ status, headers, body: Buffer.concat(chunks) });
            stream.destroy();
            res.destroy();
            req.destroy();
          }
        });

        stream.on("end", () => {
          finish({ status, headers, body: Buffer.concat(chunks) });
        });

        stream.on("error", () => {
          if (chunks.length > 0) {
            finish({ status, headers, body: Buffer.concat(chunks) });
          } else {
            fail(new Error("Response stream failed"));
          }
        });
      },
    );

    deadline = setTimeout(() => {
      req.destroy();
      fail(new Error("Metadata request timed out"));
    }, request.timeoutMs);

    req.setTimeout(request.timeoutMs, () => {
      req.destroy();
      fail(new Error("Metadata request timed out"));
    });

    req.on("error", (err) => {
      fail(err);
    });

    req.end();
  });
}

async function fetchWithSafeRedirects(
  initialUrl: URL,
  method: "GET" | "HEAD",
  headers: Record<string, string>,
  deadlineAt: number,
  perHopTimeoutMs: number,
  maxBytes: number,
  stopAtHeadEnd: boolean,
  resolver: HostResolver,
  requester: MetadataRequester,
  initialPinned?: PinnedAddress,
): Promise<{ finalUrl: URL; response: MetadataHttpResponse } | null> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 100) return null;

    const pinned =
      hop === 0 && initialPinned
        ? initialPinned
        : await resolveSafePublicTarget(currentUrl, resolver);
    if (!pinned) return null;

    let response: MetadataHttpResponse;
    try {
      response = await requester({
        method,
        url: currentUrl,
        address: pinned,
        headers,
        timeoutMs: Math.min(perHopTimeoutMs, remainingMs),
        maxBytes,
        stopAtHeadEnd,
      });
    } catch {
      return null;
    }

    const location = response.headers.location;
    if (
      response.status >= 300 &&
      response.status < 400 &&
      typeof location === "string" &&
      location.trim() !== ""
    ) {
      if (hop === MAX_REDIRECTS) return null;
      try {
        currentUrl = new URL(location.trim(), currentUrl);
      } catch {
        return null;
      }
      continue;
    }

    return { finalUrl: currentUrl, response };
  }

  return null;
}

function isLikelyIconResponse(response: MetadataHttpResponse): boolean {
  if (response.status < 200 || response.status >= 300) return false;
  const contentLength = String(response.headers["content-length"] ?? "").trim();
  if (contentLength === "0") return false;

  const contentType = String(response.headers["content-type"] ?? "")
    .toLowerCase()
    .split(";")[0]
    ?.trim();
  if (!contentType) return true;
  return (
    contentType.startsWith("image/") ||
    contentType === "application/octet-stream" ||
    contentType === "binary/octet-stream"
  );
}

async function probeDefaultFavicon(
  originUrl: URL,
  deadlineAt: number,
  resolver: HostResolver,
  requester: MetadataRequester,
): Promise<string> {
  const faviconUrl = new URL("/favicon.ico", originUrl.origin);
  const headers = {
    "User-Agent": DEFAULT_USER_AGENT,
    Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
  };

  const headResult = await fetchWithSafeRedirects(
    faviconUrl,
    "HEAD",
    headers,
    deadlineAt,
    ICON_PROBE_TIMEOUT_MS,
    0,
    false,
    resolver,
    requester,
  );

  if (headResult) {
    if (isLikelyIconResponse(headResult.response)) {
      const finalHref = headResult.finalUrl.toString();
      return finalHref.length <= MAX_ICON_URL_LENGTH ? finalHref : "";
    }
    if (
      headResult.response.status !== 405 &&
      headResult.response.status !== 501
    ) {
      return "";
    }
  }

  // Some servers reject HEAD on static files; try a tiny GET
  const getResult = await fetchWithSafeRedirects(
    faviconUrl,
    "GET",
    headers,
    deadlineAt,
    ICON_PROBE_TIMEOUT_MS,
    1024,
    false,
    resolver,
    requester,
  );
  if (
    getResult &&
    isLikelyIconResponse(getResult.response) &&
    getResult.response.body.length > 0
  ) {
    const finalHref = getResult.finalUrl.toString();
    return finalHref.length <= MAX_ICON_URL_LENGTH ? finalHref : "";
  }
  return "";
}

/**
 * Safely fetches title and favicon metadata for a bookmark URL.
 * Rejects private/local/reserved hosts (SSRF protection) and never throws on
 * upstream failures — callers can always fall back gracefully.
 */
export async function fetchBookmarkMetadata(
  rawUrl: string,
  options: FetchBookmarkMetadataOptions = {},
): Promise<BookmarkMetadataDto> {
  const resolver = options.resolver ?? defaultResolvePublicHost;
  const requester = options.requester ?? sendPinnedMetadataRequest;
  const initialFallback = fallbackTitleFromUrl(rawUrl);

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl.trim());
  } catch {
    return {
      url: rawUrl,
      finalUrl: rawUrl,
      title: "",
      fallbackTitle: initialFallback,
      icon: "",
      fetched: false,
    };
  }

  const initialPinned = await resolveSafePublicTarget(parsedUrl, resolver);
  if (!initialPinned) {
    return {
      url: rawUrl,
      finalUrl: parsedUrl.toString(),
      title: "",
      fallbackTitle: fallbackTitleFromUrl(parsedUrl.toString()),
      icon: "",
      fetched: false,
    };
  }

  const deadlineAt = Date.now() + TOTAL_DEADLINE_MS;
  const pageResult = await fetchWithSafeRedirects(
    parsedUrl,
    "GET",
    {
      "User-Agent": DEFAULT_USER_AGENT,
      Accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      "Accept-Encoding": "gzip, deflate, br",
    },
    deadlineAt,
    PAGE_TIMEOUT_MS,
    MAX_HTML_BYTES,
    true,
    resolver,
    requester,
    initialPinned,
  );

  let title = "";
  let icon = "";
  let finalUrl = parsedUrl;
  let fetched = false;

  if (pageResult) {
    finalUrl = pageResult.finalUrl;
    const { status, headers, body } = pageResult.response;
    const contentType = String(headers["content-type"] ?? "").toLowerCase();
    const isHtmlLike =
      !contentType ||
      contentType.includes("text/html") ||
      contentType.includes("application/xhtml+xml");

    if (status >= 200 && status < 400 && isHtmlLike && body.length > 0) {
      const html = decodeHtmlBuffer(body, contentType);
      const extracted = extractBookmarkMetadataFromHtml(
        html,
        finalUrl.toString(),
      );
      title = extracted.title;
      icon = extracted.icon;
      fetched = Boolean(title || icon);
    }
  }

  if (!icon) {
    const probed = await probeDefaultFavicon(
      finalUrl,
      deadlineAt,
      resolver,
      requester,
    );
    if (probed) {
      icon = probed;
      fetched = true;
    }
  }

  const finalUrlStr = finalUrl.toString();
  return {
    url: rawUrl,
    finalUrl: finalUrlStr,
    title,
    fallbackTitle: fallbackTitleFromUrl(finalUrlStr),
    icon,
    fetched,
  };
}

export async function resolveBookmarkCreateInput(
  input: CreateBookmarkInput,
  options: FetchBookmarkMetadataOptions = {},
): Promise<CreateBookmarkInput> {
  const manualTitle = input.title.trim();
  const manualIcon = input.icon.trim();
  if (manualTitle && manualIcon) {
    return {
      ...input,
      title: manualTitle,
      icon: manualIcon,
    };
  }

  const meta = await fetchBookmarkMetadata(input.url, options);
  return {
    ...input,
    title: manualTitle || meta.title || meta.fallbackTitle,
    icon: manualIcon || meta.icon,
  };
}

export async function resolveBookmarkUpdateInput(
  existing: { url: string; title: string; icon: string },
  input: UpdateBookmarkInput,
  options: FetchBookmarkMetadataOptions = {},
): Promise<UpdateBookmarkInput> {
  const effectiveUrl = input.url ?? existing.url;
  const urlChanged = input.url !== undefined && input.url !== existing.url;
  const needsAutoTitle = input.title !== undefined && input.title.trim() === "";
  const needsAutoIcon =
    input.icon !== undefined && input.icon.trim() === "" && urlChanged;

  if (!needsAutoTitle && !needsAutoIcon) {
    return input;
  }

  const meta = await fetchBookmarkMetadata(effectiveUrl, options);
  return {
    ...input,
    ...(needsAutoTitle ? { title: meta.title || meta.fallbackTitle } : {}),
    ...(needsAutoIcon && meta.icon ? { icon: meta.icon } : {}),
  };
}
