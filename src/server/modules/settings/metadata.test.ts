import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import {
  DEFAULT_PUBLIC_SITE_SETTINGS,
  normalizeTwitterHandle,
  type PublicSiteSettings,
} from "./contracts";
import {
  buildShareMetadata,
  extractPlainExcerpt,
  extractTwitterHandleFromSettings,
  normalizeOgLocale,
  resolveShareImage,
} from "./metadata";
import { createSettingsService } from "./service";

describe("share card settings & metadata builder", () => {
  it("persists and validates share card settings with summary_large_image default", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const settings = createSettingsService(createDb(sqlite));

      const defaults = settings.getPublic();
      expect(defaults.twitterCard).toBe("summary_large_image");
      expect(defaults.ogImage).toBe("");
      expect(defaults.twitterHandle).toBe("");

      settings.upsertMany({
        settings: {
          "site.ogImage": "https://img.example.com/og-cover.png",
          "site.twitterCard": "summary",
          "site.twitterHandle": "https://x.com/folio_dev/",
        },
      });

      const updated = settings.getPublic();
      expect(updated.ogImage).toBe("https://img.example.com/og-cover.png");
      expect(updated.twitterCard).toBe("summary");
      expect(updated.twitterHandle).toBe("@folio_dev");
      expect("site.ogImage" in updated.extra).toBe(false);
      expect("site.twitterCard" in updated.extra).toBe(false);
      expect("site.twitterHandle" in updated.extra).toBe(false);

      expect(() =>
        settings.upsertMany({
          settings: { "site.twitterCard": "invalid_card" },
        }),
      ).toThrow();

      expect(() =>
        settings.upsertMany({
          settings: { "site.ogImage": "javascript:alert(1)" },
        }),
      ).toThrow();

      expect(() =>
        settings.upsertMany({
          settings: { "site.twitterHandle": "not a valid handle!" },
        }),
      ).toThrow();
    } finally {
      sqlite.close();
    }
  });

  it("emits Open Graph and twitter:card summary_large_image with image fallback chain", () => {
    const baseSettings: PublicSiteSettings = {
      ...DEFAULT_PUBLIC_SITE_SETTINGS,
      title: "纸感书房",
      tabTitle: "纸感书房",
      subtitle: "个人博客与数字花园",
      author: "Alice",
      ogImage: "/assets/site-og.png",
      twitterCard: "summary_large_image",
      hero: {
        ...DEFAULT_PUBLIC_SITE_SETTINGS.hero,
        avatar: "https://img.example.com/avatar.png",
        socials: [
          {
            id: "x",
            platform: "x",
            label: "X",
            url: "https://x.com/alice_writes",
            qrImage: "",
            qrNote: "",
            enabled: true,
          },
        ],
      },
    };

    const postMeta = buildShareMetadata(baseSettings, "https://folio.example", {
      title: "第一篇长文",
      description: "关于系统设计的笔记",
      path: "/posts/first-essay",
      image: "https://img.example.com/post-cover.webp",
      type: "article",
      article: {
        publishedTime: "2026-01-01T00:00:00.000Z",
        modifiedTime: "2026-01-02T00:00:00.000Z",
        authors: ["Alice"],
        tags: ["架构", "SQLite"],
        section: "工程",
      },
    });

    expect(postMeta.metadataBase?.toString()).toBe("https://folio.example/");
    expect(postMeta.alternates?.canonical).toBe(
      "https://folio.example/posts/first-essay",
    );
    expect(postMeta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "第一篇长文",
      description: "关于系统设计的笔记",
      site: "@alice_writes",
      creator: "@alice_writes",
      images: ["https://img.example.com/post-cover.webp"],
    });
    expect(postMeta.openGraph).toMatchObject({
      type: "article",
      locale: "zh_CN",
      siteName: "纸感书房",
      url: "https://folio.example/posts/first-essay",
      title: "第一篇长文",
      description: "关于系统设计的笔记",
      images: [
        {
          url: "https://img.example.com/post-cover.webp",
          alt: "第一篇长文",
        },
      ],
    });

    // Without page cover, falls back to site.ogImage resolved to absolute URL
    const homeMeta = buildShareMetadata(baseSettings, "https://folio.example", {
      path: "/",
    });
    expect(homeMeta.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["https://folio.example/assets/site-og.png"],
    });

    // Fallback order: pageImage -> ogImage -> hero.avatar -> favicon
    expect(
      resolveShareImage(
        { ...baseSettings, ogImage: "" },
        "https://folio.example",
      ),
    ).toBe("https://img.example.com/avatar.png");
    expect(
      resolveShareImage(
        {
          ...baseSettings,
          ogImage: "",
          favicon: "/favicon.png",
          hero: { ...baseSettings.hero, avatar: "" },
        },
        "https://folio.example",
      ),
    ).toBe("https://folio.example/favicon.png");
  });

  it("normalizes Twitter handles, OG locales, and markdown excerpts", () => {
    expect(normalizeTwitterHandle("@Jack")).toBe("@Jack");
    expect(normalizeTwitterHandle("https://twitter.com/jack/status/1")).toBe(
      "@jack",
    );
    expect(normalizeTwitterHandle("https://github.com/jack")).toBe("");

    expect(
      extractTwitterHandleFromSettings({
        ...DEFAULT_PUBLIC_SITE_SETTINGS,
        twitterHandle: "@explicit_one",
      }),
    ).toBe("@explicit_one");

    expect(normalizeOgLocale("zh-CN")).toBe("zh_CN");
    expect(normalizeOgLocale("en-us")).toBe("en_US");
    expect(normalizeOgLocale("zh")).toBe("zh_CN");

    const excerpt = extractPlainExcerpt(
      "# 标题\n\n这是一段包含 **加粗**、[链接](https://example.com) 和 [[双向链接|别名]] 的正文。\n\n```ts\nconst x = 1;\n```",
      80,
    );
    expect(excerpt).toBe("标题 这是一段包含 加粗、链接 和 别名 的正文。");
  });
});
