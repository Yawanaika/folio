import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { getMemosService } from "@/server/modules/memos";
import { getPostsService } from "@/server/modules/posts";
import { getProjectsService } from "@/server/modules/projects";
import {
  buildPageMetadata,
  getSettingsService,
} from "@/server/modules/settings";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { HomeHero } from "./_components/HomeHero";
import { formatEditorialDate, postHref } from "./_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({ path: "/" });
}

export default function HomePage() {
  const settings = getSettingsService().getPublic();
  const postsService = getPostsService();
  const taxonomyService = getTaxonomyService();

  const recentPostsRes = postsService.listPublic({
    page: 1,
    size: 9,
  });
  const recentMemosRes = getMemosService().listPublic({
    page: 1,
    size: 5,
  });
  const recentPosts = recentPostsRes.items;
  const recentMemos = recentMemosRes.items;
  const projectCount = getProjectsService().listPublic().length;
  const categories = taxonomyService
    .listCategories()
    .filter((c) => c.postCount > 0);
  const tags = taxonomyService
    .listTags()
    .filter((t) => t.postCount > 0)
    .slice(0, 18);

  const [leadPost, ...restPosts] = recentPosts;
  const duoPosts = restPosts.length >= 2 ? restPosts.slice(0, 2) : [];
  const listPosts = restPosts.length >= 2 ? restPosts.slice(2) : restPosts;
  const listStartIndex = duoPosts.length + 2;
  const latestUpdate = leadPost
    ? {
        title: leadPost.title,
        href: postHref(leadPost.kind, leadPost.slug),
        date: formatEditorialDate(
          leadPost.publishedAt ?? leadPost.updatedAt,
        )
          .slice(0, 7)
          .replace(".", "-"),
      }
    : null;

  return (
    <div className="sheet-enter">
      <HomeHero
        title={settings.title}
        subtitle={settings.subtitle}
        author={settings.author}
        hero={settings.hero}
        stats={{
          posts: recentPostsRes.total,
          memos: recentMemosRes.total,
          projects: projectCount,
        }}
        latestUpdate={latestUpdate}
      />

      <div className="spread-grid">
        {/* Main Column: Lead Story + Recent Essays */}
        <div>
          <h2 className="section-heading">
            <span>最新文章</span>
            <Link href="/posts" className="section-more">
              全部文章 →
            </Link>
          </h2>

          {!leadPost ? (
            <div className="empty-sheet">
              <p style={{ margin: "0 0 8px" }}>书桌尚空，还未发布第一篇文章。</p>
            </div>
          ) : (
            <>
              <article className="lead-story">
                {leadPost.cover ? (
                  <Link
                    href={postHref(leadPost.kind, leadPost.slug)}
                    className="lead-cover-wrap"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={leadPost.cover}
                      alt={leadPost.title}
                      className="lead-cover"
                    />
                  </Link>
                ) : null}

                <div className="lead-kicker" aria-hidden="true">
                  <span className="lead-kicker-num">01</span>
                  <span className="page-kicker-sep">/</span>
                  <span>COVER STORY · 封面文章</span>
                </div>

                <h3 className="lead-title">
                  <Link href={postHref(leadPost.kind, leadPost.slug)}>
                    {leadPost.title}
                  </Link>
                </h3>
                {leadPost.summary ? (
                  <p className="lead-summary">{leadPost.summary}</p>
                ) : null}
                <div className="meta-line">
                  <time dateTime={leadPost.publishedAt ?? leadPost.createdAt}>
                    {formatEditorialDate(
                      leadPost.publishedAt ?? leadPost.createdAt,
                    )}
                  </time>
                  {leadPost.category ? (
                    <>
                      <span className="meta-sep">/</span>
                      <Link
                        href={`/categories/${encodeURIComponent(leadPost.category.slug)}`}
                      >
                        {leadPost.category.name}
                      </Link>
                    </>
                  ) : null}
                  {leadPost.readingTime > 0 ? (
                    <>
                      <span className="meta-sep">/</span>
                      <span>约 {leadPost.readingTime} 分钟</span>
                    </>
                  ) : null}
                </div>
              </article>

              {duoPosts.length > 0 ? (
                <div className="editorial-duo" aria-label="近期精选">
                  {duoPosts.map((item, idx) => (
                    <article
                      key={item.id}
                      className="editorial-pick stagger-item"
                      style={{ "--stagger-i": idx } as CSSProperties}
                    >
                      {item.cover ? (
                        <Link
                          href={postHref(item.kind, item.slug)}
                          className="editorial-pick-cover-wrap"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={item.cover}
                            alt={item.title}
                            className="editorial-pick-cover"
                            loading="lazy"
                          />
                        </Link>
                      ) : null}
                      <div className="editorial-pick-head">
                        <span className="editorial-pick-num" aria-hidden="true">
                          {String(idx + 2).padStart(2, "0")}
                        </span>
                        <time
                          className="editorial-pick-date"
                          dateTime={item.publishedAt ?? item.createdAt}
                        >
                          {formatEditorialDate(
                            item.publishedAt ?? item.createdAt,
                          )}
                        </time>
                      </div>
                      <h3 className="editorial-pick-title">
                        <Link href={postHref(item.kind, item.slug)}>
                          {item.title}
                        </Link>
                      </h3>
                      {item.summary ? (
                        <p className="editorial-pick-summary">{item.summary}</p>
                      ) : null}
                      <div className="meta-line">
                        {item.category ? (
                          <Link
                            href={`/categories/${encodeURIComponent(item.category.slug)}`}
                          >
                            {item.category.name}
                          </Link>
                        ) : null}
                        {item.category && item.readingTime > 0 ? (
                          <span className="meta-sep">/</span>
                        ) : null}
                        {item.readingTime > 0 ? (
                          <span>约 {item.readingTime} 分钟</span>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              ) : null}

              {listPosts.length > 0 ? (
                <ul className="entry-list">
                  {listPosts.map((item, idx) => (
                    <li
                      key={item.id}
                      className="entry-item entry-item-numbered stagger-item"
                      style={{ "--stagger-i": idx + 2 } as CSSProperties}
                    >
                      <span className="entry-num" aria-hidden="true">
                        {String(listStartIndex + idx).padStart(2, "0")}
                      </span>
                      <div>
                        <h3 className="entry-title">
                          <Link href={postHref(item.kind, item.slug)}>
                            {item.title}
                          </Link>
                        </h3>
                        {item.summary ? (
                          <p className="entry-summary">{item.summary}</p>
                        ) : null}
                        <div className="meta-line">
                          {item.category ? (
                            <Link
                              href={`/categories/${encodeURIComponent(item.category.slug)}`}
                            >
                              {item.category.name}
                            </Link>
                          ) : null}
                          {item.category && item.readingTime > 0 ? (
                            <span className="meta-sep">/</span>
                          ) : null}
                          {item.readingTime > 0 ? (
                            <span>约 {item.readingTime} 分钟</span>
                          ) : null}
                        </div>
                      </div>
                      <time
                        className="entry-date"
                        dateTime={item.publishedAt ?? item.createdAt}
                      >
                        {formatEditorialDate(item.publishedAt ?? item.createdAt)}
                      </time>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </div>

        {/* Right Sidebar: Recent Memos + Index */}
        <aside className="spread-sidebar">
          <section>
            <h2 className="section-heading">
              <span>最新动态</span>
              <Link href="/memos" className="section-more">
                全部动态 →
              </Link>
            </h2>

            {recentMemos.length === 0 ? (
              <p className="spread-colophon">
                这里用来记录不成篇的灵感切片、生活近况与技术备忘。
              </p>
            ) : (
              <ul className="garden-list">
                {recentMemos.map((memo) => (
                  <li key={memo.id} className="garden-item">
                    <Link href="/memos" className="memo-sidebar-link">
                      <p className="memo-sidebar-excerpt">
                        {memo.isPinned ? (
                          <span className="memo-sidebar-pin">置顶</span>
                        ) : null}
                        {memo.content}
                      </p>
                    </Link>
                    <div className="meta-line">
                      <time dateTime={memo.createdAt}>
                        {formatEditorialDate(memo.createdAt)}
                      </time>
                      {memo.mood ? (
                        <>
                          <span className="meta-sep">/</span>
                          <span>{memo.mood}</span>
                        </>
                      ) : null}
                      {memo.images.length > 0 ? (
                        <>
                          <span className="meta-sep">/</span>
                          <span>{memo.images.length} 张图</span>
                        </>
                      ) : null}
                      {memo.tagList.length > 0 ? (
                        <>
                          <span className="meta-sep">/</span>
                          <span>
                            {memo.tagList
                              .slice(0, 2)
                              .map((t) => `#${t}`)
                              .join(" ")}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {categories.length > 0 ? (
            <section>
              <h2 className="section-heading">
                <span>分类索引</span>
              </h2>
              <ul className="index-list">
                {categories.map((cat) => (
                  <li key={cat.id} className="index-row">
                    <Link href={`/categories/${encodeURIComponent(cat.slug)}`}>
                      {cat.name}
                    </Link>
                    <span className="index-count">{cat.postCount}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {tags.length > 0 ? (
            <section>
              <h2 className="section-heading">
                <span>主题标签</span>
              </h2>
              <div className="tag-flow">
                {tags.map((t) => (
                  <Link key={t.id} href={`/tags/${encodeURIComponent(t.slug)}`}>
                    #{t.name}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
