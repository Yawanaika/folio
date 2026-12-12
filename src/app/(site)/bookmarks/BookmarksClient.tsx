"use client";

import { useMemo, useState } from "react";
import type {
  BookmarkCategorySummary,
  BookmarkDto,
} from "@/server/modules/bookmarks/contracts";
import { hostnameOf } from "../_components/format";

function BookmarkIcon({ icon, title }: { icon: string; title: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(icon) && failedSrc !== icon;

  return (
    <div className="bookmark-icon-box">
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={icon}
          alt=""
          loading="lazy"
          onError={() => setFailedSrc(icon)}
        />
      ) : (
        <span className="bookmark-monogram">
          {title.slice(0, 1).toUpperCase()}
        </span>
      )}
    </div>
  );
}

export function BookmarksClient({
  items,
  categories,
  initialCategory = "",
}: {
  items: BookmarkDto[];
  categories: BookmarkCategorySummary[];
  initialCategory?: string;
}) {
  const [activeCategory, setActiveCategory] = useState(initialCategory);
  const [keyword, setKeyword] = useState("");

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return items.filter((item) => {
      if (activeCategory && item.category !== activeCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.tags.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, items, keyword]);

  const grouped = useMemo(() => {
    const map = new Map<string, BookmarkDto[]>();
    for (const item of filtered) {
      const key = item.category || "未分类";
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [filtered]);

  return (
    <div>
      <div className="bookmarks-toolbar">
        {categories.length > 0 ? (
          <nav className="filter-tabs" aria-label="书签分类筛选" style={{ marginBottom: 0 }}>
            <button
              type="button"
              className={`filter-tab filter-tab-btn${activeCategory === "" ? " active" : ""}`}
              onClick={() => setActiveCategory("")}
            >
              全部 ({items.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat.name}
                type="button"
                className={`filter-tab filter-tab-btn${activeCategory === cat.name ? " active" : ""}`}
                onClick={() => setActiveCategory(cat.name)}
              >
                {cat.name} ({cat.count})
              </button>
            ))}
          </nav>
        ) : null}

        <input
          type="search"
          className="bookmarks-filter-input"
          placeholder="页内筛选书签…"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          aria-label="筛选书签"
        />
      </div>

      {grouped.length === 0 ? (
        <div className="empty-sheet">
          {items.length === 0
            ? "书签收藏尚在整理中。"
            : "当前筛选条件下暂无匹配的书签。"}
        </div>
      ) : (
        <div className="bookmarks-groups">
          {grouped.map(([groupName, groupItems]) => (
            <section key={groupName}>
              <h2 className="section-heading">
                <span>{groupName}</span>
                <span className="section-more">{groupItems.length}</span>
              </h2>
              <div className="bookmarks-grid">
                {groupItems.map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`bookmark-card${item.isFeatured ? " featured" : ""}`}
                  >
                    <div className="bookmark-card-top">
                      <BookmarkIcon icon={item.icon} title={item.title} />
                      <div className="bookmark-head-meta">
                        <div className="bookmark-head-row">
                          <span className="bookmark-title">{item.title}</span>
                          {item.isFeatured ? (
                            <span className="bookmark-pin" title="精选收藏">
                              精选
                            </span>
                          ) : null}
                        </div>
                        <span className="bookmark-host">
                          {hostnameOf(item.url)}
                        </span>
                      </div>
                      <span className="bookmark-arrow" aria-hidden="true">
                        ↗
                      </span>
                    </div>

                    {item.description ? (
                      <p className="bookmark-desc">{item.description}</p>
                    ) : null}

                    {item.tagList.length > 0 ? (
                      <div className="bookmark-footer">
                        <div className="bookmark-tags">
                          {item.tagList.map((tag) => (
                            <span key={tag} className="bookmark-tag">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </a>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
