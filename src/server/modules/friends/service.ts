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
import { isPublicIp } from "@/server/storage/public-ip";
import {
  fetchSafeFeedBody,
  parseFriendFeed,
} from "@/server/storage/friend-feed";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import {
  applyFriendInput,
  importOpmlInput,
  type ApplyFriendInput,
  type CreateFriendInput,
  type FriendFeedItemDto,
  type FriendFeedSyncSummary,
  type FriendHealthCheckSummary,
  type FriendLinkDto,
  type FriendOpmlImportSummary,
  type ImportOpmlInput,
  type PublicFriendLinkDto,
  type UpdateFriendInput,
} from "./contracts";

function escapeXmlAttr(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function isSafePublicHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    if (isIP(host) && !isPublicIp(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function normalizeFriendKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    return `${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/+$/, "");
  }
}

const CHECK_TIMEOUT_MS = 8_000;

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
        res.destroy();
        req.destroy();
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
      status: row.status ?? "approved",
      applicantEmail: row.applicantEmail ?? "",
      reviewNote: row.reviewNote ?? "",
      lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
      lastStatusCode: row.lastStatusCode ?? null,
      lastCheckOk: row.lastCheckOk ?? null,
      lastCheckError: row.lastCheckError ?? "",
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function toPublicDto(
    row: typeof friendLink.$inferSelect,
    rw = createSiteMediaRewriter(db).rewrite,
  ): PublicFriendLinkDto {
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
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      status: row.status ?? "approved",
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  return {
    listPublic(): PublicFriendLinkDto[] {
      return getDbCache(db).getOrCompute(
        ["friends", "media"],
        "friends:public",
        () => {
          const rw = createSiteMediaRewriter(db).rewrite;
          return db
            .select()
            .from(friendLink)
            .where(
              and(
                eq(friendLink.isVisible, true),
                eq(friendLink.status, "approved"),
              ),
            )
            .orderBy(asc(friendLink.sortOrder), asc(friendLink.id))
            .all()
            .map((row) => toPublicDto(row, rw));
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
          status: "approved",
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("创建友链失败");
      invalidateDbCache(db, ["friends"]);
      return toDto(created);
    },

    submitApplication(rawInput: ApplyFriendInput): FriendLinkDto {
      const input = applyFriendInput.parse(rawInput);
      if (input.honeypot.trim()) {
        throw errors.badRequest("无效提交");
      }
      if (!isSafePublicHttpUrl(input.url)) {
        throw errors.validation("站点 URL 必须为合法的公网 HTTP(S) 地址");
      }
      if (input.avatar && !isSafePublicHttpUrl(input.avatar)) {
        throw errors.validation("头像 URL 必须为合法的公网 HTTP(S) 地址");
      }
      if (input.rssUrl && !isSafePublicHttpUrl(input.rssUrl)) {
        throw errors.validation("RSS 地址必须为合法的公网 HTTP(S) 地址");
      }

      const incomingKey = normalizeFriendKey(input.url);
      const existingAll = db
        .select({ id: friendLink.id, url: friendLink.url, status: friendLink.status })
        .from(friendLink)
        .all();
      const matches = existingAll.filter(
        (row) => normalizeFriendKey(row.url) === incomingKey,
      );
      if (matches.some((row) => row.status === "pending")) {
        throw errors.conflict("该站点已在待审核队列中，请耐心等待站长审核。");
      }
      if (matches.some((row) => row.status === "approved")) {
        throw errors.conflict("该站点已收录在友链名录中，无需重复申请。");
      }

      const now = new Date();
      const created = db
        .insert(friendLink)
        .values({
          name: input.name,
          url: input.url,
          avatar: input.avatar,
          description: input.description,
          category: "友邻",
          rssUrl: input.rssUrl,
          sortOrder: 100,
          isVisible: false,
          status: "pending",
          applicantEmail: input.applicantEmail,
          reviewNote: "",
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("提交友链申请失败");
      invalidateDbCache(db, ["friends"]);
      return toDto(created);
    },

    exportOpml(siteTitle: string, siteUrl: string): string {
      const friends = this.listPublic().filter((f) => f.rssUrl.trim().length > 0);
      const grouped = new Map<string, PublicFriendLinkDto[]>();
      for (const f of friends) {
        const key = f.category || "友邻";
        const list = grouped.get(key) ?? [];
        list.push(f);
        grouped.set(key, list);
      }

      const lines: string[] = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<opml version="2.0">',
        "  <head>",
        `    <title>${escapeXmlAttr(`${siteTitle} · 友链 RSS 订阅合集`)}</title>`,
        `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
        `    <docs>${escapeXmlAttr(`${siteUrl.replace(/\/+$/, "")}/friends`)}</docs>`,
        "  </head>",
        "  <body>",
      ];

      for (const [groupName, list] of grouped.entries()) {
        lines.push(
          `    <outline text="${escapeXmlAttr(groupName)}" title="${escapeXmlAttr(groupName)}">`,
        );
        for (const item of list) {
          lines.push(
            `      <outline type="rss" text="${escapeXmlAttr(item.name)}" title="${escapeXmlAttr(item.name)}" xmlUrl="${escapeXmlAttr(item.rssUrl)}" htmlUrl="${escapeXmlAttr(item.url)}"${item.description ? ` description="${escapeXmlAttr(item.description)}"` : ""} />`,
          );
        }
        lines.push("    </outline>");
      }

      lines.push("  </body>", "</opml>", "");
      return lines.join("\n");
    },

    importOpml(rawInput: ImportOpmlInput): FriendOpmlImportSummary {
      const input = importOpmlInput.parse(rawInput);
      const outlineRegex = /<outline\b([^>]*?)\/?>/gi;
      const attrRegex = /([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

      const parsedEntries: Array<{
        name: string;
        url: string;
        rssUrl: string;
        description: string;
      }> = [];

      let match: RegExpExecArray | null;
      while ((match = outlineRegex.exec(input.xml)) !== null) {
        const attrChunk = match[1] ?? "";
        const attrs = new Map<string, string>();
        let aMatch: RegExpExecArray | null;
        attrRegex.lastIndex = 0;
        while ((aMatch = attrRegex.exec(attrChunk)) !== null) {
          const k = aMatch[1]!.toLowerCase();
          const v = decodeXmlEntities((aMatch[2] ?? aMatch[3] ?? "").trim());
          attrs.set(k, v);
        }

        const xmlUrl = attrs.get("xmlurl") ?? "";
        const htmlUrl = attrs.get("htmlurl") ?? "";
        const rawTarget = htmlUrl || xmlUrl;
        if (!rawTarget) continue;
        const name = (
          attrs.get("title") ||
          attrs.get("text") ||
          rawTarget
        ).slice(0, 80);
        const description = (attrs.get("description") ?? "").slice(0, 400);
        parsedEntries.push({
          name,
          url: htmlUrl || xmlUrl,
          rssUrl: xmlUrl,
          description,
        });
      }

      if (parsedEntries.length === 0) {
        throw errors.validation("未在 OPML 文件中识别到任何有效的 <outline> 订阅项");
      }

      let imported = 0;
      let skipped = 0;
      let failed = 0;
      const now = new Date();

      db.transaction(
        (tx) => {
          const existingKeys = new Set(
            tx
              .select({ url: friendLink.url, rssUrl: friendLink.rssUrl })
              .from(friendLink)
              .all()
              .flatMap((row) => [
                normalizeFriendKey(row.url),
                ...(row.rssUrl ? [normalizeFriendKey(row.rssUrl)] : []),
              ]),
          );

          for (const entry of parsedEntries.slice(0, 300)) {
            if (
              !isSafePublicHttpUrl(entry.url) ||
              (entry.rssUrl && !isSafePublicHttpUrl(entry.rssUrl))
            ) {
              failed += 1;
              continue;
            }
            const urlKey = normalizeFriendKey(entry.url);
            const rssKey = entry.rssUrl ? normalizeFriendKey(entry.rssUrl) : "";
            if (existingKeys.has(urlKey) || (rssKey && existingKeys.has(rssKey))) {
              skipped += 1;
              continue;
            }
            tx.insert(friendLink)
              .values({
                name: entry.name,
                url: entry.url,
                avatar: "",
                description: entry.description,
                category: input.category,
                rssUrl: entry.rssUrl,
                sortOrder: 50,
                isVisible: true,
                status: "approved",
                applicantEmail: "",
                reviewNote: "",
                createdAt: now,
                updatedAt: now,
              })
              .run();
            existingKeys.add(urlKey);
            if (rssKey) existingKeys.add(rssKey);
            imported += 1;
          }
        },
        { behavior: "immediate" },
      );

      if (imported > 0) {
        invalidateDbCache(db, ["friends"]);
      }

      return { imported, skipped, failed };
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
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.reviewNote !== undefined
            ? { reviewNote: input.reviewNote }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(friendLink.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("友链不存在");
      if (
        !updated.rssUrl.trim() ||
        !updated.isVisible ||
        updated.status !== "approved"
      ) {
        db.delete(friendFeedItem)
          .where(eq(friendFeedItem.friendId, id))
          .run();
      }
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
            .where(
              and(
                eq(friendLink.isVisible, true),
                eq(friendLink.status, "approved"),
              ),
            )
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
        .where(
          and(
            eq(friendLink.isVisible, true),
            eq(friendLink.status, "approved"),
          ),
        )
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
