import { describe, expect, it } from "vitest";
import { buildStandaloneSignatureSvg } from "@/components/HeroSignatureSvg";
import { generateSignatureFromTitle } from "@/components/signature-engine";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createAlbumsService } from "./albums";
import {
  createExternalLinkInput,
  createExternalLinksService,
} from "./external-links";
import { createFriendsService } from "./friends";
import { createMusicService } from "./music";
import { createProjectInput, createProjectsService } from "./projects";
import {
  createSettingsService,
  DEFAULT_NAV_TABS,
  isLegacyDefaultNavTabs,
  splitSiteNavTabs,
  upsertSettingsInput,
} from "./settings";

describe("albums, friends, music, and nav-tab settings modules", () => {
  it("manages albums/photos with automatic cover & photoCount sync", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createAlbumsService(createDb(sqlite));

      const alb = service.createAlbum({
        title: "Autumn Kyoto",
        slug: "autumn-kyoto",
        description: "Walks in Kyoto",
        cover: "",
        sortOrder: 1,
        isPublic: true,
      });

      const p1 = service.addPhoto({
        albumId: alb.id,
        title: "Kamo River",
        caption: "Dusk reflection",
        url: "https://img.example.com/file/kyoto-1.jpg",
        remotePath: "kyoto-1.jpg",
        width: 1600,
        height: 1067,
        sizeBytes: 240000,
        mime: "image/jpeg",
        location: "Kyoto",
        camera: "GR IIIx",
        takenAt: "2026.11",
        sortOrder: 0,
      });

      const detail = service.getAdminAlbumById(alb.id);
      expect(detail.album.photoCount).toBe(1);
      expect(detail.album.cover).toBe(p1.url);
      expect(service.listPublicPhotos("autumn-kyoto")).toHaveLength(1);

      service.updateAlbum(alb.id, { isPublic: false });
      expect(service.listPublicAlbums()).toEqual([]);
      expect(service.listPublicPhotos()).toEqual([]);

      service.deletePhoto(p1.id);
      expect(service.getAdminAlbumById(alb.id).album.photoCount).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("manages friend links with visibility filtering", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createFriendsService(createDb(sqlite));

      const f1 = service.create({
        name: "Paper Desk",
        url: "https://paper.example.com",
        avatar: "",
        description: "Editorial blog",
        category: "友邻",
        sortOrder: 1,
        isVisible: true,
      });
      service.create({
        name: "Hidden Blog",
        url: "https://hidden.example.com",
        avatar: "",
        description: "",
        category: "友邻",
        sortOrder: 2,
        isVisible: false,
      });

      expect(service.listAdmin()).toHaveLength(2);
      expect(service.listPublic().map((f) => f.id)).toEqual([f1.id]);

      service.delete(f1.id);
      expect(service.listPublic()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("combines custom tracks and NetEase songs according to music config", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createMusicService(createDb(sqlite));

      service.createTrack({
        title: "Nocturne",
        artist: "Study Piano",
        album: "Evening",
        cover: "",
        audioUrl: "https://cdn.example.com/nocturne.mp3",
        durationSeconds: 180,
        sortOrder: 0,
        isVisible: true,
      });

      service.saveConfig({
        mode: "both",
        neteasePlaylistId: "3778678, 19723756, 3778678",
        neteaseSongIds: "",
      });

      expect(service.getConfig().neteasePlaylistId).toBe("3778678,19723756");

      let receivedPlaylistIds: string[] | undefined;
      const playlist = await service.getPlayablePlaylist(async (params) => {
        receivedPlaylistIds = params.playlistIds;
        return {
          songs: [
            {
              id: "netease:1001",
              title: "Cloud Track",
              artist: "Cloud Artist",
              album: "",
              cover: "",
              src: "https://music.example.com/1001.mp3",
              source: "netease",
            },
          ],
          total: 1,
          skipped: 0,
          message: "",
        };
      });

      expect(receivedPlaylistIds).toEqual(["3778678", "19723756"]);
      expect(playlist.songs).toHaveLength(2);
      expect(playlist.songs[0]?.source).toBe("custom");
      expect(playlist.songs[1]?.source).toBe("netease");
      expect(() =>
        service.saveConfig({
          mode: "netease",
          neteasePlaylistId: "3778678，19723756",
          neteaseSongIds: "",
        }),
      ).toThrow();
    } finally {
      sqlite.close();
    }
  });

  it("persists custom browser favicon, tabTitle, and navTabs", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createSettingsService(createDb(sqlite));

      const payload = upsertSettingsInput.parse({
        settings: {
          "site.title": "Folio",
          "site.tabTitle": "我的纸感书房",
          "site.favicon": "https://img.example.com/file/favicon.png",
          "site.navTabs": [
            {
              id: "posts",
              label: "随笔",
              href: "/posts",
              icon: "book",
              enabled: true,
            },
            {
              id: "photos",
              label: "光影",
              href: "/photos",
              icon: "camera",
              enabled: true,
            },
          ],
        },
      });
      service.upsertMany(payload);

      const pub = service.getPublic();
      expect(pub.tabTitle).toBe("我的纸感书房");
      expect(pub.favicon).toBe("https://img.example.com/file/favicon.png");
      expect(pub.navTabs).toHaveLength(2);
      expect(pub.navTabs[0]?.label).toBe("随笔");
      expect(pub.navTabs[0]?.icon).toBe("book");

      service.upsertMany(
        upsertSettingsInput.parse({
          settings: {
            "site.hero": {
              enabled: true,
              kicker: "PERSONAL STUDY · 2026",
              role: "全栈工程师",
              bio: "记录代码与阅读。",
              avatar: "https://img.example.com/file/avatar.png",
              location: "Shanghai",
              status: "写作中",
              email: "hi@example.com",
              tags: "TypeScript, SQLite",
            },
          },
        }),
      );

      const pubWithHero = service.getPublic();
      expect(pubWithHero.hero.enabled).toBe(true);
      expect(pubWithHero.hero.role).toBe("全栈工程师");
      expect(pubWithHero.hero.location).toBe("Shanghai");
      // Legacy hero without explicit socials migrates email & defaults RSS
      expect(
        pubWithHero.hero.socials.find((s) => s.platform === "email")?.url,
      ).toBe("hi@example.com");
      expect(
        pubWithHero.hero.socials.find((s) => s.platform === "rss")?.url,
      ).toBe("/rss.xml");

      // Explicit socials configuration with WeChat QR and custom links
      service.upsertMany(
        upsertSettingsInput.parse({
          settings: {
            "site.hero": {
              enabled: true,
              role: "全栈工程师",
              socials: [
                {
                  id: "x",
                  platform: "x",
                  label: "X",
                  url: "https://x.com/folio_demo",
                  enabled: true,
                },
                {
                  id: "tg",
                  platform: "telegram",
                  label: "TG",
                  url: "https://t.me/folio_demo",
                  enabled: true,
                },
                {
                  id: "wx",
                  platform: "wechat",
                  label: "微信",
                  qrImage: "https://img.example.com/file/wechat-qr.png",
                  qrNote: "微信号：folio_demo",
                  enabled: true,
                },
                {
                  id: "gh",
                  platform: "github",
                  label: "GitHub",
                  url: "https://github.com/folio-demo",
                  enabled: true,
                },
                {
                  id: "mail",
                  platform: "email",
                  label: "邮箱",
                  url: "hi@example.com",
                  enabled: true,
                },
                {
                  id: "rss",
                  platform: "rss",
                  label: "RSS 订阅",
                  url: "/rss.xml",
                  enabled: true,
                },
              ],
            },
          },
        }),
      );

      const pubWithSocials = service.getPublic();
      expect(pubWithSocials.hero.socials).toHaveLength(6);
      expect(
        pubWithSocials.hero.socials.find((s) => s.platform === "wechat")
          ?.qrImage,
      ).toBe("https://img.example.com/file/wechat-qr.png");
      // Default signature config is present and disabled until enabled
      expect(pubWithSocials.hero.signature.enabled).toBe(false);
      expect(pubWithSocials.hero.signature.heightScale).toBe(1.35);

      // Explicit artistic SVG signature config
      service.upsertMany(
        upsertSettingsInput.parse({
          settings: {
            "site.hero": {
              enabled: true,
              signature: {
                enabled: true,
                style: "B",
                accent: "seal",
                strokeWidth: 3.1,
                heightScale: 1.4,
                animate: true,
              },
            },
          },
        }),
      );

      const pubWithSig = service.getPublic();
      expect(pubWithSig.hero.signature).toEqual({
        enabled: true,
        style: "B",
        accent: "seal",
        strokeWidth: 3.1,
        heightScale: 1.4,
        animate: true,
      });

      // Default navigation uses semantic groups:
      // 文章 / 动态 / 项目 / 藏馆(书签·书单·照片墙·音乐·游戏·番剧) / 此刻 + 页脚(留言板·友链·关于)
      const defaultSplit = splitSiteNavTabs(DEFAULT_NAV_TABS);
      expect(
        defaultSplit.headerItems.map((item) =>
          item.kind === "collection" ? `${item.label}(${item.tabs.map((t) => t.label).join(",")})` : item.tab.label,
        ),
      ).toEqual(["文章", "动态", "项目", "藏馆(书签,书单,照片墙,音乐,游戏,番剧)", "此刻"]);
      expect(defaultSplit.footerTabs.map((t) => t.href)).toEqual([
        "/guestbook",
        "/friends",
        "/about",
      ]);
      expect(defaultSplit.searchTab?.href).toBe("/search");

      // Custom explicit groups + fallback inference for legacy tabs without explicit group
      const split = splitSiteNavTabs([
        { id: "posts", label: "文章", href: "/posts", icon: "none", enabled: true },
        { id: "photos", label: "照片墙", href: "/photos", icon: "none", enabled: true },
        { id: "custom-books", label: "书单", href: "/books", icon: "none", enabled: true, group: "collection" },
        { id: "custom-more", label: "说明", href: "/guide", icon: "none", enabled: true },
        { id: "search", label: "搜索", href: "/search", icon: "none", enabled: true },
        { id: "hidden-tab", label: "隐藏", href: "/hidden", icon: "none", enabled: false, group: "primary" },
      ]);
      expect(split.primaryTabs.map((t) => t.href)).toEqual(["/posts"]);
      expect(split.collectionTabs.map((t) => t.href)).toEqual(["/photos", "/books"]);
      expect(split.footerTabs.map((t) => t.href)).toEqual(["/guide"]);
      expect(split.searchTab?.href).toBe("/search");

      // Legacy 13-item default snapshot is detected and upgraded transparently
      expect(
        isLegacyDefaultNavTabs([
          { id: "posts", label: "文章", href: "/posts", icon: "none", enabled: true },
          { id: "notes", label: "花园", href: "/notes", icon: "none", enabled: true },
          { id: "projects", label: "项目", href: "/projects", icon: "none", enabled: true },
          { id: "memos", label: "碎碎念", href: "/memos", icon: "none", enabled: true },
          { id: "bookmarks", label: "书签", href: "/bookmarks", icon: "none", enabled: true },
          { id: "photos", label: "照片墙", href: "/photos", icon: "none", enabled: true },
          { id: "music", label: "音乐", href: "/music", icon: "none", enabled: true },
          { id: "now", label: "此刻", href: "/now", icon: "none", enabled: true },
          { id: "guestbook", label: "留言板", href: "/guestbook", icon: "none", enabled: true },
          { id: "friends", label: "友链", href: "/friends", icon: "none", enabled: true },
          { id: "archive", label: "归档", href: "/archive", icon: "none", enabled: true },
          { id: "search", label: "搜索", href: "/search", icon: "none", enabled: true },
          { id: "about", label: "关于", href: "/about", icon: "none", enabled: true },
        ]),
      ).toBe(true);
      expect(isLegacyDefaultNavTabs(DEFAULT_NAV_TABS)).toBe(false);
      // Previous 11-item default snapshot (before /games, /anime, and /books) upgrades transparently
      expect(
        isLegacyDefaultNavTabs(
          DEFAULT_NAV_TABS.filter(
            (item) =>
              item.id !== "games" && item.id !== "anime" && item.id !== "books",
          ),
        ),
      ).toBe(true);
      // Previous 12-item default snapshot (before /anime and /books) also upgrades transparently
      expect(
        isLegacyDefaultNavTabs(
          DEFAULT_NAV_TABS.filter(
            (item) => item.id !== "anime" && item.id !== "books",
          ),
        ),
      ).toBe(true);
      // Previous 13-item default snapshot (before /books) also upgrades transparently
      expect(
        isLegacyDefaultNavTabs(
          DEFAULT_NAV_TABS.filter((item) => item.id !== "books"),
        ),
      ).toBe(true);

      // Dynamic signature engine reflects live Masthead title & keeps monogram stroke identical to first full stroke
      const ySig = generateSignatureFromTitle("Yawanaika", "A", "dot");
      expect(ySig.viewWidth).toBe(430);
      expect(ySig.monogramStrokes[0]?.d).toBe(ySig.strokes[0]?.d);

      const folioSig = generateSignatureFromTitle("Folio", "B", "seal");
      expect(folioSig.viewWidth).toBeGreaterThan(150);
      expect(folioSig.viewWidth).not.toBe(430);
      expect(folioSig.sealInitial).toBe("F");
      expect(folioSig.monogramStrokes[0]?.d).toBe(folioSig.strokes[0]?.d);

      const cjkSig = generateSignatureFromTitle("纸感书房", "A", "dot");
      expect(cjkSig.fallbackText?.text).toBe("纸感书房");
      expect(cjkSig.monogramFallbackText?.text).toBe("纸");

      const svgCode = buildStandaloneSignatureSvg(
        {
          enabled: true,
          style: "A",
          accent: "dot",
          strokeWidth: 2.8,
          heightScale: 1.35,
          animate: false,
        },
        "Aurora",
        false,
      );
      expect(svgCode).toContain('aria-label="Aurora"');
      expect(svgCode).toContain('stroke="currentColor"');

      // Rejects out-of-range heightScale (> 1.5)
      expect(() =>
        service.upsertMany(
          upsertSettingsInput.parse({
            settings: {
              "site.hero": {
                enabled: true,
                signature: {
                  enabled: true,
                  style: "A",
                  accent: "dot",
                  strokeWidth: 2.8,
                  heightScale: 2.2,
                  animate: true,
                },
              },
            },
          }),
        ),
      ).toThrow();

      // Rejects unsafe social URLs
      expect(() =>
        service.upsertMany(
          upsertSettingsInput.parse({
            settings: {
              "site.hero": {
                enabled: true,
                socials: [
                  {
                    id: "bad",
                    platform: "github",
                    url: "javascript:alert(1)",
                    enabled: true,
                  },
                ],
              },
            },
          }),
        ),
      ).toThrow();
    } finally {
      sqlite.close();
    }
  });

  it("manages external links dropdown config and visible links", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createExternalLinksService(createDb(sqlite));

      expect(service.getMenuConfig()).toEqual({
        enabled: true,
        label: "外链",
        icon: "none",
      });

      service.saveMenuConfig({
        enabled: true,
        label: "传送门",
        icon: "compass",
      });

      const first = service.create(
        createExternalLinkInput.parse({
          title: "GitHub",
          url: "https://github.com/example",
          description: "开源项目与代码仓库",
          icon: "code",
          groupName: "常用",
          openInNewTab: true,
          sortOrder: 1,
          isVisible: true,
        }),
      );
      service.create(
        createExternalLinkInput.parse({
          title: "Hidden Tool",
          url: "https://hidden.example.com",
          isVisible: false,
          sortOrder: 0,
        }),
      );

      const menu = service.getPublicMenu();
      expect(menu.config.label).toBe("传送门");
      expect(menu.config.icon).toBe("compass");
      expect(menu.items.map((item) => item.id)).toEqual([first.id]);

      const updated = service.update(first.id, {
        title: "GitHub 主页",
        openInNewTab: false,
      });
      expect(updated.title).toBe("GitHub 主页");
      expect(updated.openInNewTab).toBe(false);

      expect(() =>
        createExternalLinkInput.parse({
          title: "Bad Scheme",
          url: "javascript:alert(1)",
        }),
      ).toThrow();

      service.delete(first.id);
      expect(service.listPublic()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("manages projects with featured ordering, slug resolution, and visibility filtering", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createProjectsService(createDb(sqlite));

      const p1 = service.create(
        createProjectInput.parse({
          title: "Folio Paper Study",
          tagline: "Minimal editorial blog & digital garden",
          description: "Next.js + SQLite single-process monolith.",
          repoUrl: "https://github.com/example/folio",
          demoUrl: "https://folio.example.com",
          techStack: "TypeScript, Next.js, SQLite",
          status: "active",
          period: "2026",
          isFeatured: true,
          sortOrder: 2,
          isVisible: true,
        }),
      );
      expect(p1.slug).toBe("folio-paper-study");
      expect(p1.techTags).toEqual(["TypeScript", "Next.js", "SQLite"]);

      const p2 = service.create(
        createProjectInput.parse({
          title: "SQLite Backup CLI",
          slug: "sqlite-backup-cli",
          status: "maintaining",
          period: "2025",
          isFeatured: false,
          sortOrder: 1,
          isVisible: true,
        }),
      );

      service.create(
        createProjectInput.parse({
          title: "Hidden Draft Project",
          isVisible: false,
          sortOrder: 0,
        }),
      );

      const pub = service.listPublic();
      expect(pub.map((p) => p.id)).toEqual([p1.id, p2.id]);
      expect(service.listAdmin()).toHaveLength(3);

      expect(() =>
        service.create(
          createProjectInput.parse({
            title: "Duplicate Slug",
            slug: "sqlite-backup-cli",
          }),
        ),
      ).toThrow();

      expect(() =>
        createProjectInput.parse({
          title: "Unsafe Demo",
          demoUrl: "javascript:alert(1)",
        }),
      ).toThrow();

      const updated = service.update(p2.id, {
        status: "archived",
        isFeatured: true,
      });
      expect(updated.status).toBe("archived");
      expect(updated.isFeatured).toBe(true);

      service.delete(p1.id);
      expect(service.listPublic().map((p) => p.id)).toEqual([p2.id]);
    } finally {
      sqlite.close();
    }
  });
});
