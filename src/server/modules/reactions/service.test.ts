import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createPostsService } from "@/server/modules/posts";
import { createReactionsService } from "./service";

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

      // Site-wide pageview tracking (deduplicated per path + visitor + day)
      expect(reactions.getSiteViewStats(day1)).toEqual({
        totalViews: 0,
        todayViews: 0,
      });
      expect(reactions.recordSiteView("/", "v1", day1)).toEqual({
        totalViews: 1,
        todayViews: 1,
        counted: true,
      });
      // Duplicate visit on same path + same day is ignored
      expect(reactions.recordSiteView("/", "v1", day1)).toEqual({
        totalViews: 1,
        todayViews: 1,
        counted: false,
      });
      // Different path by same visitor on same day counts
      expect(reactions.recordSiteView("/posts?page=1", "v1", day1)).toEqual({
        totalViews: 2,
        todayViews: 2,
        counted: true,
      });
      // Same path on next day counts and resets todayViews
      expect(reactions.recordSiteView("/", "v1", day2)).toEqual({
        totalViews: 3,
        todayViews: 1,
        counted: true,
      });
    } finally {
      sqlite.close();
    }
  });
});
