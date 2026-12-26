"use client";

import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";
import {
  BOOK_STATUS_LABELS,
  BOOK_STATUSES,
  type BookStatusKey,
} from "@/lib/books-meta";
import type { BooksPublicView } from "@/server/modules/books/contracts";
import { ProtectedImage } from "../_components/ProtectedImage";

export function BooksShowcaseClient({ data }: { data: BooksPublicView }) {
  const [statusFilter, setStatusFilter] = useState<"" | BookStatusKey>("");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.items.filter((item) => {
      if (statusFilter && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.review.toLowerCase().includes(q)
      );
    });
  }, [data.items, query, statusFilter]);

  return (
    <div>
      <div className="books-controls">
        <nav className="filter-tabs" aria-label="按阅读状态筛选">
          <button
            type="button"
            className={`filter-tab filter-tab-btn${statusFilter === "" ? " active" : ""}`}
            onClick={() => setStatusFilter("")}
          >
            全部 ({data.total})
          </button>
          {BOOK_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              className={`filter-tab filter-tab-btn${statusFilter === st ? " active" : ""}`}
              onClick={() => setStatusFilter(st)}
            >
              {BOOK_STATUS_LABELS[st]} ({data.counts[st]})
            </button>
          ))}
        </nav>

        <input
          type="search"
          className="books-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="检索书名、作者或书评…"
          aria-label="检索书单"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="empty-sheet">当前筛选下暂无书籍记录。</div>
      ) : (
        <div className="books-grid">
          {filtered.map((item, idx) => (
            <article
              key={item.id}
              className={`book-card stagger-item${item.isPinned ? " is-pinned" : ""}`}
              style={{ "--stagger-i": Math.min(idx, 10) } as CSSProperties}
            >
              <div className="book-card-top">
                <div className="book-cover-box">
                  {item.cover ? (
                    <ProtectedImage
                      src={item.cover}
                      alt={item.title}
                      className="book-cover-img"
                    />
                  ) : (
                    <div className="book-cover-plate" aria-hidden="true">
                      <span className="book-cover-monogram">
                        {item.title.slice(0, 1)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="book-meta-col">
                  <div className="book-badges">
                    <span className={`book-status-badge is-${item.status}`}>
                      {BOOK_STATUS_LABELS[item.status]}
                    </span>
                    {item.category ? (
                      <span className="book-cat-badge">{item.category}</span>
                    ) : null}
                  </div>

                  <h2 className="book-title">
                    {item.externalUrl ? (
                      <a
                        href={item.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {item.title}
                      </a>
                    ) : (
                      item.title
                    )}
                  </h2>

                  {item.author ? (
                    <div className="book-author">{item.author}</div>
                  ) : null}

                  <div className="book-submeta">
                    {item.rating > 0 ? (
                      <span className="book-stars" aria-label={`评分 ${item.rating} / 5`}>
                        {"★".repeat(item.rating)}
                        {"☆".repeat(Math.max(0, 5 - item.rating))}
                      </span>
                    ) : null}
                    {item.progress ? (
                      <span className="book-progress-pill">{item.progress}</span>
                    ) : null}
                    {item.finishedAt ? (
                      <span className="book-date">读毕 {item.finishedAt}</span>
                    ) : item.startedAt ? (
                      <span className="book-date">始读 {item.startedAt}</span>
                    ) : null}
                  </div>
                </div>
              </div>

              {item.quote ? (
                <blockquote className="book-quote">「{item.quote}」</blockquote>
              ) : null}

              {item.review ? (
                <p className="book-review">{item.review}</p>
              ) : null}

              {item.noteHref ? (
                <div className="book-note-link-row">
                  <Link href={item.noteHref} className="book-note-link">
                    读书笔记：{item.noteTitle || item.noteSlug} →
                  </Link>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
