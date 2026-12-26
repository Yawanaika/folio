import "server-only";
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { asc, desc, eq, inArray, notInArray, and } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { friendFeedItem, friendLink } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { isPublicIp } from "@/server/modules/imagebed/client";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import type {
  CreateFriendInput,
  FriendFeedItemDto,
  FriendFeedSyncSummary,
  FriendHealthCheckSummary,
  FriendLinkDto,
  UpdateFriendInput,
} from "./contracts";
import { parseFriendFeed } from "./feed-parser";

const CHECK_TIMEOUT_MS = 8_000;
const FEED_MAX_BYTES = 512 * 1024;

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
            res.destroy();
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
    }, CHECK_TIMEOUT_MS);

    req.on("error", (err) => done(() => reject(err)));
    req.end();
  });
}

async function fetchSafeFeedBody(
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
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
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

function sendPinnedProbe(
  parsed: URL,
  pinned: { address: string; family: 4 | 6 },
  method: "HEAD" | "GET",
): Promise<number> {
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
        method,
        path: `${parsed.pathname}${parsed.search}` || "/",
        ...(isHttps && !isIP(host) ? { servername: host } : {}),
        headers: {
          Host: parsed.host,
          "user-agent": "Folio-FriendCheck/1.0",
          accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        res.resume();
        done(() => resolve(status));
      },
    );

    const timer = setTimeout(() => {
      req.destroy(new Error("请求超时"));
    }, CHECK_TIMEOUT_MS);

    req.on("error", (err) => done(() => reject(err)));
    req.end();
  });
}

async function probeFriendUrl(
  rawUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; statusCode: number | null; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, statusCode: null, error: "URL 格式无效" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, statusCode: null, error: "不支持的协议" };
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  let pinned: { address: string; family: 4 | 6 };
  if (isIP(host)) {
    if (!isPublicIp(host)) {
      return { ok: false, statusCode: null, error: "禁止探测内网地址" };
    }
    pinned = { address: host, family: isIP(host) as 4 | 6 };
  } else {
    try {
      const resolved = await lookup(host, { all: true, order: "verbatim" });
      if (
        resolved.length === 0 ||
        resolved.some((addr) => !isPublicIp(addr.address))
      ) {
        return { ok: false, statusCode: null, error: "域名解析到非公网地址" };
      }
      const first = resolved[0]!;
      pinned = { address: first.address, family: first.family as 4 | 6 };
    } catch {
      return { ok: false, statusCode: null, error: "DNS 解析失败" };
    }
  }

  const runProbe = async (method: "HEAD" | "GET") => {
    if (fetcher === fetch) {
      return sendPinnedProbe(parsed, pinned, method);
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error("请求超时")),
      CHECK_TIMEOUT_MS,
    );
    try {
      const res = await fetcher(parsed.toString(), {
        method,
        redirect: "manual",
        headers: {
          "user-agent": "Folio-FriendCheck/1.0",
          accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        },
        signal: controller.signal,
      });
      await res.body?.cancel().catch(() => {});
      return res.status;
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let status = await runProbe("HEAD");
    if (status === 405 || status === 403 || status === 501) {
      status = await runProbe("GET");
    }
    const ok = status >= 200 && status < 400;
    return {
      ok,
      statusCode: status,
      error: ok ? "" : `HTTP ${status}`,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: null,
      error: err instanceof Error ? err.message.slice(0, 120) : "连接失败",
    };
  }
}

export function createFriendsService(db: AppDatabase) {
  function toDto(
    row: typeof friendLink.$inferSelect,
    rw = createPublicMediaRewriter(db),
  ): FriendLinkDto {
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      avatar: row.avatar ? rw(row.avatar) : "",
      description: row.description,
      category: row.category,
      rssUrl: row.rssUrl ?? "",
      rssLastSyncedAt: row.rssLastSyncedAt
        ? row.rssLastSyncedAt.toISOString()
        : null,
      rssLastError: row.rssLastError ?? "",
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
      lastStatusCode: row.lastStatusCode ?? null,
      lastCheckOk: row.lastCheckOk ?? null,
      lastCheckError: row.lastCheckError ?? "",
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  return {
    listPublic(): FriendLinkDto[] {
      return getDbCache(db).getOrCompute(
        ["friends", "media"],
        "friends:public",
        () => {
          const rw = createSiteMediaRewriter(db).rewrite;
          return db
            .select()
            .from(friendLink)
            .where(eq(friendLink.isVisible, true))
            .orderBy(asc(friendLink.sortOrder), asc(friendLink.id))
            .all()
            .map((row) => toDto(row, rw));
        },
      );
    },

    listAdmin(): FriendLinkDto[] {
      const rw = createPublicMediaRewriter(db);
      return db
        .select()
        .from(friendLink)
        .orderBy(asc(friendLink.sortOrder), desc(friendLink.createdAt))
        .all()
        .map((row) => toDto(row, rw));
    },

    create(input: CreateFriendInput): FriendLinkDto {
      const now = new Date();
      const created = db
        .insert(friendLink)
        .values({
          name: input.name,
          url: input.url,
          avatar: input.avatar,
          description: input.description,
          category: input.category,
          rssUrl: input.rssUrl ?? "",
          sortOrder: input.sortOrder,
          isVisible: input.isVisible,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("创建友链失败");
      invalidateDbCache(db, ["friends"]);
      return toDto(created);
    },

    update(id: number, input: UpdateFriendInput): FriendLinkDto {
      const existing = db
        .select()
        .from(friendLink)
        .where(eq(friendLink.id, id))
        .get();
      if (!existing) throw errors.notFound("友链不存在");

      const updated = db
        .update(friendLink)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.url !== undefined ? { url: input.url } : {}),
          ...(input.avatar !== undefined ? { avatar: input.avatar } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.rssUrl !== undefined ? { rssUrl: input.rssUrl } : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          ...(input.isVisible !== undefined
            ? { isVisible: input.isVisible }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(friendLink.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("友链不存在");
      invalidateDbCache(db, ["friends"]);
      return toDto(updated);
    },

    delete(id: number): void {
      const res = db.delete(friendLink).where(eq(friendLink.id, id)).run();
      if (res.changes === 0) throw errors.notFound("友链不存在");
      invalidateDbCache(db, ["friends"]);
    },

    async checkAllHealth(
      fetcher: typeof fetch = fetch,
    ): Promise<FriendHealthCheckSummary> {
      const rows = db
        .select()
        .from(friendLink)
        .orderBy(asc(friendLink.sortOrder), asc(friendLink.id))
        .all();

      const CONCURRENCY = 5;
      let cursor = 0;
      let healthy = 0;
      let unhealthy = 0;

      const worker = async () => {
        while (cursor < rows.length) {
          const item = rows[cursor]!;
          cursor += 1;
          const result = await probeFriendUrl(item.url, fetcher);
          if (result.ok) healthy += 1;
          else unhealthy += 1;

          db.update(friendLink)
            .set({
              lastCheckedAt: new Date(),
              lastStatusCode: result.statusCode,
              lastCheckOk: result.ok,
              lastCheckError: result.error,
            })
            .where(eq(friendLink.id, item.id))
            .run();
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, Math.max(1, rows.length)) }, () =>
          worker(),
        ),
      );
      invalidateDbCache(db, ["friends"]);

      return {
        total: rows.length,
        healthy,
        unhealthy,
        items: this.listAdmin(),
      };
    },

    listPublicFeed(limit = 30): FriendFeedItemDto[] {
      const capped = Math.min(60, Math.max(1, limit));
      return getDbCache(db).getOrCompute(
        ["friends", "media"],
        `friends:feed:${capped}`,
        () => {
          const rw = createSiteMediaRewriter(db).rewrite;
          const rows = db
            .select({
              id: friendFeedItem.id,
              friendId: friendFeedItem.friendId,
              friendName: friendLink.name,
              friendUrl: friendLink.url,
              friendAvatar: friendLink.avatar,
              title: friendFeedItem.title,
              url: friendFeedItem.url,
              summary: friendFeedItem.summary,
              publishedAt: friendFeedItem.publishedAt,
            })
            .from(friendFeedItem)
            .innerJoin(friendLink, eq(friendFeedItem.friendId, friendLink.id))
            .where(eq(friendLink.isVisible, true))
            .orderBy(desc(friendFeedItem.publishedAt), desc(friendFeedItem.id))
            .limit(capped)
            .all();

          return rows.map((r) => ({
            id: r.id,
            friendId: r.friendId,
            friendName: r.friendName,
            friendUrl: r.friendUrl,
            friendAvatar: r.friendAvatar ? rw(r.friendAvatar) : "",
            title: r.title,
            url: r.url,
            summary: r.summary,
            publishedAt: r.publishedAt.toISOString(),
          }));
        },
      );
    },

    async syncAllFeeds(
      fetcher: typeof fetch = fetch,
    ): Promise<FriendFeedSyncSummary> {
      const rows = db
        .select()
        .from(friendLink)
        .where(eq(friendLink.isVisible, true))
        .all()
        .filter((f) => f.rssUrl.trim().length > 0);

      let cursor = 0;
      let succeeded = 0;
      let failed = 0;
      let itemsUpserted = 0;
      const CONCURRENCY = 4;

      const worker = async () => {
        while (cursor < rows.length) {
          const friend = rows[cursor]!;
          cursor += 1;
          const res = await fetchSafeFeedBody(friend.rssUrl, fetcher);
          const now = new Date();
          if (!res.ok) {
            failed += 1;
            db.update(friendLink)
              .set({ rssLastSyncedAt: now, rssLastError: res.error })
              .where(eq(friendLink.id, friend.id))
              .run();
            continue;
          }
          const entries = parseFriendFeed(res.body, friend.url, 5);
          succeeded += 1;
          db.transaction(
            (tx) => {
              for (const entry of entries) {
                tx.insert(friendFeedItem)
                  .values({
                    friendId: friend.id,
                    guid: entry.guid,
                    title: entry.title,
                    url: entry.url,
                    summary: entry.summary,
                    publishedAt: entry.publishedAt,
                    fetchedAt: now,
                  })
                  .onConflictDoUpdate({
                    target: [friendFeedItem.friendId, friendFeedItem.guid],
                    set: {
                      title: entry.title,
                      url: entry.url,
                      summary: entry.summary,
                      publishedAt: entry.publishedAt,
                      fetchedAt: now,
                    },
                  })
                  .run();
                itemsUpserted += 1;
              }
              // Keep only newest 8 items per friend to bound DB size
              const keep = tx
                .select({ id: friendFeedItem.id })
                .from(friendFeedItem)
                .where(eq(friendFeedItem.friendId, friend.id))
                .orderBy(desc(friendFeedItem.publishedAt), desc(friendFeedItem.id))
                .limit(8)
                .all()
                .map((r) => r.id);
              if (keep.length > 0) {
                tx.delete(friendFeedItem)
                  .where(
                    and(
                      eq(friendFeedItem.friendId, friend.id),
                      notInArray(friendFeedItem.id, keep),
                    ),
                  )
                  .run();
              } else if (entries.length === 0) {
                const _unused = inArray;
                void _unused;
              }
              tx.update(friendLink)
                .set({ rssLastSyncedAt: now, rssLastError: "" })
                .where(eq(friendLink.id, friend.id))
                .run();
            },
            { behavior: "immediate" },
          );
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, Math.max(1, rows.length)) }, () =>
          worker(),
        ),
      );
      invalidateDbCache(db, ["friends"]);

      return {
        totalFeeds: rows.length,
        succeeded,
        failed,
        itemsUpserted,
      };
    },
  };
}
