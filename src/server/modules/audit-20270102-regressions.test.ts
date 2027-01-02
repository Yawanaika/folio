import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeRouteSlugParam } from "@/lib/route-slug";
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/search-constants";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createCommentsService } from "@/server/modules/comments/service";
import { createMemosService } from "@/server/modules/memos/service";
import { createMemoInput } from "@/server/modules/memos/contracts";
import { createNewsletterService } from "@/server/modules/newsletter/service";
import { createPortabilityService } from "@/server/modules/portability/service";
import {
  createPostInput,
  postSlugSchema,
} from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";
import { createReactionsService } from "@/server/modules/reactions/service";
import { createRedirectsService } from "@/server/modules/redirects/service";
import { createRedirectInput } from "@/server/modules/redirects/contracts";
import { searchQuerySchema } from "@/server/modules/search/contracts";
import { createSearchService } from "@/server/modules/search/service";
import { createTagInput } from "@/server/modules/taxonomy/contracts";
import { createTaxonomyService } from "@/server/modules/taxonomy/service";
import { extractInternalLinks } from "@/server/storage/internal-links";
import { reconcileDatabase } from "@/server/storage/reconcile-core";

const connections: ReturnType<typeof openDatabase>[] = [];
const tempDirs: string[] = [];

afterEach(() => {
  for (const conn of connections.splice(0)) {
    if (conn.open) conn.close();
  }
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function setup() {
  const sqlite = openDatabase(":memory:");
  connections.push(sqlite);
  runMigrations(sqlite);
  const db = createDb(sqlite);
  const posts = createPostsService(db);
  const add = (slug: string, fields: Record<string, unknown> = {}) =>
    posts.create(
      createPostInput.parse({
        title: slug || "Untitled",
        slug,
        status: "published",
        ...fields,
      }),
    );
  return {
    db,
    sqlite,
    posts,
    add,
    memos: createMemosService(db),
    port: createPortabilityService(db),
    redirects: createRedirectsService(db),
    taxonomy: createTaxonomyService(db),
    comments: createCommentsService(db),
    newsletter: createNewsletterService(db),
    reactions: createReactionsService(db),
    search: createSearchService(sqlite),
  };
}

function readTarEntriesWithPax(tar: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let nextPaxPath: string | null = null;

  for (let offset = 0; offset + 512 <= tar.length && tar[offset] !== 0; ) {
    const read = (start: number, length: number) =>
      tar
        .toString("utf8", offset + start, offset + start + length)
        .split("\0")[0]!;
    const typeFlag = tar.toString("ascii", offset + 156, offset + 157);
    const size = parseInt(read(124, 12).trim() || "0", 8);
    const dataStart = offset + 512;
    const dataBuf = tar.subarray(dataStart, dataStart + size);

    if (typeFlag === "x") {
      const paxText = dataBuf.toString("utf8");
      const match = /\d+ path=([^\n]+)\n/.exec(paxText);
      if (match?.[1]) nextPaxPath = match[1];
    } else if (typeFlag === "0" || typeFlag === "\0") {
      const ustarPrefix = read(345, 155);
      const ustarName = read(0, 100);
      const resolvedPath =
        nextPaxPath ?? (ustarPrefix ? `${ustarPrefix}/${ustarName}` : ustarName);
      files.set(resolvedPath, dataBuf.toString("utf8"));
      nextPaxPath = null;
    }

    offset = dataStart + 512 * Math.ceil(size / 512);
  }
  return files;
}

describe("Folio 2027-01-02 Audit Regressions (A1-A17, B2/B4, Perf 1-5)", () => {
  it("A1 + Perf5: exports long colliding slugs via PAX tar.gz, extracts cleanly via tar, streams, and round-trips", async () => {
    const { port, add } = setup();
    const stem = "a".repeat(97);
    const slugX = `${stem}x`;
    const slugY = `${stem}y`;
    add(slugX, { title: "文章 X", content: "正文 X 专属内容" });
    add(slugY, { title: "文章 Y", content: "正文 Y 专属内容" });

    const exported = port.exportMarkdownArchive();
    expect(exported.count).toBe(2);

    const parsed = readTarEntriesWithPax(zlib.gunzipSync(exported.buffer));
    expect(parsed.size).toBe(2);
    expect(parsed.get(`folio-export/posts/${slugX}.md`)).toContain("正文 X 专属内容");
    expect(parsed.get(`folio-export/posts/${slugY}.md`)).toContain("正文 Y 专属内容");

    // Verify async streaming export produces equivalent archive entries
    const streamed = port.exportMarkdownArchiveStream();
    const streamChunks: Buffer[] = [];
    for await (const chunk of streamed.stream) {
      streamChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const streamedParsed = readTarEntriesWithPax(
      zlib.gunzipSync(Buffer.concat(streamChunks)),
    );
    expect([...streamedParsed.keys()].sort()).toEqual([...parsed.keys()].sort());

    // Extract with system tar and round-trip re-import into a fresh database
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "folio-a1-tar-"));
    tempDirs.push(tmp);
    const archivePath = path.join(tmp, "export.tar.gz");
    const extractDir = path.join(tmp, "out");
    fs.mkdirSync(extractDir);
    fs.writeFileSync(archivePath, exported.buffer);

    execFileSync("tar", ["-xzf", archivePath, "-C", extractDir]);
    const fileX = path.join(extractDir, "folio-export/posts", `${slugX}.md`);
    const fileY = path.join(extractDir, "folio-export/posts", `${slugY}.md`);
    expect(fs.existsSync(fileX)).toBe(true);
    expect(fs.existsSync(fileY)).toBe(true);

    const fresh = setup();
    const reimport = fresh.port.importMarkdown({
      conflictStrategy: "overwrite",
      files: [
        { filename: `posts/${slugX}.md`, content: fs.readFileSync(fileX, "utf8") },
        { filename: `posts/${slugY}.md`, content: fs.readFileSync(fileY, "utf8") },
      ],
    });
    expect(reimport).toEqual({ created: 2, updated: 0, skipped: 0, failed: [] });
    expect(fresh.posts.getPublicBySlug(slugX)?.content).toContain("正文 X 专属内容");
    expect(fresh.posts.getPublicBySlug(slugY)?.content).toContain("正文 Y 专属内容");
  });

  it("A2: preserves explicit 160-char slugs without truncation collision and flags invalid/duplicate batch slugs", () => {
    const { port, posts, add } = setup();
    const stem = "a".repeat(100);
    const original = add(stem, { title: "保留原稿", content: "原始正文" });

    const res = port.importMarkdown({
      conflictStrategy: "overwrite",
      files: [
        {
          filename: "incoming.md",
          content: `---\ntitle: 新文章\nslug: ${stem}x\n---\n新内容`,
        },
      ],
    });
    expect([posts.getAdminById(original.id).title, res.created, res.updated]).toEqual([
      "保留原稿",
      1,
      0,
    ]);
    expect(posts.listAdmin({ page: 1, size: 10 }).items.some((p) => p.slug === `${stem}x`)).toBe(true);

    // Invalid explicit slug and intra-batch duplicates must fail before writing
    const invalidAndDup = port.importMarkdown({
      conflictStrategy: "overwrite",
      files: [
        { filename: "bad.md", content: "---\ntitle: Bad\nslug: INVALID_SLUG\n---\nbody" },
        { filename: "dup1.md", content: "---\ntitle: D1\nslug: same-slug\n---\nbody 1" },
        { filename: "dup2.md", content: "---\ntitle: D2\nslug: same-slug\n---\nbody 2" },
      ],
    });
    expect(invalidAndDup.created).toBe(0);
    expect(invalidAndDup.updated).toBe(0);
    expect(invalidAndDup.failed).toHaveLength(3);
  });

  it("A3 & A4: accounts for all >1000 bookmarks and deduplicates host/port case-insensitively while preserving path case", () => {
    const { port } = setup();
    const many = Array.from({ length: 1001 }, (_, i) => ({
      title: `B${i}`,
      url: `https://example.org/item/${i}`,
    }));
    const r1 = port.importBookmarks({
      format: "json",
      content: JSON.stringify(many),
    });
    expect(r1).toEqual({ created: 1001, skipped: 0, failed: 0 });
    expect(r1.created + r1.skipped + r1.failed).toBe(many.length);

    const caseUrls = [
      { url: "https://case.example.org/Ab" },
      { url: "https://case.example.org/ab" },
      { url: "https://CASE.example.org:443/ab" },
    ];
    expect(
      port.importBookmarks({ format: "json", content: JSON.stringify(caseUrls) }),
    ).toEqual({ created: 2, skipped: 1, failed: 0 });
  });

  it("A5 + Perf1 + A9: indexes memo tags in SQL for feeds/lists/counts and separates manual vs inline #tags", () => {
    const { sqlite, memos } = setup();
    const insert = sqlite.prepare(
      "INSERT INTO memo(content,tags,created_at,updated_at) VALUES (?, ?, ?, ?)",
    );
    insert.run("旧动态 #读书", "读书", 1, 1);
    for (let i = 2; i <= 501; i += 1) {
      insert.run("新动态", "", i, i);
    }

    const page = memos.listPublic({ tag: "读书" });
    expect(page.total).toBe(1);
    expect(memos.listPublicForFeeds(50, "读书").map((m) => m.id)).toEqual([
      page.items[0]!.id,
    ]);
    expect(page.tags).toEqual([{ name: "读书", count: 1 }]);

    // A9: editing content to remove inline #北京 while sending back manual m.tags removes 北京 cleanly
    const created = memos.create(
      createMemoInput.parse({ content: "日记 #北京", tags: "旅行" }),
    );
    expect(created.tags).toBe("旅行");
    expect(created.tagList).toEqual(["旅行", "北京"]);

    const updated = memos.update(created.id, {
      content: "日记",
      tags: created.tags,
    });
    expect(updated.tagList).toEqual(["旅行"]);
    expect(memos.listPublic({ tag: "北京" }).total).toBe(0);
    expect(memos.listPublic({ tag: "旅行" }).total).toBe(1);
  });

  it("A6 & A7: resolves spaced [[ target |label]] backlinks via post_link_target and ignores external URLs", () => {
    const { posts, add } = setup();
    const content = "见 [[ target |目标]] 与 [站外](https://external.example.org/posts/ext-target)";
    expect(extractInternalLinks(content)).toEqual(["target"]);

    const source = add("source", { content });
    add("ext-target");
    const target = add("target");

    expect(posts.getPublicBySlug("target")?.backlinks.map((x) => x.id)).toEqual([
      source.id,
    ]);
    expect(posts.getPublicBySlug("ext-target")?.backlinks).toEqual([]);

    // Renaming target updates backlinks cleanly via post_link_target
    posts.update(target.id, { slug: "target-renamed" });
    expect(posts.getPublicBySlug("target-renamed")?.backlinks).toEqual([]);
    const another = add("target");
    expect(posts.getPublicBySlug("target")?.backlinks.map((x) => x.id)).toEqual([
      source.id,
    ]);
    expect(another.slug).toBe("target");
  });

  it("A8 & A12: restores 81-char tag slugs and rejects over-limit imported fields before touching DB", () => {
    const { taxonomy, posts, port, add } = setup();
    taxonomy.createTag(createTagInput.parse({ name: "专题", slug: "a".repeat(81) }));
    const article = add("chapter", { tags: ["专题"] });
    const revision = posts.listRevisions(article.id)[0]!;
    posts.update(article.id, { title: "改稿" });
    expect(posts.restoreRevision(article.id, revision.id).title).toBe("chapter");

    // A12: 2001-char summary fails validation before creating orphan categories
    const importRes = port.importMarkdown({
      conflictStrategy: "skip",
      files: [
        {
          filename: "too-long-summary.md",
          content: `---\ntitle: 导入\ncategory: 孤儿分类\nsummary: ${"文".repeat(2001)}\n---\n正文`,
        },
      ],
    });
    expect(importRes.created).toBe(0);
    expect(importRes.failed).toHaveLength(1);
    expect(taxonomy.listCategories().some((c) => c.name === "孤儿分类")).toBe(false);
  });

  it("A10: blocks reserved standalone page slugs, allows about, and preserves manual redirects", () => {
    const { sqlite, posts, redirects, add } = setup();

    expect(() => add("posts", { kind: "page" })).toThrow(/保留|冲突/);
    expect(add("about", { kind: "page", title: "关于我" }).slug).toBe("about");

    // Switching an existing post named `posts` to kind `page` is also rejected
    const normalPost = add("posts", { kind: "post" });
    expect(() => posts.update(normalPost.id, { kind: "page" })).toThrow(/保留|冲突/);

    // Legacy conflicting page in SQLite can be renamed away without creating /posts -> /my-posts
    const now = Date.now();
    const legacy = sqlite
      .prepare(
        `INSERT INTO "post" ("kind","title","slug","content","status","created_at","updated_at","published_at")
         VALUES ('page','旧冲突页','memos','body','published',?,?,?) RETURNING "id"`,
      )
      .get(now, now, now) as { id: number };
    posts.update(legacy.id, { slug: "my-memos" });
    expect(redirects.resolve("/memos")).toBeNull();

    // Manually configured admin redirect rule must NOT be overwritten on post rename
    const p1 = add("alpha-post");
    redirects.create(
      createRedirectInput.parse({
        sourcePath: "/posts/alpha-post",
        targetUrl: "/posts/custom-manual-dest",
        statusCode: 302,
        note: "管理员手工配置",
      }),
    );
    posts.update(p1.id, { slug: "beta-post" });
    expect(redirects.resolve("/posts/alpha-post")?.targetUrl).toBe(
      "/posts/custom-manual-dest",
    );
  });

  it("A11: trims trailing hyphens after truncating auto-generated slugs", () => {
    const { add } = setup();
    const article = add("", { title: `${"a".repeat(79)} b` });
    expect(postSlugSchema.safeParse(article.slug).success).toBe(true);
    expect(article.slug.endsWith("-")).toBe(false);
  });

  it("A13 & Perf2: filters 33,000-post tag via SQL EXISTS and avoids temp B-tree sort on mixed public list", () => {
    const { sqlite, posts } = setup();
    sqlite.exec(`
      WITH RECURSIVE r(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM r WHERE i<33000)
      INSERT INTO post(kind,slug,title,created_at,updated_at,published_at,is_pinned,status)
      SELECT CASE WHEN i%3=0 THEN 'note' ELSE 'post' END,'s'||i,'文章'||i,i,i,i,i%400=0,'published' FROM r;
      INSERT INTO tag(name,slug,created_at) VALUES ('专题','topic',1);
      INSERT INTO post_tag(post_id,tag_id) SELECT id,1 FROM post;
    `);

    const page = posts.listPublic({ tag: "topic", page: 1, size: 20 });
    expect([page.total, page.items.length]).toEqual([33000, 20]);

    const plan = sqlite
      .prepare(
        "EXPLAIN QUERY PLAN SELECT id FROM post WHERE status='published' AND kind IN ('post','note') ORDER BY is_pinned DESC, published_at DESC, id DESC LIMIT 12 OFFSET 0",
      )
      .all() as Array<{ detail: string }>;
    const planText = plan.map((p) => p.detail).join(" | ");
    expect(planText).toContain("idx_post_status_pinned_published_id_kind");
    expect(planText).not.toContain("USE TEMP B-TREE FOR ORDER BY");
  }, 30_000);

  it("A14: paginates top-level comments accurately beyond 500 across posts and guestbook", () => {
    const { sqlite, comments, add } = setup();
    const p = add("discussion");
    const insert = sqlite.prepare(
      "INSERT INTO comment(target_type,target_id,author_name,content,status,created_at,updated_at) VALUES ('post',?,'读者',?,'approved',?,?)",
    );
    for (let i = 1; i <= 501; i += 1) {
      insert.run(p.id, `评论${i}`, i, i);
    }

    const page1 = comments.listPublic("post", p.id);
    expect(page1.total).toBe(501);
    expect(page1.rootTotal).toBe(501);
    expect(page1.totalPages).toBe(11);
    expect(page1.items).toHaveLength(50);
    expect(page1.items.some((c) => c.content === "评论501")).toBe(true);

    const lastPage = comments.listPublic("post", p.id, { page: 11, size: 50 });
    expect(lastPage.items).toHaveLength(1);
    expect(lastPage.items[0]?.content).toBe("评论1");
  });

  it("A15 & A16: promotes due scheduled posts in monthly digest and aligns memo count with rendered items", () => {
    const { memos, newsletter, posts, add } = setup();
    add("due-post", {
      status: "scheduled",
      scheduledAt: new Date(Date.now() - 60_000).toISOString(),
    });
    for (let i = 1; i <= 8; i += 1) {
      memos.create(createMemoInput.parse({ content: `动态${i}` }));
    }

    const before = newsletter.generateMonthlyDigest(30);
    posts.listPublic({ page: 1, size: 12 });
    const after = newsletter.generateMonthlyDigest(30);

    expect([before.counts.posts, after.counts.posts]).toEqual([1, 1]);
    expect(before.counts.memos).toBe(5);
    expect((before.markdown.match(/\/memos\/\d+/g) ?? []).length).toBe(
      before.counts.memos,
    );
  });

  it("A17: preserves distinct programming language tags (C, C++, C#) and punctuation variants", () => {
    const { add } = setup();
    const post = add("languages", { tags: ["C", "C++", "C#", "Foo!", "Foo?"] });
    expect(post.tags.map((t) => t.name).sort()).toEqual([
      "C",
      "C#",
      "C++",
      "Foo!",
      "Foo?",
    ]);
    // Case-insensitive reuse still deduplicates C++ and c++
    const post2 = add("languages-2", { tags: ["c++"] });
    expect(post2.tags.map((t) => t.name)).toEqual(["C++"]);
  });

  it("B2 & B4: normalizes percent-encoded non-ASCII route slugs once and enforces shared search query length", () => {
    const { add, taxonomy } = setup();
    add("cn-tag-post", { tags: ["中文"] });

    expect(normalizeRouteSlugParam("%E4%B8%AD%E6%96%87")).toBe("中文");
    expect(normalizeRouteSlugParam("中文")).toBe("中文");
    expect(normalizeRouteSlugParam("%E0%A4%A")).toBe("%E0%A4%A");
    expect(normalizeRouteSlugParam("%25E4%25B8%25AD%25E6%2596%2587")).toBe(
      "%E4%B8%AD%E6%96%87",
    );

    expect(
      taxonomy.getTagBySlug(normalizeRouteSlugParam("%E4%B8%AD%E6%96%87"))?.name,
    ).toBe("中文");
    expect(taxonomy.getTagBySlug(normalizeRouteSlugParam("中文"))?.name).toBe(
      "中文",
    );

    expect(
      searchQuerySchema.safeParse({ q: "a".repeat(MAX_SEARCH_QUERY_LENGTH) })
        .success,
    ).toBe(true);
    expect(
      searchQuerySchema.safeParse({ q: "a".repeat(MAX_SEARCH_QUERY_LENGTH + 1) })
        .success,
    ).toBe(false);
  });

  it("Perf3 & Perf4: keeps search cache warm across post views/likes while serving live counts and incremental daily site stats", () => {
    const { posts, reactions, search, add, sqlite } = setup();
    add("p1", { title: "稀有词条文章", content: "正文包含稀有词条" });
    add("p2", { title: "普通文章", content: "普通内容" });

    const warm = search.search({ kind: "article", q: "稀有", limit: 30 });
    expect(warm.total).toBe(1);

    const viewRes = reactions.recordPostView("p2", "visitor-1");
    expect(viewRes).toEqual({ views: 1, counted: true });

    const afterView = search.search({ kind: "article", q: "稀有", limit: 30 });
    expect(afterView).toBe(warm);

    // Post detail and list still immediately expose live views & likes
    expect(posts.getPublicBySlug("p2")?.views).toBe(1);
    const likeRes = reactions.likePost("p2", "visitor-1");
    expect(likeRes).toEqual({ likes: 1, liked: true });
    expect(search.search({ kind: "article", q: "稀有", limit: 30 })).toBe(warm);
    expect(posts.getPublicBySlug("p2")?.likes).toBe(1);
    expect(
      posts.listPublic({ page: 1, size: 10 }).items.find((p) => p.slug === "p2")
        ?.likes,
    ).toBe(1);

    // Perf4: site visit stats remain exact across repeat visits, new paths, new visitors, and raw SQL writes
    const now = new Date("2026-01-01T04:00:00Z");
    const first = reactions.recordSiteView("/posts", "v1", now);
    expect(first).toEqual({
      totalViews: 1,
      todayViews: 1,
      totalVisitors: 1,
      todayVisitors: 1,
      counted: true,
    });

    const repeat = reactions.recordSiteView("/posts", "v1", now);
    expect(repeat).toEqual({
      totalViews: 1,
      todayViews: 1,
      totalVisitors: 1,
      todayVisitors: 1,
      counted: false,
    });

    const secondPathSameVisitor = reactions.recordSiteView("/notes", "v1", now);
    expect(secondPathSameVisitor).toEqual({
      totalViews: 2,
      todayViews: 2,
      totalVisitors: 1,
      todayVisitors: 1,
      counted: true,
    });

    const newVisitor = reactions.recordSiteView("/posts", "v2", now);
    expect(newVisitor).toEqual({
      totalViews: 3,
      todayViews: 3,
      totalVisitors: 2,
      todayVisitors: 2,
      counted: true,
    });

    // Out-of-band raw SQL insert is still detected cleanly before acknowledgeDbWrite
    sqlite
      .prepare(
        "INSERT INTO site_visit(path,visitor_key,day,created_at) VALUES ('/about','v3','2026-01-01',?)",
      )
      .run(now.getTime());
    const afterRawSql = reactions.recordSiteView("/posts", "v1", now);
    expect(afterRawSql.counted).toBe(false);
    expect(afterRawSql.todayViews).toBe(4);
    expect(afterRawSql.todayVisitors).toBe(3);

    // Reconcile aligns memo_tag & post_link_target cleanly too
    reconcileDatabase(sqlite);
  });
});
