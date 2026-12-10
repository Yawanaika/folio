import { describe, expect, it } from "vitest";
import {
  computeTextMetrics,
  extractInternalLinks,
  renderMarkdown,
  renderMarkdownWithToc,
} from "./index";

describe("Markdown pipeline", () => {
  it("sanitizes XSS payloads while preserving safe formatting and CJK TOC", async () => {
    const md = [
      "## 架构设计",
      "",
      "安全测试 <script>alert(1)</script> <img src=x onerror=alert(2)> [click](javascript:alert(3))",
      "",
      "### 架构设计",
      "",
      "```ts",
      "const x = 1;",
      "```",
    ].join("\n");

    const { html, toc } = await renderMarkdownWithToc(md);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
    expect(html).toContain('id="架构设计"');
    expect(html).toContain('id="架构设计-2"');
    expect(toc).toEqual([
      { level: 2, id: "架构设计", text: "架构设计" },
      { level: 3, id: "架构设计-2", text: "架构设计" },
    ]);
  });

  it("converts wiki links and extracts internal links while ignoring code blocks", async () => {
    const md = [
      "参考 [[sqlite-wal|SQLite WAL 笔记]] 和 [另一篇](/notes/garden-note)。",
      "",
      "```md",
      "[[should-be-ignored]] [x](/posts/ignored-post)",
      "```",
    ].join("\n");

    const links = extractInternalLinks(md);
    expect(links).toEqual(["sqlite-wal", "garden-note"]);

    const { html } = await renderMarkdownWithToc(md, (slug) => `/notes/${slug}`);
    expect(html).toContain('href="/notes/sqlite-wal"');
    expect(html).toContain("SQLite WAL 笔记");
    expect(html).toContain("should-be-ignored");
    expect(html).not.toContain('href="/notes/should-be-ignored"');
  });

  it("computes word count and reading time for mixed CJK and Latin text", () => {
    const metrics = computeTextMetrics("这是一个 TypeScript 和 SQLite 博客系统。");
    expect(metrics.wordCount).toBe(11); // 9 CJK chars + 2 Latin words
    expect(metrics.readingTime).toBe(1);
  });

  it("renders markdown and safe HTML video embeds while blocking unsafe video protocols", async () => {
    const md = [
      "![演示视频](https://cdn.example.com/demo.mp4)",
      "",
      "![video:无后缀流](https://cdn.example.com/stream/42)",
      "",
      '<video src="https://cdn.example.com/clip.webm" controls></video>',
      "",
      '<video src="javascript:alert(1)" onerror="alert(2)"></video>',
    ].join("\n");

    const { html } = await renderMarkdownWithToc(md);
    expect(html).toContain('<figure class="prose-video">');
    expect(html).toContain('src="https://cdn.example.com/demo.mp4"');
    expect(html).toContain("<figcaption>演示视频</figcaption>");
    expect(html).toContain('src="https://cdn.example.com/stream/42"');
    expect(html).toContain("<figcaption>无后缀流</figcaption>");
    expect(html).toContain('src="https://cdn.example.com/clip.webm"');
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("onerror");
  });

  it("assigns heading anchor IDs in renderMarkdown for standalone pages", async () => {
    const md = [
      "Jump to [English Version](#english-version-privacy-policy).",
      "",
      "## English Version (Privacy Policy)",
      "",
      "## English Version (Terms of Service)",
    ].join("\n");

    const html = await renderMarkdown(md);
    expect(html).toContain('href="#english-version-privacy-policy"');
    expect(html).toContain('<h2 id="english-version-privacy-policy">');
    expect(html).toContain('<h2 id="english-version-terms-of-service">');
  });
});
