"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { SearchResult } from "@/server/modules/search/contracts";
import { formatEditorialDate, postHref } from "../_components/format";

export function SearchClient({ initialQuery }: { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runSearch(term: string) {
    const cleaned = term.trim();
    if (!cleaned) {
      setResult(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(cleaned)}&limit=30`,
      );
      if (!res.ok) {
        throw new Error("搜索服务暂时不可用");
      }
      const data = (await res.json()) as SearchResult;
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "搜索失败");
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSearch(query);
  }

  return (
    <div>
      <form className="search-form" onSubmit={onSubmit} role="search">
        <input
          type="search"
          className="search-input"
          placeholder="输入关键词检索文章与笔记…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="站内搜索"
        />
        <button type="submit" className="search-submit" disabled={loading}>
          {loading ? "检索中…" : "检索"}
        </button>
      </form>

      {error ? <div className="empty-sheet">{error}</div> : null}

      {result ? (
        <div>
          <p className="meta-line" style={{ marginBottom: 20 }}>
            <span>
              关于「{result.query}」找到 {result.total} 条结果
            </span>
          </p>

          {result.items.length === 0 ? (
            <div className="empty-sheet">未找到匹配的文章或笔记，换个关键词试试。</div>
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
                    {item.snippet ? (
                      <p
                        className="entry-summary search-snippet"
                        dangerouslySetInnerHTML={{ __html: item.snippet }}
                      />
                    ) : null}
                    <div className="meta-line">
                      <span>{item.kind === "note" ? "数字花园笔记" : "长文"}</span>
                    </div>
                  </div>
                  <time className="entry-date">
                    {formatEditorialDate(item.publishedAt)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
