import Link from "next/link";
import { getPostsService } from "@/server/modules/posts";
import { getProjectsService } from "@/server/modules/projects";
import { getSettingsService } from "@/server/modules/settings";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { HomeHero } from "./_components/HomeHero";
import { formatEditorialDate, maturityText, postHref } from "./_components/format";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const settings = getSettingsService().getPublic();
  const postsService = getPostsService();
  const taxonomyService = getTaxonomyService();

  const recentPostsRes = postsService.listPublic({
    kind: "post",
    page: 1,
    size: 9,
  });
  const recentNotesRes = postsService.listPublic({
    kind: "note",
    page: 1,
    size: 6,
  });
  const recentPosts = recentPostsRes.items;
  const recentNotes = recentNotesRes.items;
  const projectCount = getProjectsService().listPublic().length;
  const categories = taxonomyService
    .listCategories()
    .filter((c) => c.postCount > 0);
  const tags = taxonomyService
    .listTags()
    .filter((t) => t.postCount > 0)
    .slice(0, 18);

  const [leadPost, ...restPosts] = recentPosts;
  const latestEntry = leadPost ?? recentNotes[0] ?? null;
  const latestUpdate = latestEntry
    ? {
        title: latestEntry.title,
        href: postHref(latestEntry.kind, latestEntry.slug),
        date: formatEditorialDate(
          latestEntry.publishedAt ?? latestEntry.updatedAt,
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
          notes: recentNotesRes.total,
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
              <p style={{ margin: "0 0 8px" }}>书桌尚空，还未发布第一篇长文。</p>
              <Link
                href="/admin/posts/new"
                style={{ color: "var(--vermilion)", textDecoration: "underline" }}
              >
                前往后台开始写作
              </Link>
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

              {restPosts.length > 0 ? (
                <ul className="entry-list">
                  {restPosts.map((item) => (
                    <li key={item.id} className="entry-item">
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

        {/* Right Sidebar: Digital Garden Notes + Index */}
        <aside className="spread-sidebar">
          <section>
            <h2 className="section-heading">
              <span>数字花园</span>
              <Link href="/notes" className="section-more">
                全部笔记 →
              </Link>
            </h2>

            {recentNotes.length === 0 ? (
              <p className="spread-colophon">
                这里用来记录尚未成篇的思考、摘录与随时生长的笔记。
              </p>
            ) : (
              <ul className="garden-list">
                {recentNotes.map((note) => {
                  const mat = maturityText(note.maturity);
                  return (
                    <li key={note.id} className="garden-item">
                      <Link
                        href={postHref(note.kind, note.slug)}
                        className="garden-item-title"
                      >
                        {note.title}
                      </Link>
                      <div className="meta-line">
                        {mat ? (
                          <span
                            className={`maturity-label maturity-${note.maturity}`}
                          >
                            <span className="maturity-dot" aria-hidden="true" />
                            <span>{mat}</span>
                          </span>
                        ) : null}
                        {mat ? <span className="meta-sep">/</span> : null}
                        <time dateTime={note.updatedAt}>
                          {formatEditorialDate(note.updatedAt)}
                        </time>
                      </div>
                    </li>
                  );
                })}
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
