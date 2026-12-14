import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { animeItem, siteSetting } from "@/server/db/schema";
import { normalizeBangumiUsername } from "./contracts";
import { createAnimeService } from "./service";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeBgmCollectionEntry(opts: {
  subjectId: number;
  subjectType?: number;
  type: number;
  name: string;
  nameCn?: string;
  rate?: number;
  epStatus?: number;
  eps?: number;
  volStatus?: number;
  volumes?: number;
  score?: number;
  rank?: number;
  date?: string;
  comment?: string;
  tags?: string[];
  isPrivate?: boolean;
  updatedAt?: string;
}) {
  const subjectType = opts.subjectType ?? 2;
  return {
    subject_id: opts.subjectId,
    subject_type: subjectType,
    type: opts.type,
    rate: opts.rate ?? 0,
    ep_status: opts.epStatus ?? 0,
    vol_status: opts.volStatus ?? 0,
    comment: opts.comment ?? "",
    tags: opts.tags ?? [],
    private: opts.isPrivate ?? false,
    updated_at: opts.updatedAt ?? "2026-10-01T12:00:00Z",
    subject: {
      id: opts.subjectId,
      type: subjectType,
      name: opts.name,
      name_cn: opts.nameCn ?? "",
      short_summary: `${opts.name} 简介内容`,
      date: opts.date ?? "2024-04-01",
      eps: opts.eps ?? 12,
      volumes: opts.volumes ?? 0,
      score: opts.score ?? 8.2,
      rank: opts.rank ?? 120,
      images: {
        large: `https://lain.bgm.tv/pic/cover/l/${opts.subjectId}.jpg`,
        common: `https://lain.bgm.tv/pic/cover/c/${opts.subjectId}.jpg`,
        medium: `https://lain.bgm.tv/pic/cover/m/${opts.subjectId}.jpg`,
      },
      tags: [
        { name: "原创", count: 500 },
        { name: "治愈", count: 320 },
      ],
    },
  };
}

describe("anime module (Bangumi v0 SQLite sync & /now integration)", () => {
  it("normalizes Bangumi usernames, UIDs, and profile URLs", () => {
    expect(normalizeBangumiUsername("yawanaika")).toBe("yawanaika");
    expect(normalizeBangumiUsername("@yawanaika")).toBe("yawanaika");
    expect(normalizeBangumiUsername("123456")).toBe("123456");
    expect(normalizeBangumiUsername("https://bgm.tv/user/yawanaika/")).toBe(
      "yawanaika",
    );
    expect(
      normalizeBangumiUsername("https://bangumi.tv/user/test_user?tab=anime"),
    ).toBe("test_user");
    expect(normalizeBangumiUsername("https://chii.in/user/998877")).toBe(
      "998877",
    );
    expect(normalizeBangumiUsername("   ")).toBe("");
    expect(normalizeBangumiUsername("bad user/name")).toBe("");
  });

  it("syncs Bangumi anime into SQLite, encrypts token, filters private entries, and preserves editorial annotations", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      const seenHeaders: Array<{ url: string; ua: string | null; auth: string | null }> = [];
      let syncPhase = 1;

      const fetchImpl: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        const headers = new Headers(init?.headers);
        seenHeaders.push({
          url,
          ua: headers.get("user-agent"),
          auth: headers.get("authorization"),
        });

        if (url.endsWith("/v0/users/yawanaika")) {
          return jsonResponse({
            id: 4242,
            username: "yawanaika",
            nickname: "纸感番剧馆",
            sign: "慢慢补番",
            avatar: {
              large: "https://lain.bgm.tv/pic/user/l/000/00/42/4242.jpg",
            },
          });
        }

        const parsed = new URL(url);
        const type = Number(parsed.searchParams.get("type"));

        if (type === 3) {
          // Watching
          return jsonResponse({
            total: 2,
            limit: 50,
            offset: 0,
            data: [
              makeBgmCollectionEntry({
                subjectId: 400602,
                type: 3,
                name: "葬送のフリーレン",
                nameCn: "葬送的芙莉莲",
                rate: 10,
                epStatus: 18,
                eps: 28,
                score: 8.6,
                rank: 25,
                date: "2023-09-29",
                comment: "节奏克制又温柔",
                tags: ["奇幻", "公路片"],
                updatedAt: "2026-11-01T10:00:00Z",
              }),
              makeBgmCollectionEntry({
                subjectId: 500001,
                type: 3,
                name: "Private Anime",
                nameCn: "私密条目",
                epStatus: 3,
                eps: 12,
                isPrivate: true,
                updatedAt: "2026-11-02T10:00:00Z",
              }),
            ],
          });
        }

        if (type === 2) {
          // Watched: in phase 2, subject 10002 is removed by user on Bangumi
          const data =
            syncPhase === 1
              ? [
                  makeBgmCollectionEntry({
                    subjectId: 10001,
                    type: 2,
                    name: "Steins;Gate",
                    nameCn: "命运石之门",
                    rate: 9,
                    epStatus: 24,
                    eps: 24,
                    score: 8.8,
                    rank: 10,
                    date: "2011-04-06",
                    updatedAt: "2026-10-15T10:00:00Z",
                  }),
                  makeBgmCollectionEntry({
                    subjectId: 10002,
                    type: 2,
                    name: "Old Removed",
                    nameCn: "将被移除的条目",
                    rate: 7,
                    epStatus: 12,
                    eps: 12,
                    updatedAt: "2026-10-10T10:00:00Z",
                  }),
                ]
              : [
                  makeBgmCollectionEntry({
                    subjectId: 10001,
                    type: 2,
                    name: "Steins;Gate",
                    nameCn: "命运石之门",
                    rate: 10,
                    epStatus: 24,
                    eps: 24,
                    score: 8.8,
                    rank: 10,
                    date: "2011-04-06",
                    updatedAt: "2026-11-05T10:00:00Z",
                  }),
                ];
          return jsonResponse({ total: data.length, limit: 50, offset: 0, data });
        }

        if (type === 5) {
          // Dropped
          return jsonResponse({
            total: 1,
            limit: 50,
            offset: 0,
            data: [
              makeBgmCollectionEntry({
                subjectId: 20001,
                type: 5,
                name: "Dropped Show",
                nameCn: "弃番示例",
                epStatus: 2,
                eps: 12,
                updatedAt: "2026-09-01T10:00:00Z",
              }),
            ],
          });
        }

        return jsonResponse({ total: 0, limit: 50, offset: 0, data: [] });
      };

      const service = createAnimeService(db, {
        fetchImpl,
        now: () => Date.parse("2026-11-10T00:00:00Z"),
      });

      service.saveConfig({
        username: "https://bgm.tv/user/yawanaika",
        accessToken: "Bearer secret-bangumi-token-123456",
        syncStatuses: ["watching", "watched", "dropped"],
        includePrivate: false,
        showDroppedTab: false,
        showOnNowPage: true,
        nowWatchingLimit: 4,
      });

      // Verify token is stored encrypted and never returned in plaintext
      const secretRow = db
        .select()
        .from(siteSetting)
        .where(eq(siteSetting.key, "private.animeBangumiSecret"))
        .get();
      expect(secretRow).toBeTruthy();
      expect(JSON.stringify(secretRow?.valueJson)).not.toContain(
        "secret-bangumi-token-123456",
      );

      const overview1 = await service.syncNow();
      expect(overview1.tokenConfigured).toBe(true);
      expect(overview1.tokenHint).toContain("••••");
      expect(overview1.syncMeta.status).toBe("ok");
      expect(overview1.syncMeta.profile?.nickname).toBe("纸感番剧馆");
      // Private item 500001 must be excluded
      expect(overview1.items.map((i) => i.subjectId).sort((a, b) => a - b)).toEqual(
        [10001, 10002, 20001, 400602],
      );
      expect(seenHeaders[0]?.ua).toContain("folio-blog/1.0");
      expect(seenHeaders[0]?.auth).toBe("Bearer secret-bangumi-token-123456");

      // Add local annotation to 10001
      const annotated = service.updateItemAnnotation(10001, {
        pinned: true,
        badge: "年度神作",
        customNote: "二刷依旧封神",
        customCoverUrl: "https://example.com/custom-sg.jpg",
      });
      expect(annotated.pinned).toBe(true);
      expect(annotated.effectiveNote).toBe("二刷依旧封神");
      expect(annotated.coverUrl).toBe("https://example.com/custom-sg.jpg");

      // Run second sync: 10001 rate updated to 10, 10002 removed, local annotation preserved!
      syncPhase = 2;
      const overview2 = await service.syncNow();
      expect(overview2.items.map((i) => i.subjectId).sort((a, b) => a - b)).toEqual(
        [10001, 20001, 400602],
      );
      const sg = overview2.items.find((i) => i.subjectId === 10001)!;
      expect(sg.userRate).toBe(10);
      expect(sg.pinned).toBe(true);
      expect(sg.badge).toBe("年度神作");
      expect(sg.customNote).toBe("二刷依旧封神");
      expect(sg.customCoverUrl).toBe("https://example.com/custom-sg.jpg");

      // Public view hides dropped items when showDroppedTab=false
      const pub = await service.getPublicView({ allowSync: false });
      expect(pub.items.map((i) => i.subjectId)).toEqual([10001, 400602]);
      expect(pub.stats.total).toBe(2);
      expect(pub.stats.watching).toBe(1);
      expect(pub.stats.watched).toBe(1);
      expect(pub.stats.dropped).toBe(0);
      expect(pub.stats.totalEpisodesWatched).toBe(42);
      expect(pub.stats.averageUserRate).toBe(10);

      // /now watching snippet returns active watching items
      const nowSnippet = service.getNowWatchingSnippet({ allowSync: false });
      expect(nowSnippet.enabled).toBe(true);
      expect(nowSnippet.totalWatching).toBe(1);
      expect(nowSnippet.items[0]?.subjectId).toBe(400602);
      expect(nowSnippet.items[0]?.epStatus).toBe(18);

      // Clear token
      service.saveConfig({
        ...overview2.config,
        clearAccessToken: true,
      });
      const overviewAfterClear = service.getAdminOverview();
      expect(overviewAfterClear.tokenConfigured).toBe(false);
      expect(overviewAfterClear.tokenHint).toBe("");
    } finally {
      sqlite.close();
    }
  });

  it("preserves previously synced SQLite items when upstream fails and clears on account switch", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      let mode: "ok" | "fail" | "user2" = "ok";
      const fetchImpl: typeof fetch = async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (mode === "fail") {
          return new Response("upstream error", { status: 503 });
        }
        if (mode === "user2") {
          if (url.endsWith("/v0/users/other_user")) {
            return jsonResponse({
              id: 99,
              username: "other_user",
              nickname: "新账号",
              sign: "",
            });
          }
          const type = Number(new URL(url).searchParams.get("type"));
          if (type === 3) {
            return jsonResponse({
              total: 1,
              limit: 50,
              offset: 0,
              data: [
                makeBgmCollectionEntry({
                  subjectId: 90001,
                  type: 3,
                  name: "New Account Anime",
                  nameCn: "新账号番剧",
                  epStatus: 5,
                  eps: 12,
                }),
              ],
            });
          }
          return jsonResponse({ total: 0, limit: 50, offset: 0, data: [] });
        }

        if (url.endsWith("/v0/users/user1")) {
          return jsonResponse({
            id: 1,
            username: "user1",
            nickname: "一号馆",
            sign: "",
          });
        }
        const type = Number(new URL(url).searchParams.get("type"));
        if (type === 3) {
          return jsonResponse({
            total: 1,
            limit: 50,
            offset: 0,
            data: [
              makeBgmCollectionEntry({
                subjectId: 80001,
                type: 3,
                name: "User1 Anime",
                nameCn: "一号番剧",
                epStatus: 6,
                eps: 12,
              }),
            ],
          });
        }
        return jsonResponse({ total: 0, limit: 50, offset: 0, data: [] });
      };

      let clock = Date.parse("2026-11-10T00:00:00Z");
      const service = createAnimeService(db, {
        fetchImpl,
        now: () => clock,
      });

      service.saveConfig({
        username: "user1",
        syncStatuses: ["watching"],
      });
      await service.syncNow();
      expect(db.select().from(animeItem).all()).toHaveLength(1);

      // Upstream fails -> previous items still served on public view, error stored in sync state
      mode = "fail";
      clock += 400 * 60_000;
      await expect(service.syncNow()).rejects.toThrow();

      const pubAfterFail = await service.getPublicView({ allowSync: false });
      expect(pubAfterFail.items).toHaveLength(1);
      expect(pubAfterFail.items[0]?.subjectId).toBe(80001);
      expect(service.getAdminOverview().syncMeta.status).toBe("error");
      expect(service.getAdminOverview().syncMeta.lastError).toContain("503");

      // Switch account -> old user items purged, new user items stored
      mode = "user2";
      service.saveConfig({
        username: "other_user",
        syncStatuses: ["watching"],
      });
      const switched = await service.syncNow();
      expect(switched.items.map((i) => i.subjectId)).toEqual([90001]);
    } finally {
      sqlite.close();
    }
  });

  it("syncs anime (2), books/manga/light novels (1 with volumes), and real-life (6) together and filters /now by nowMediaTypes", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      const fetchImpl: typeof fetch = async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/v0/users/multi")) {
          return jsonResponse({
            id: 777,
            username: "multi",
            nickname: "全能藏馆",
            sign: "动画漫画日剧全收",
          });
        }

        const parsed = new URL(url);
        const subjectType = Number(parsed.searchParams.get("subject_type"));
        const type = Number(parsed.searchParams.get("type"));

        if (subjectType === 2 && type === 3) {
          return jsonResponse({
            total: 1,
            limit: 50,
            offset: 0,
            data: [
              makeBgmCollectionEntry({
                subjectId: 30001,
                subjectType: 2,
                type: 3,
                name: "Anime One",
                nameCn: "在看动画",
                epStatus: 6,
                eps: 12,
                updatedAt: "2026-11-01T10:00:00Z",
              }),
            ],
          });
        }

        if (subjectType === 1 && type === 3) {
          return jsonResponse({
            total: 1,
            limit: 50,
            offset: 0,
            data: [
              makeBgmCollectionEntry({
                subjectId: 30002,
                subjectType: 1,
                type: 3,
                name: "Book One",
                nameCn: "在读轻小说",
                epStatus: 14,
                eps: 0,
                volStatus: 5,
                volumes: 12,
                rate: 9,
                updatedAt: "2026-11-03T10:00:00Z",
              }),
            ],
          });
        }

        if (subjectType === 6 && type === 2) {
          return jsonResponse({
            total: 1,
            limit: 50,
            offset: 0,
            data: [
              makeBgmCollectionEntry({
                subjectId: 30003,
                subjectType: 6,
                type: 2,
                name: "Real Drama",
                nameCn: "看过日剧",
                epStatus: 10,
                eps: 10,
                rate: 8,
                updatedAt: "2026-11-02T10:00:00Z",
              }),
            ],
          });
        }

        return jsonResponse({ total: 0, limit: 50, offset: 0, data: [] });
      };

      const service = createAnimeService(db, {
        fetchImpl,
        now: () => Date.parse("2026-11-10T00:00:00Z"),
      });

      service.saveConfig({
        username: "multi",
        syncMediaTypes: ["anime", "book", "real"],
        defaultMediaType: "anime",
        syncStatuses: ["watching", "watched"],
        showOnNowPage: true,
        nowMediaTypes: ["anime", "book"],
      });

      const overview = await service.syncNow();
      expect(overview.items).toHaveLength(3);

      const bookItem = overview.items.find((i) => i.subjectId === 30002)!;
      expect(bookItem.mediaType).toBe("book");
      expect(bookItem.subjectType).toBe(1);
      expect(bookItem.volStatus).toBe(5);
      expect(bookItem.volumes).toBe(12);

      const realItem = overview.items.find((i) => i.subjectId === 30003)!;
      expect(realItem.mediaType).toBe("real");
      expect(realItem.subjectType).toBe(6);

      const pub = await service.getPublicView({ allowSync: false });
      expect(pub.stats.mediaCounts).toEqual({ anime: 1, book: 1, real: 1 });
      expect(pub.stats.totalVolumesRead).toBe(5);

      // /now configured with ["anime", "book"] includes both watching anime and reading book
      const nowSnippet = service.getNowWatchingSnippet({ allowSync: false });
      expect(nowSnippet.enabled).toBe(true);
      expect(nowSnippet.totalWatching).toBe(2);
      expect(nowSnippet.items.map((i) => i.subjectId)).toEqual([30002, 30001]);

      // Restricting /now back to ["anime"] excludes book
      service.saveConfig({
        ...overview.config,
        nowMediaTypes: ["anime"],
      });
      const animeOnlyNow = service.getNowWatchingSnippet({ allowSync: false });
      expect(animeOnlyNow.items.map((i) => i.subjectId)).toEqual([30001]);
    } finally {
      sqlite.close();
    }
  });
});
