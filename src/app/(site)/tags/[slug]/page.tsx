import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPostsService } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { formatEditorialDate, postHref } from "../../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tag = getTaxonomyService().getTagBySlug(slug);
  if (!tag) {
    return buildPageMetadata({
      title: "标签不存在",
      path: `/tags/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }
  return buildPageMetadata({
    title: `#${tag.name}`,
    description: `带有「${tag.name}」主题标签的全部公开内容`,
    path: `/tags/${encodeURIComponent(tag.slug)}`,
  });
}

export default async function TagDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tag = getTaxonomyService().getTagBySlug(slug);
  if (!tag) notFound();

  const result = getPostsService().listPublic({
    tag: tag.slug,
    page: 1,
    size: 50,
  });

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">TOPIC</span>
          <span className="page-kicker-sep">/</span>
          <span>TAG INDEX</span>
        </div>
        <h1 className="page-title">#{tag.name}</h1>
        <p className="page-desc">
          带有「{tag.name}」主题标签的内容，共 {result.total} 篇。
        </p>
      </header>

      {result.items.length === 0 ? (
        <div className="empty-sheet">该标签下暂无公开内容。</div>
      ) : (
        <ul className="entry-list">
          {result.items.map((item) => (
            <li key={item.id} className="entry-item">
              <div>
                <h2 className="entry-title">
                  <Link href={postHref(item.kind, item.slug)}>
                    {item.title}
                  </Link>
                </h2>
                {item.summary ? (
                  <p className="entry-summary">{item.summary}</p>
                ) : null}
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
      )}
    </div>
  );
}
