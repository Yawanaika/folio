import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { getSeriesService } from "@/server/modules/series";
import { buildPageMetadata } from "@/server/modules/settings";
import { PostsPageHeader } from "../_components/PostsPageHeader";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "专栏连载",
    description: "按主题编纂的系列文章与专题笔记合集",
    path: "/series",
  });
}

export default function SeriesIndexPage() {
  const items = getSeriesService().listPublic();

  return (
    <div className="sheet-enter">
      <PostsPageHeader
        activeView="series"
        description={`围绕同一主题持续连载与演化的专题文集，共收录 ${items.length} 个专栏。`}
      />

      {items.length === 0 ? (
        <div className="empty-sheet">专栏合集尚在编纂中。</div>
      ) : (
        <div className="series-grid">
          {items.map((item, idx) => (
            <Link
              key={item.id}
              href={`/series/${encodeURIComponent(item.slug)}`}
              className="series-card stagger-item"
              style={{ "--stagger-i": Math.min(idx, 8) } as CSSProperties}
            >
              {item.cover ? (
                <div className="series-card-cover">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.cover}
                    alt={item.title}
                    loading="lazy"
                    className="series-card-cover-img"
                  />
                </div>
              ) : null}
              <div className="series-card-body">
                <div className="series-card-kicker">
                  <span>SERIES</span>
                  <span aria-hidden="true">·</span>
                  <span>共 {item.postCount} 篇</span>
                </div>
                <h2 className="series-card-title">{item.title}</h2>
                {item.description ? (
                  <p className="series-card-desc">{item.description}</p>
                ) : null}
                <span className="series-card-more">翻阅目录 →</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
