import Link from "next/link";
import type { TocEntry } from "@/server/markdown";
import type { BookDto } from "@/server/modules/books/contracts";
import type { CommentListResult } from "@/server/modules/comments/contracts";
import type { PostDetailDto } from "@/server/modules/posts";
import type { KnowledgeGraphData } from "@/server/modules/posts/graph";
import type { PostSeriesContextDto } from "@/server/modules/series";
import { ArticleEnhancer } from "./ArticleEnhancer";
import { CommentSection } from "./CommentSection";
import { KnowledgeGraph } from "./KnowledgeGraph";
import { NewsletterSubscribeBox } from "./NewsletterSubscribeBox";
import { PostEngagement } from "./PostEngagement";
import { ProtectedImage } from "./ProtectedImage";
import { formatEditorialDate, maturityText, postHref } from "./format";

interface ArticleReaderProps {
  post: PostDetailDto;
  html: string;
  toc: TocEntry[];
  initialComments?: CommentListResult;
  localGraph?: KnowledgeGraphData;
  seriesContext?: PostSeriesContextDto | null;
  relatedBooks?: BookDto[];
}

const BOOK_STATUS_TEXT: Record<BookDto["status"], string> = {
  reading: "在读",
  read: "已读",
  wish: "想读",
  dropped: "搁置",
};

export function ArticleReader({
  post,
  html,
  toc,
  initialComments,
  localGraph,
  seriesContext,
  relatedBooks = [],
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

          {seriesContext ? (
            <details className="series-nav-card">
              <summary className="series-nav-summary">
                <div className="series-nav-summary-left">
                  <span className="series-nav-kicker">专栏连载</span>
                  <span className="series-nav-title">
                    《{seriesContext.series.title}》
                  </span>
                </div>
                <span className="series-nav-progress">
                  第 {seriesContext.index + 1} / {seriesContext.total} 篇 ▾
                </span>
              </summary>
              <ol className="series-nav-list">
                <li className="series-nav-item">
                  <span className="series-nav-num" aria-hidden="true">↗</span>
                  <Link
                    href={`/series/${encodeURIComponent(seriesContext.series.slug)}`}
                    className="series-nav-item-link"
                  >
                    查看《{seriesContext.series.title}》专栏目录
                  </Link>
                </li>
                {seriesContext.items.map((item, idx) => {
                  const isCurrent = item.id === post.id;
                  return (
                    <li
                      key={item.id}
                      className={`series-nav-item${isCurrent ? " is-current" : ""}`}
                    >
                      <span className="series-nav-num">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      {isCurrent ? (
                        <span className="series-nav-item-title">
                          {item.title}
                        </span>
                      ) : (
                        <Link
                          href={postHref(item.kind, item.slug)}
                          className="series-nav-item-link"
                        >
                          {item.title}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ol>
              {seriesContext.prev || seriesContext.next ? (
                <div className="series-nav-pager">
                  {seriesContext.prev ? (
                    <Link
                      href={postHref(
                        seriesContext.prev.kind,
                        seriesContext.prev.slug,
                      )}
                    >
                      ← 上一章：{seriesContext.prev.title}
                    </Link>
                  ) : (
                    <span />
                  )}
                  {seriesContext.next ? (
                    <Link
                      href={postHref(
                        seriesContext.next.kind,
                        seriesContext.next.slug,
                      )}
                    >
                      下一章：{seriesContext.next.title} →
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </details>
          ) : null}

          {relatedBooks.length > 0 ? (
            <section className="related-books-strip" aria-label="关联书籍">
              {relatedBooks.map((item) => (
                <div key={item.id} className="related-book-card">
                  {item.cover ? (
                    <div className="related-book-cover">
                      <ProtectedImage
                        src={item.cover}
                        alt={item.title}
                        compact
                      />
                    </div>
                  ) : null}
                  <div className="related-book-info">
                    <div className="related-book-kicker">
                      <span>对应书籍</span>
                      <span>·</span>
                      <span>{BOOK_STATUS_TEXT[item.status]}</span>
                      {item.rating > 0 ? (
                        <>
                          <span>·</span>
                          <span aria-label={`评分 ${item.rating} 星`}>
                            {"★".repeat(item.rating)}
                            {"☆".repeat(Math.max(0, 5 - item.rating))}
                          </span>
                        </>
                      ) : null}
                    </div>
                    <div className="related-book-title">
                      {item.externalUrl ? (
                        <a
                          href={item.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          《{item.title}》 ↗
                        </a>
                      ) : (
                        <>《{item.title}》</>
                      )}
                    </div>
                    <div className="related-book-meta">
                      {[item.author, item.category, item.progress]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    {item.review || item.quote ? (
                      <p className="related-book-excerpt">
                        {item.review || item.quote}
                      </p>
                    ) : null}
                    <div className="related-book-foot">
                      <Link href="/books" className="section-more">
                        查看书架 →
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          {post.cover ? (
            <ProtectedImage
              key={post.id}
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

            {localGraph && localGraph.nodes.length > 1 ? (
              <section className="local-graph-section" aria-label="本文局部知识图谱">
                <div className="local-graph-head">
                  <h2 className="backlinks-title">局部知识图谱</h2>
                  <Link href="/graph" className="local-graph-more">
                    查看全站图谱 →
                  </Link>
                </div>
                <KnowledgeGraph key={post.id} data={localGraph} mode="local" />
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

            <NewsletterSubscribeBox key={`newsletter-${post.id}`} compact />

            <CommentSection
              key={`comments-${post.id}`}
              targetType="post"
              targetId={post.id}
              initialData={initialComments}
              title="文章评论"
              placeholder="写下你的读后感或补充想法…"
            />
          </footer>
        </div>

        <ArticleEnhancer
          key={post.id}
          toc={toc}
          containerId={articleBodyId}
          postSlug={post.slug}
          postTitle={post.title}
          postSummary={post.summary}
          wordCount={post.wordCount}
        />
      </div>
    </article>
  );
}
