import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createPostsService } from "@/server/modules/posts/service";
import {
  parseMarkdownWithFrontmatter,
  serializeMarkdownWithFrontmatter,
} from "./frontmatter";
import { createPortabilityService } from "./service";

describe("Content portability (Markdown & Bookmarks import/export)", () => {
  it("round-trips YAML frontmatter and exports valid tar.gz archive", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const portability = createPortabilityService(db);

      posts.create({
        kind: "post",
        title: "关于 SQLite 的笔记",
        slug: "sqlite-notes",
        summary: "WAL 与 FTS5 实践",
        content: "# SQLite\n\n单进程很可靠。",
        cover: "",
        tags: ["SQLite", "架构"],
        status: "published",
        isPinned: false,
      });

      const exported = portability.exportMarkdownArchive();
      expect(exported.count).toBe(1);
      expect(exported.filename).toMatch(/^folio-markdown-\d{4}-\d{2}-\d{2}\.tar\.gz$/);
      const tarBytes = zlib.gunzipSync(exported.buffer);
      const text = tarBytes.toString("utf8");
      expect(text).toContain("folio-export/posts/sqlite-notes.md");
      expect(text).toContain("关于 SQLite 的笔记");

      const serialized = serializeMarkdownWithFrontmatter(
        {
          title: "导入测试：冒号标题",
          slug: "imported-doc",
          kind: "note",
          status: "published",
          maturity: "evergreen",
          category: "工程",
          tags: ["TypeScript", "Next.js"],
        },
        "正文内容在这里。",
      );
      const parsed = parseMarkdownWithFrontmatter(serialized);
      expect(parsed.meta.title).toBe("导入测试：冒号标题");
      expect(parsed.meta.maturity).toBe("evergreen");
      expect(parsed.meta.tags).toEqual(["TypeScript", "Next.js"]);
      expect(parsed.body).toBe("正文内容在这里。");

      const firstImport = portability.importMarkdown({
        conflictStrategy: "skip",
        files: [{ filename: "imported-doc.md", content: serialized }],
      });
      expect(firstImport.created).toBe(1);
      expect(firstImport.failed).toHaveLength(0);

      const secondSkip = portability.importMarkdown({
        conflictStrategy: "skip",
        files: [{ filename: "imported-doc.md", content: serialized }],
      });
      expect(secondSkip.skipped).toBe(1);

      const thirdOverwrite = portability.importMarkdown({
        conflictStrategy: "overwrite",
        files: [
          {
            filename: "imported-doc.md",
            content: serializeMarkdownWithFrontmatter(
              { title: "覆盖后的标题", slug: "imported-doc", kind: "note", status: "published" },
              "更新后的正文。",
            ),
          },
        ],
      });
      expect(thirdOverwrite.updated).toBe(1);
      expect(posts.getPublicBySlug("imported-doc")?.title).toBe("覆盖后的标题");
    } finally {
      sqlite.close();
    }
  });

  it("exports and imports bookmarks in Netscape HTML and JSON with URL deduplication", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const portability = createPortabilityService(createDb(sqlite));

      const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>开发文档</H3>
  <DL><p>
    <DT><A HREF="https://sqlite.org/" TAGS="db,sqlite">SQLite 官网</A>
    <DD>轻量级嵌入式数据库
    <DT><A HREF="https://nextjs.org/">Next.js</A>
  </DL><p>
</DL><p>`;

      const first = portability.importBookmarks({ format: "auto", content: html });
      expect(first.created).toBe(2);
      expect(first.skipped).toBe(0);

      const dup = portability.importBookmarks({ format: "html", content: html });
      expect(dup.created).toBe(0);
      expect(dup.skipped).toBe(2);

      const exportedHtml = portability.exportBookmarks("html");
      expect(exportedHtml.body).toContain("https://sqlite.org/");
      expect(exportedHtml.body).toContain("开发文档");

      const exportedJson = portability.exportBookmarks("json");
      const jsonObj = JSON.parse(exportedJson.body) as { count: number };
      expect(jsonObj.count).toBe(2);

      // Reject malformed JSON with 400 and filter out unsafe javascript: URLs
      expect(() =>
        portability.importBookmarks({
          format: "json",
          content: "{not valid json",
        }),
      ).toThrow(/JSON/);

      const xssImport = portability.importBookmarks({
        format: "json",
        content: JSON.stringify({
          items: [
            { title: "XSS", url: "javascript:alert(1)", category: "恶" },
            { title: "Valid", url: "https://valid.example.com", category: "好" },
          ],
        }),
      });
      expect(xssImport.created).toBe(1);
      expect(xssImport.failed).toBe(1);
    } finally {
      sqlite.close();
    }
  });
});
