import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createPostsService } from "@/server/modules/posts";
import {
  createReactionsService,
  detectDeviceType,
  extractReferrerHost,
} from "./service";

describe("reactions service (deduplicated views & likes)", () => {
  it("deduplicates views per visitor per day and likes idempotently", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const reactions = createReactionsService(db);

      posts.create({
        kind: "post",
        maturity: null,
        title: "Hello Reactions",
        slug: "hello-reactions",
        summary: "",
        content: "Body",
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
      });

      const day1 = new Date("2026-12-05T08:00:00Z");
      const day2 = new Date("2026-12-06T08:00:00Z");

      expect(reactions.recordPostView("hello-reactions", "v1", day1)).toEqual({
        views: 1,
        counted: true,
      });
      expect(reactions.recordPostView("hello-reactions", "v1", day1)).toEqual({
        views: 1,
        counted: false,
      });
      expect(reactions.recordPostView("hello-reactions", "v2", day1)).toEqual({
        views: 2,
        counted: true,
      });
      expect(reactions.recordPostView("hello-reactions", "v1", day2)).toEqual({
        views: 3,
        counted: true,
      });

      expect(reactions.likePost("hello-reactions", "v1")).toEqual({
        likes: 1,
        liked: true,
      });
      expect(reactions.likePost("hello-reactions", "v1")).toEqual({
        likes: 1,
        liked: true,
      });
      expect(reactions.unlikePost("hello-reactions", "v1")).toEqual({
        likes: 0,
        liked: false,
      });
      expect(reactions.unlikePost("hello-reactions", "v1")).toEqual({
        likes: 0,
        liked: false,
      });

      // Site-wide lightweight visit analytics (PV/UV deduplication + referrers + devices)
      expect(reactions.getSiteViewStats(day1)).toEqual({
        totalViews: 0,
        todayViews: 0,
        totalVisitors: 0,
        todayVisitors: 0,
      });
      expect(
        reactions.recordSiteView("/", "v1", day1, {
          referrerHost: "github.com",
          deviceType: "desktop",
        }),
      ).toEqual({
        totalViews: 1,
        todayViews: 1,
        totalVisitors: 1,
        todayVisitors: 1,
        counted: true,
      });
      // Duplicate visit on same path + same day increments hitCount without inflating PV/UV
      expect(reactions.recordSiteView("/", "v1", day1)).toEqual({
        totalViews: 1,
        todayViews: 1,
        totalVisitors: 1,
        todayVisitors: 1,
        counted: false,
      });
      // Different path by same visitor on same day counts PV but not a new UV
      expect(
        reactions.recordSiteView("/posts?page=1", "v1", day1, {
          referrerHost: "github.com",
          deviceType: "desktop",
        }),
      ).toEqual({
        totalViews: 2,
        todayViews: 2,
        totalVisitors: 1,
        todayVisitors: 1,
        counted: true,
      });
      // Second visitor on mobile counts both PV and UV
      expect(
        reactions.recordSiteView("/", "v2", day1, {
          referrerHost: "",
          deviceType: "mobile",
        }),
      ).toEqual({
        totalViews: 3,
        todayViews: 3,
        totalVisitors: 2,
        todayVisitors: 2,
        counted: true,
      });
      // Next day resets todayViews/todayVisitors while keeping cumulative totals
      expect(reactions.recordSiteView("/", "v1", day2)).toEqual({
        totalViews: 4,
        todayViews: 1,
        totalVisitors: 2,
        todayVisitors: 1,
        counted: true,
      });

      const summary = reactions.getAnalyticsSummary(7, day2);
      expect(summary.totalViews).toBe(4);
      expect(summary.totalVisitors).toBe(2);
      expect(summary.rangeViews).toBe(4);
      expect(summary.rangeHits).toBe(5);
      expect(summary.daily).toHaveLength(7);
      expect(summary.topPages[0]?.path).toBe("/");
      expect(summary.topReferrers.some((r) => r.host === "github.com")).toBe(
        true,
      );
      expect(summary.devices.some((d) => d.device === "mobile")).toBe(true);

      expect(detectDeviceType("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)")).toBe(
        "mobile",
      );
      expect(detectDeviceType("Mozilla/5.0 (iPad; CPU OS 18_0)")).toBe(
        "tablet",
      );
      expect(detectDeviceType("Mozilla/5.0 (Macintosh; Intel Mac OS X)")).toBe(
        "desktop",
      );
      expect(
        extractReferrerHost("https://www.github.com/user/repo", "folio.test"),
      ).toBe("github.com");
      expect(
        extractReferrerHost("https://folio.test/posts", "folio.test"),
      ).toBe("");
    } finally {
      sqlite.close();
    }
  });
});
