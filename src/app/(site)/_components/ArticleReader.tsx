import Link from "next/link";
import type { TocEntry } from "@/server/markdown";
import type { CommentListResult } from "@/server/modules/comments/contracts";
import type { PostDetailDto } from "@/server/modules/posts";
import { ArticleEnhancer } from "./ArticleEnhancer";
import { CommentSection } from "./CommentSection";
import { PostEngagement } from "./PostEngagement";
import { ProtectedImage } from "./ProtectedImage";
import { formatEditorialDate, maturityText, postHref } from "./format";

interface ArticleReaderProps {
  post: PostDetailDto;
  html: string;
  toc: TocEntry[];
  initialComments?: CommentListResult;
}

export function ArticleReader({
  post,
  html,
  toc,
  initialComments,
}: ArticleReaderProps) {
  const hasToc = toc.length > 0;
  const hasLinks =
    post.outboundLinks.length > 0 || post.backlinks.length > 0;
  const maturity = maturityText(post.maturity);
  const kickerKind = post.kind === "note" ? "NOTE" : "ESSAY";
  const articleBodyId = `folio-article-${post.id}`;

  return (
    <article id={articleBodyId} className="sheet-enter">
      <div className={`article-layout${hasToc ? "" : " no-toc"}`}>
        <div>
          <header className="article-header">
            <div className="article-kicker">
              <span className="article-kicker-kind">{kickerKind}</span>
              {post.category ? (
                <>
                  <span className="page-kicker-sep">/</span>
                  <Link
                    href={`/categories/${encodeURIComponent(post.category.slug)}`}
                    className="article-kicker-cat"
                  >
                    {post.category.name}
                  </Link>
                </>
              ) : null}
            </div>
            <h1 className="article-title">{post.title}</h1>
            {post.summary ? (
              <p className="article-deck">{post.summary}</p>
            ) : null}
            <div className="meta-line">
              {post.publishedAt ? (
                <time dateTime={post.publishedAt}>
                  {formatEditorialDate(post.publishedAt)}
                </time>
              ) : null}
              {post.category ? (
                <>
                  <span className="meta-sep">/</span>
                  <Link href={`/categories/${encodeURIComponent(post.category.slug)}`}>
                    {post.category.name}
                  </Link>
                </>
              ) : null}
              {maturity ? (
                <>
                  <span className="meta-sep">/</span>
                  <span className={`maturity-label maturity-${post.maturity}`}>
                    <span className="maturity-dot" aria-hidden="true" />
                    <span>{maturity}</span>
                  </span>
                </>
              ) : null}
              {post.wordCount > 0 ? (
                <>
                  <span className="meta-sep">/</span>
                  <span>
                    {post.wordCount.toLocaleString("zh-CN")} 字 · 约 {post.readingTime} 分钟
                  </span>
                </>
              ) : null}
              <span className="meta-sep">/</span>
              <span>{post.views.toLocaleString("zh-CN")} 次阅读</span>
            </div>
          </header>

          {post.cover ? (
            <ProtectedImage
              src={post.cover}
              alt={post.title}
              className="article-cover"
              frameClassName="article-cover-blur-frame"
              loading="eager"
            />
          ) : null}

          <div
            className={`prose${post.kind === "post" ? " prose-essay" : ""}`}
            dangerouslySetInnerHTML={{ __html: html }}
          />

          <div className="article-endmark" aria-hidden="true">
            <span className="article-endmark-line" />
            <span className="article-endmark-glyph">◆</span>
            <span className="article-endmark-line" />
          </div>

          <footer className="article-footer">
            <div className="article-actions-row">
              <PostEngagement
                key={post.id}
                slug={post.slug}
                initialLikes={post.likes}
              />

              {post.tags.length > 0 ? (
                <div className="tag-flow">
                  {post.tags.map((t) => (
                    <Link
                      key={t.id}
                      href={`/tags/${encodeURIComponent(t.slug)}`}
                    >
                      #{t.name}
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>

            {hasLinks ? (
              <section className="backlinks-grid" aria-label="双向链接">
                {post.backlinks.length > 0 ? (
                  <div>
                    <h2 className="backlinks-title">提及本文</h2>
                    <ul className="backlinks-list">
                      {post.backlinks.map((ref) => (
                        <li key={ref.id}>
                          <Link href={postHref(ref.kind, ref.slug)}>
                            {ref.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {post.outboundLinks.length > 0 ? (
                  <div>
                    <h2 className="backlinks-title">延伸阅读</h2>
                    <ul className="backlinks-list">
                      {post.outboundLinks.map((ref) => (
                        <li key={ref.id}>
                          <Link href={postHref(ref.kind, ref.slug)}>
                            {ref.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>
            ) : null}

            {post.related && post.related.length > 0 ? (
              <section className="related-posts-section" aria-label="相关阅读">
                <h2 className="backlinks-title">相关阅读</h2>
                <div className="related-posts-grid">
                  {post.related.map((ref) => (
                    <Link
                      key={ref.id}
                      href={postHref(ref.kind, ref.slug)}
                      className="related-post-card"
                    >
                      <span className="related-post-title">{ref.title}</span>
                      {ref.summary ? (
                        <span className="related-post-summary">
                          {ref.summary}
                        </span>
                      ) : null}
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}

            {post.prev || post.next ? (
              <nav className="post-pager" aria-label="相邻文章">
                <div>
                  {post.prev ? (
                    <Link
                      href={postHref(post.prev.kind, post.prev.slug)}
                      className="pager-link"
                    >
                      <span className="pager-label">上一篇</span>
                      <span className="pager-title">{post.prev.title}</span>
                    </Link>
                  ) : null}
                </div>
                <div>
                  {post.next ? (
                    <Link
                      href={postHref(post.next.kind, post.next.slug)}
                      className="pager-link next"
                    >
                      <span className="pager-label">下一篇</span>
                      <span className="pager-title">{post.next.title}</span>
                    </Link>
                  ) : null}
                </div>
              </nav>
            ) : null}

            <CommentSection
              key={post.id}
              targetType="post"
              targetId={post.id}
              initialData={initialComments}
              title="文章评论"
              placeholder="写下你的读后感或补充想法…"
            />
          </footer>
        </div>

        <ArticleEnhancer key={post.id} toc={toc} containerId={articleBodyId} />
      </div>
    </article>
  );
}
