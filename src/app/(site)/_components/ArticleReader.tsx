import Link from "next/link";
import type { TocEntry } from "@/server/markdown";
import type { PostDetailDto } from "@/server/modules/posts";
import { CommentSection } from "./CommentSection";
import { PostEngagement } from "./PostEngagement";
import { formatEditorialDate, maturityText, postHref } from "./format";

interface ArticleReaderProps {
  post: PostDetailDto;
  html: string;
  toc: TocEntry[];
}

export function ArticleReader({ post, html, toc }: ArticleReaderProps) {
  const hasToc = toc.length > 0;
  const hasLinks =
    post.outboundLinks.length > 0 || post.backlinks.length > 0;
  const maturity = maturityText(post.maturity);

  return (
    <article className="sheet-enter">
      <div className={`article-layout${hasToc ? "" : " no-toc"}`}>
        <div>
          <header className="article-header">
            <h1 className="article-title">{post.title}</h1>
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
                    {post.wordCount.toLocaleString()} 字 · 约 {post.readingTime} 分钟
                  </span>
                </>
              ) : null}
              <span className="meta-sep">/</span>
              <span>{post.views.toLocaleString()} 次阅读</span>
            </div>
          </header>

          {post.cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={post.cover}
              alt={post.title}
              className="article-cover"
            />
          ) : null}

          <div
            className="prose"
            dangerouslySetInnerHTML={{ __html: html }}
          />

          <footer className="article-footer">
            <div className="article-actions-row">
              <PostEngagement slug={post.slug} initialLikes={post.likes} />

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
              targetType="post"
              targetId={post.id}
              title="文章评论"
              placeholder="写下你的读后感或补充想法…"
            />
          </footer>
        </div>

        {hasToc ? (
          <aside className="toc-aside" aria-label="文章目录">
            <h2 className="toc-heading">目录</h2>
            <ul className="toc-list">
              {toc.map((entry) => (
                <li
                  key={entry.id}
                  className={entry.level === 3 ? "toc-level-3" : undefined}
                >
                  <a href={`#${entry.id}`} className="toc-link">
                    {entry.text}
                  </a>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
      </div>
    </article>
  );
}
