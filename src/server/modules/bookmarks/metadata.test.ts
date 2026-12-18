import { describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createBookmarkInput, updateBookmarkInput } from "./contracts";
import {
  decodeHtmlBuffer,
  extractBookmarkMetadataFromHtml,
  fallbackTitleFromUrl,
  fetchBookmarkMetadata,
  resolveBookmarkCreateInput,
  resolveBookmarkUpdateInput,
  type HostResolver,
  type MetadataRequester,
} from "./metadata";
import { createBookmarksService } from "./service";

const publicResolver: HostResolver = async () => [
  { address: "93.184.216.34", family: 4 },
];

describe("bookmark metadata auto-fetch", () => {
  it("extracts decoded title and highest-priority resolved icon from HTML", () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <!-- <title>Commented Title</title> -->
          <title>  SQLite &amp; FTS5 &#x2014; Docs  </title>
          <link rel="icon" sizes="16x16" href="/tiny.ico" />
          <link rel="mask-icon" href="/safari-pin.svg" />
          <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch.png" />
          <link rel="icon" type="image/svg+xml" href="assets/logo.svg" />
        </head>
        <body></body>
      </html>
    `;

    const result = extractBookmarkMetadataFromHtml(
      html,
      "https://www.sqlite.org/docs/fts5.html",
    );
    expect(result.title).toBe("SQLite & FTS5 — Docs");
    expect(result.icon).toBe("https://www.sqlite.org/docs/assets/logo.svg");
  });

  it("falls back to Open Graph meta tags, respects <base>, and skips data: icons", () => {
    const html = `
      <html>
        <head>
          <base href="https://cdn.example.com/static/" />
          <meta content="Folio &quot;Digital Garden&quot;" property="og:title" />
          <link rel="icon" href="data:image/svg+xml,<svg></svg>" />
          <link rel="shortcut icon" href="//assets.example.com/icon.png" />
        </head>
      </html>
    `;

    const result = extractBookmarkMetadataFromHtml(
      html,
      "https://example.com/post",
    );
    expect(result.title).toBe('Folio "Digital Garden"');
    expect(result.icon).toBe("https://assets.example.com/icon.png");
  });

  it("decodes UTF-8 and GB18030 HTML responses cleanly", () => {
    const utf8Html = Buffer.from("<title>中文书签</title>", "utf8");
    expect(decodeHtmlBuffer(utf8Html, "text/html; charset=utf-8")).toBe(
      "<title>中文书签</title>",
    );

    // "中文" in GBK / GB18030 bytes: D6 D0 CE C4
    const gbkBuf = Buffer.concat([
      Buffer.from('<meta charset="gbk"><title>', "latin1"),
      Buffer.from([0xd6, 0xd0, 0xce, 0xc4]),
      Buffer.from("</title>", "latin1"),
    ]);
    expect(decodeHtmlBuffer(gbkBuf, "text/html")).toContain("<title>中文</title>");
  });

  it("follows safe redirects and probes /favicon.ico when HTML omits link icons", async () => {
    const requester: MetadataRequester = async (req) => {
      if (req.url.toString() === "http://example.com/") {
        return {
          status: 301,
          headers: { location: "https://www.example.com/home" },
          body: Buffer.alloc(0),
        };
      }
      if (req.url.toString() === "https://www.example.com/home") {
        return {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
          body: Buffer.from("<html><head><title>Example Home</title></head></html>"),
        };
      }
      if (
        req.url.toString() === "https://www.example.com/favicon.ico" &&
        req.method === "HEAD"
      ) {
        return { status: 405, headers: {}, body: Buffer.alloc(0) };
      }
      if (
        req.url.toString() === "https://www.example.com/favicon.ico" &&
        req.method === "GET"
      ) {
        return {
          status: 200,
          headers: { "content-type": "image/x-icon" },
          body: Buffer.from([0x00, 0x00, 0x01, 0x00]),
        };
      }
      return { status: 404, headers: {}, body: Buffer.alloc(0) };
    };

    const meta = await fetchBookmarkMetadata("http://example.com/", {
      resolver: publicResolver,
      requester,
    });

    expect(meta).toEqual({
      url: "http://example.com/",
      finalUrl: "https://www.example.com/home",
      title: "Example Home",
      fallbackTitle: "example.com",
      icon: "https://www.example.com/favicon.ico",
      fetched: true,
    });
  });

  it("ignores HTML error pages returned for /favicon.ico", async () => {
    const requester: MetadataRequester = async (req) => {
      if (req.url.pathname === "/favicon.ico") {
        return {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
          body: Buffer.from("<html>Not found</html>"),
        };
      }
      return {
        status: 200,
        headers: { "content-type": "text/html" },
        body: Buffer.from("<html><head><title>No Icon Site</title></head></html>"),
      };
    };

    const meta = await fetchBookmarkMetadata("https://noicon.example.com", {
      resolver: publicResolver,
      requester,
    });

    expect(meta.title).toBe("No Icon Site");
    expect(meta.icon).toBe("");
    expect(meta.fetched).toBe(true);
  });

  it("blocks SSRF targets (private IPs, localhost, and redirects to internal hosts)", async () => {
    const requester = vi.fn<MetadataRequester>(async (req) => {
      if (req.url.hostname === "public.example.com") {
        return {
          status: 302,
          headers: { location: "http://127.0.0.1/admin" },
          body: Buffer.alloc(0),
        };
      }
      throw new Error("Should never request private IP");
    });

    const localMeta = await fetchBookmarkMetadata("http://127.0.0.1:8080/panel", {
      resolver: publicResolver,
      requester,
    });
    expect(localMeta.fetched).toBe(false);
    expect(localMeta.title).toBe("");
    expect(localMeta.fallbackTitle).toBe("127.0.0.1");
    expect(localMeta.icon).toBe("");
    expect(requester).not.toHaveBeenCalled();

    const redirectMeta = await fetchBookmarkMetadata("https://public.example.com", {
      resolver: publicResolver,
      requester,
    });
    expect(redirectMeta.fetched).toBe(false);
    expect(redirectMeta.icon).toBe("");
    expect(
      requester.mock.calls.every(([req]) => req.url.hostname === "public.example.com"),
    ).toBe(true);
  });

  it("fills only blank title/icon fields on create, skips fetch when both provided, and persists fallback", async () => {
    const requester = vi.fn<MetadataRequester>(async () => ({
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: Buffer.from(
        '<html><head><title>Auto Title</title><link rel="icon" href="/icon.png"></head></html>',
      ),
    }));

    // 1. Both blank -> auto-fills both
    const bothAuto = await resolveBookmarkCreateInput(
      createBookmarkInput.parse({ url: "https://docs.example.com/start" }),
      { resolver: publicResolver, requester },
    );
    expect(bothAuto.title).toBe("Auto Title");
    expect(bothAuto.icon).toBe("https://docs.example.com/icon.png");

    // 2. Manual title only -> keeps manual title, auto-fills icon
    const manualTitleOnly = await resolveBookmarkCreateInput(
      createBookmarkInput.parse({
        title: "自定义标题",
        url: "https://docs.example.com/start",
      }),
      { resolver: publicResolver, requester },
    );
    expect(manualTitleOnly.title).toBe("自定义标题");
    expect(manualTitleOnly.icon).toBe("https://docs.example.com/icon.png");

    // 3. Manual icon only -> keeps manual icon, auto-fills title
    const manualIconOnly = await resolveBookmarkCreateInput(
      createBookmarkInput.parse({
        url: "https://docs.example.com/start",
        icon: "https://img.example.com/custom.png",
      }),
      { resolver: publicResolver, requester },
    );
    expect(manualIconOnly.title).toBe("Auto Title");
    expect(manualIconOnly.icon).toBe("https://img.example.com/custom.png");

    // 4. Both manual -> zero outbound requests
    requester.mockClear();
    const bothManual = await resolveBookmarkCreateInput(
      createBookmarkInput.parse({
        title: "手动名称",
        url: "https://docs.example.com/start",
        icon: "https://img.example.com/custom.png",
      }),
      { resolver: publicResolver, requester },
    );
    expect(bothManual.title).toBe("手动名称");
    expect(bothManual.icon).toBe("https://img.example.com/custom.png");
    expect(requester).not.toHaveBeenCalled();

    // 5. Service falls back to hostname when created directly with empty title
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createBookmarksService(createDb(sqlite));
      const created = service.create(
        createBookmarkInput.parse({ url: "https://www.github.com/vercel/next.js" }),
      );
      expect(created.title).toBe("github.com");
      expect(fallbackTitleFromUrl("https://www.github.com/vercel/next.js")).toBe(
        "github.com",
      );
    } finally {
      sqlite.close();
    }
  });

  it("supports bookmark editing with selective metadata auto-fill and intentional icon clearing", async () => {
    const requester = vi.fn<MetadataRequester>(async (req) => {
      if (req.url.hostname === "new.example.com") {
        return {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
          body: Buffer.from(
            '<html><head><title>New Site</title><link rel="icon" href="/new.svg"></head></html>',
          ),
        };
      }
      return {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        body: Buffer.from(
          '<html><head><title>Old Site</title><link rel="icon" href="/old.png"></head></html>',
        ),
      };
    });

    const existing = {
      url: "https://old.example.com",
      title: "Old Manual",
      icon: "https://old.example.com/old.png",
    };

    // 1. Clearing icon on the SAME URL keeps icon empty and does not re-fetch
    const clearedIcon = await resolveBookmarkUpdateInput(
      existing,
      updateBookmarkInput.parse({
        title: "Old Manual",
        url: "https://old.example.com",
        icon: "",
      }),
      { resolver: publicResolver, requester },
    );
    expect(clearedIcon.icon).toBe("");
    expect(requester).not.toHaveBeenCalled();

    // 2. Clearing title on the same URL auto-fetches title without touching manual icon
    const clearedTitle = await resolveBookmarkUpdateInput(
      existing,
      updateBookmarkInput.parse({
        title: "",
        url: "https://old.example.com",
        icon: "https://old.example.com/old.png",
      }),
      { resolver: publicResolver, requester },
    );
    expect(clearedTitle.title).toBe("Old Site");
    expect(clearedTitle.icon).toBe("https://old.example.com/old.png");

    // 3. Changing URL with blank title & icon auto-fetches both for the new URL
    const changedUrl = await resolveBookmarkUpdateInput(
      existing,
      updateBookmarkInput.parse({
        title: "",
        url: "https://new.example.com/docs",
        icon: "",
      }),
      { resolver: publicResolver, requester },
    );
    expect(changedUrl.title).toBe("New Site");
    expect(changedUrl.icon).toBe("https://new.example.com/new.svg");

    // 4. End-to-end DB update persists edited fields cleanly
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createBookmarksService(createDb(sqlite));
      const created = service.create(
        createBookmarkInput.parse({
          title: "初始标题",
          url: "https://old.example.com",
          category: "开发工具",
        }),
      );
      expect(service.getById(created.id).title).toBe("初始标题");

      const updated = service.update(
        created.id,
        updateBookmarkInput.parse({
          title: "更新后的标题",
          url: "https://new.example.com/docs",
          category: "技术文档",
          tags: "Next.js, SQLite",
          icon: "https://new.example.com/new.svg",
          description: "更新后的简介",
          isFeatured: true,
          sortOrder: 5,
          isVisible: false,
        }),
      );
      expect(updated.title).toBe("更新后的标题");
      expect(updated.url).toBe("https://new.example.com/docs");
      expect(updated.category).toBe("技术文档");
      expect(updated.tagList).toEqual(["Next.js", "SQLite"]);
      expect(updated.icon).toBe("https://new.example.com/new.svg");
      expect(updated.description).toBe("更新后的简介");
      expect(updated.isFeatured).toBe(true);
      expect(updated.sortOrder).toBe(5);
      expect(updated.isVisible).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("handles pathological unclosed HTML comments/tags linearly without ReDoS", () => {
    const evilHtml = `${"<!--".repeat(15_000)}${"<link ".repeat(10_000)}<title>Safe</title>`;
    const started = performance.now();
    const result = extractBookmarkMetadataFromHtml(
      evilHtml,
      "https://example.com/",
    );
    const elapsedMs = performance.now() - started;
    expect(elapsedMs).toBeLessThan(500);
    expect(typeof result.title).toBe("string");
  });
});
