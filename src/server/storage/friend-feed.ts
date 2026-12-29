import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type Database from "better-sqlite3";
import { isPublicIp } from "./public-ip";

export interface ParsedFeedEntry {
  guid: string;
  title: string;
  url: string;
  summary: string;
  publishedAt: Date;
}

export interface FriendFeedSyncSummary {
  totalFeeds: number;
  succeeded: number;
  failed: number;
  itemsUpserted: number;
}

const FEED_TIMEOUT_MS = 8_000;
const FEED_MAX_BYTES = 512 * 1024;
const MAX_STORED_ITEMS_PER_FRIEND = 8;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : "";
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function stripTags(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const re = new RegExp(
    `<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`,
    "i",
  );
  const m = re.exec(block);
  return m?.[1] ? m[1].trim() : "";
}

function normalizeHttpUrl(raw: string, baseUrl: string): string | null {
  const clean = decodeXmlEntities(raw).trim();
  if (!clean) return null;
  try {
    const resolved = new URL(clean, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return null;
    }
    return resolved.toString().slice(0, 2048);
  } catch {
    return null;
  }
}

function parseFeedDate(raw: string, fallback: Date): Date {
  const clean = stripTags(raw);
  if (!clean) return fallback;
  const ts = Date.parse(clean);
  if (Number.isNaN(ts)) return fallback;
  // Guard against wildly future dates (cap to +1 day)
  const maxMs = Date.now() + 24 * 60 * 60 * 1000;
  return new Date(Math.min(ts, maxMs));
}

/**
 * Parses RSS 2.0, Atom 1.0, or JSON Feed 1.1 payloads into normalized entries.
 */
export function parseFriendFeed(
  body: string,
  baseUrl: string,
  maxItems = 5,
): ParsedFeedEntry[] {
  const trimmed = body.trim();
  if (!trimmed) return [];
  const now = new Date();

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        items?: Array<{
          id?: unknown;
          url?: unknown;
          title?: unknown;
          summary?: unknown;
          content_text?: unknown;
          content_html?: unknown;
          date_published?: unknown;
          date_modified?: unknown;
        }>;
      };
      const out: ParsedFeedEntry[] = [];
      for (const item of parsed.items ?? []) {
        if (!item || typeof item !== "object") continue;
        const url =
          typeof item.url === "string"
            ? normalizeHttpUrl(item.url, baseUrl)
            : null;
        if (!url) continue;
        const title =
          typeof item.title === "string"
            ? stripTags(item.title).slice(0, 180)
            : "";
        if (!title) continue;
        const summarySrc =
          typeof item.summary === "string" && item.summary.trim()
            ? item.summary
            : typeof item.content_text === "string" && item.content_text.trim()
              ? item.content_text
              : typeof item.content_html === "string"
                ? item.content_html
                : "";
        const guid =
          typeof item.id === "string" && item.id.trim()
            ? item.id.trim().slice(0, 300)
            : url;
        const rawDate =
          typeof item.date_published === "string"
            ? item.date_published
            : typeof item.date_modified === "string"
              ? item.date_modified
              : "";
        out.push({
          guid,
          title,
          url,
          summary: stripTags(summarySrc).slice(0, 220),
          publishedAt: parseFeedDate(rawDate, now),
        });
        if (out.length >= maxItems) break;
      }
      return out;
    } catch {
      return [];
    }
  }

  const out: ParsedFeedEntry[] = [];
  const rssItems = trimmed.match(/<item\b[\s\S]*?<\/item>/gi);
  if (rssItems && rssItems.length > 0) {
    for (const block of rssItems) {
      const rawLink = extractTag(block, "link");
      const url = normalizeHttpUrl(rawLink, baseUrl);
      if (!url) continue;
      const title = stripTags(extractTag(block, "title")).slice(0, 180);
      if (!title) continue;
      const rawGuid = stripTags(extractTag(block, "guid"));
      const rawDesc =
        extractTag(block, "description") ||
        extractTag(block, "content:encoded");
      const rawDate =
        extractTag(block, "pubDate") ||
        extractTag(block, "dc:date") ||
        extractTag(block, "published");
      out.push({
        guid: (rawGuid || url).slice(0, 300),
        title,
        url,
        summary: stripTags(rawDesc).slice(0, 220),
        publishedAt: parseFeedDate(rawDate, now),
      });
      if (out.length >= maxItems) break;
    }
    return out;
  }

  const atomEntries = trimmed.match(/<entry\b[\s\S]*?<\/entry>/gi);
  if (atomEntries && atomEntries.length > 0) {
    for (const block of atomEntries) {
      const altLinkMatch =
        /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(
          block,
        ) || /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
      const url = altLinkMatch?.[1]
        ? normalizeHttpUrl(altLinkMatch[1], baseUrl)
        : null;
      if (!url) continue;
      const title = stripTags(extractTag(block, "title")).slice(0, 180);
      if (!title) continue;
      const rawId = stripTags(extractTag(block, "id"));
      const rawSummary =
        extractTag(block, "summary") || extractTag(block, "content");
      const rawDate =
        extractTag(block, "published") || extractTag(block, "updated");
      out.push({
        guid: (rawId || url).slice(0, 300),
        title,
        url,
        summary: stripTags(rawSummary).slice(0, 220),
        publishedAt: parseFeedDate(rawDate, now),
      });
      if (out.length >= maxItems) break;
    }
  }

  return out;
}

function fetchPinnedText(
  parsed: URL,
  pinned: { address: string; family: 4 | 6 },
): Promise<{ status: number; body: string }> {
  const isHttps = parsed.protocol === "https:";
  const requester = isHttps ? httpsRequest : httpRequest;
  const host = parsed.hostname.replace(/^\[|\]$/g, "");

  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const req = requester(
      {
        protocol: parsed.protocol,
        hostname: pinned.address,
        family: pinned.family,
        port: parsed.port || undefined,
        method: "GET",
        path: `${parsed.pathname}${parsed.search}` || "/",
        ...(isHttps && !isIP(host) ? { servername: host } : {}),
        headers: {
          Host: parsed.host,
          "user-agent": "Folio-Blogroll/1.0",
          accept:
            "application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml;q=0.9, */*;q=0.5",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes <= FEED_MAX_BYTES) {
            chunks.push(chunk);
          } else {
            const oversizeErr = new Error("RSS 响应超出大小上限");
            res.destroy(oversizeErr);
            req.destroy(oversizeErr);
            done(() => reject(oversizeErr));
          }
        });
        res.on("end", () => {
          done(() =>
            resolve({ status, body: Buffer.concat(chunks).toString("utf8") }),
          );
        });
        res.on("error", (err) => done(() => reject(err)));
      },
    );

    const timer = setTimeout(() => {
      req.destroy(new Error("拉取 RSS 超时"));
    }, FEED_TIMEOUT_MS);

    req.on("error", (err) => done(() => reject(err)));
    req.end();
  });
}

export async function fetchSafeFeedBody(
  rawUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; body: string; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, body: "", error: "RSS 地址无效" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, body: "", error: "不支持的协议" };
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  let pinned: { address: string; family: 4 | 6 };
  if (isIP(host)) {
    if (!isPublicIp(host)) {
      return { ok: false, body: "", error: "禁止拉取内网地址" };
    }
    pinned = { address: host, family: isIP(host) as 4 | 6 };
  } else {
    try {
      const resolved = await lookup(host, { all: true, order: "verbatim" });
      if (
        resolved.length === 0 ||
        resolved.some((addr) => !isPublicIp(addr.address))
      ) {
        return { ok: false, body: "", error: "域名解析到非公网地址" };
      }
      const first = resolved[0]!;
      pinned = { address: first.address, family: first.family as 4 | 6 };
    } catch {
      return { ok: false, body: "", error: "DNS 解析失败" };
    }
  }

  try {
    if (fetcher === fetch) {
      const res = await fetchPinnedText(parsed, pinned);
      if (res.status < 200 || res.status >= 300) {
        return { ok: false, body: "", error: `HTTP ${res.status}` };
      }
      return { ok: true, body: res.body, error: "" };
    }
    const res = await fetcher(parsed.toString(), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, body: "", error: `HTTP ${res.status}` };
    }
    const text = (await res.text()).slice(0, FEED_MAX_BYTES);
    return { ok: true, body: text, error: "" };
  } catch (err) {
    return {
      ok: false,
      body: "",
      error: err instanceof Error ? err.message.slice(0, 120) : "拉取失败",
    };
  }
}

/**
 * Syncs RSS/Atom/JSON feeds for all visible friend links directly against a
 * better-sqlite3 handle. Used by `scripts/sync-friend-feeds.ts` so production
 * containers can run scheduled blogroll sync without Next.js server-only bundles.
 */
export async function syncFriendFeedsSqlite(
  sqlite: Database.Database,
  options?: {
    fetcher?: typeof fetch;
    concurrency?: number;
    maxItemsPerFetch?: number;
  },
): Promise<FriendFeedSyncSummary> {
  const hasTable = sqlite
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'friend_feed_item'",
    )
    .get();
  if (!hasTable) {
    return { totalFeeds: 0, succeeded: 0, failed: 0, itemsUpserted: 0 };
  }

  const friendCols = sqlite
    .prepare(`PRAGMA table_info("friend_link")`)
    .all() as Array<{ name: string }>;
  const hasStatusColumn = friendCols.some((c) => c.name === "status");

  const rows = sqlite
    .prepare(
      `
      SELECT "id", "url", "rss_url" AS "rssUrl"
      FROM "friend_link"
      WHERE "is_visible" = 1${hasStatusColumn ? ` AND "status" = 'approved'` : ""} AND trim("rss_url") != ''
      ORDER BY "sort_order" ASC, "id" ASC
      `,
    )
    .all() as Array<{ id: number; url: string; rssUrl: string }>;

  const fetcher = options?.fetcher ?? fetch;
  const concurrency = Math.max(1, Math.min(8, options?.concurrency ?? 4));
  const maxItemsPerFetch = Math.max(
    1,
    Math.min(MAX_STORED_ITEMS_PER_FRIEND, options?.maxItemsPerFetch ?? 5),
  );

  const updateErrorStmt = sqlite.prepare(
    `UPDATE "friend_link" SET "rss_last_synced_at" = ?, "rss_last_error" = ? WHERE "id" = ?`,
  );
  const upsertItemStmt = sqlite.prepare(
    `
    INSERT INTO "friend_feed_item" ("friend_id", "guid", "title", "url", "summary", "published_at", "fetched_at")
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT("friend_id", "guid") DO UPDATE SET
      "title" = excluded."title",
      "url" = excluded."url",
      "summary" = excluded."summary",
      "published_at" = excluded."published_at",
      "fetched_at" = excluded."fetched_at"
    `,
  );
  const pruneOldItemsStmt = sqlite.prepare(
    `
    DELETE FROM "friend_feed_item"
    WHERE "friend_id" = ?
      AND "id" NOT IN (
        SELECT "id" FROM "friend_feed_item"
        WHERE "friend_id" = ?
        ORDER BY "published_at" DESC, "id" DESC
        LIMIT ?
      )
    `,
  );

  const persistFriendEntries = sqlite.transaction(
    (friendId: number, entries: ParsedFeedEntry[], nowMs: number) => {
      for (const entry of entries) {
        upsertItemStmt.run(
          friendId,
          entry.guid,
          entry.title,
          entry.url,
          entry.summary,
          entry.publishedAt.getTime(),
          nowMs,
        );
      }
      pruneOldItemsStmt.run(friendId, friendId, MAX_STORED_ITEMS_PER_FRIEND);
      updateErrorStmt.run(nowMs, "", friendId);
    },
  );

  let cursor = 0;
  let succeeded = 0;
  let failed = 0;
  let itemsUpserted = 0;

  const worker = async () => {
    while (cursor < rows.length) {
      const friend = rows[cursor]!;
      cursor += 1;
      const res = await fetchSafeFeedBody(friend.rssUrl, fetcher);
      const nowMs = Date.now();
      if (!res.ok) {
        failed += 1;
        updateErrorStmt.run(nowMs, res.error, friend.id);
        continue;
      }
      const entries = parseFriendFeed(res.body, friend.url, maxItemsPerFetch);
      succeeded += 1;
      persistFriendEntries.immediate(friend.id, entries, nowMs);
      itemsUpserted += entries.length;
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, rows.length)) }, () =>
      worker(),
    ),
  );

  return {
    totalFeeds: rows.length,
    succeeded,
    failed,
    itemsUpserted,
  };
}
