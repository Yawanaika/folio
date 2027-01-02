"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type SubmitEvent } from "react";
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/search-constants";
import type { SearchResult } from "@/server/modules/search/contracts";
import { formatEditorialDate, hostnameOf, postHref } from "../_components/format";

type SearchFilterKind =
  | ""
  | "article"
  | "bookmark"
  | "memo"
  | "project"
  | "anime"
  | "album"
  | "book"
  | "series"
  | "game";

const KIND_TABS: Array<{ key: SearchFilterKind; label: string }> = [
  { key: "", label: "全部" },
  { key: "article", label: "文章/笔记" },
  { key: "series", label: "专栏" },
  { key: "book", label: "书单" },
  { key: "memo", label: "碎碎念" },
  { key: "bookmark", label: "书签" },
  { key: "project", label: "项目" },
  { key: "anime", label: "动漫" },
  { key: "album", label: "相册" },
  { key: "game", label: "游戏" },
];

const KIND_LABELS: Record<string, string> = {
  post: "长文",
  note: "笔记",
  page: "页面",
  series: "专栏",
  book: "书单",
  bookmark: "书签",
  memo: "碎碎念",
  project: "项目",
  anime: "动漫",
  album: "相册",
  game: "游戏",
};

export function SearchClient({
  initialQuery,
  initialKind = "",
  initialResult = null,
  initialError = null,
}: {
  initialQuery: string;
  initialKind?: SearchFilterKind;
  initialResult?: SearchResult | null;
  initialError?: string | null;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [kind, setKind] = useState<SearchFilterKind>(initialKind);
  const [result, setResult] = useState<SearchResult | null>(initialResult);
  const [loading, setLoading] = useState(
    () => Boolean(initialQuery.trim()) && !initialResult && !initialError,
  );
  const [error, setError] = useState<string | null>(initialError);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const runSearch = useCallback(
    async (term: string, filterKind: SearchFilterKind) => {
      abortRef.current?.abort();
      const cleaned = term.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
      if (!cleaned) {
        abortRef.current = null;
        setLoading(false);
        setError(null);
        setResult(null);
        return;
      }
      if (cleaned.length > MAX_SEARCH_QUERY_LENGTH) {
        abortRef.current = null;
        setLoading(false);
        setResult(null);
        setError(`搜索关键词不能超过 ${MAX_SEARCH_QUERY_LENGTH} 个字符`);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ q: cleaned, limit: "30" });
        if (filterKind) params.set("kind", filterKind);
        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          if (!controller.signal.aborted) {
            setResult(null);
            if (res.status === 400 || res.status === 422) {
              const errBody = (await res.json().catch(() => null)) as {
                error?: { message?: string };
              } | null;
              setError(
                errBody?.error?.message ||
                  `搜索关键词不能超过 ${MAX_SEARCH_QUERY_LENGTH} 个字符`,
              );
            } else {
              setError("搜索服务暂时不可用");
            }
          }
          return;
        }
        const data = (await res.json()) as SearchResult;
        if (!controller.signal.aborted) {
          setResult(data);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setResult(null);
          setError(err instanceof Error ? err.message : "搜索失败");
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const cleaned = initialQuery.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
    if (!cleaned || initialResult || initialError) return;
    if (cleaned.length > MAX_SEARCH_QUERY_LENGTH) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const params = new URLSearchParams({ q: cleaned, limit: "30" });
    if (initialKind) params.set("kind", initialKind);
    void fetch(`/api/search?${params.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          if (res.status === 400 || res.status === 422) {
            const errBody = (await res.json().catch(() => null)) as {
              error?: { message?: string };
            } | null;
            throw new Error(
              errBody?.error?.message ||
                `搜索关键词不能超过 ${MAX_SEARCH_QUERY_LENGTH} 个字符`,
            );
          }
          throw new Error("搜索服务暂时不可用");
        }
        return res.json() as Promise<SearchResult>;
      })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setResult(null);
          setError(err instanceof Error ? err.message : "搜索失败");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => {
      controller.abort();
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    };
  }, [initialError, initialKind, initialQuery, initialResult]);

  function syncSearchUrl(term: string, filterKind: SearchFilterKind) {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    const cleaned = term.trim();
    if (cleaned) params.set("q", cleaned);
    if (filterKind) params.set("kind", filterKind);
    const qs = params.toString();
    const nextUrl = qs ? `/search?${qs}` : "/search";
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    syncSearchUrl(query, kind);
    void runSearch(query, kind);
  }

  function onSwitchKind(nextKind: SearchFilterKind) {
    setKind(nextKind);
    syncSearchUrl(query, nextKind);
    void runSearch(query, nextKind);
  }

  return (
    <div>
      <form className="search-form" onSubmit={onSubmit} role="search">
        <input
          type="search"
          className="search-input"
          placeholder="输入关键词检索文章、笔记、碎碎念、书签、项目、动漫与相册…"
          maxLength={MAX_SEARCH_QUERY_LENGTH}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="站内搜索"
        />
        <button type="submit" className="search-submit" disabled={loading}>
          {loading ? "检索中…" : "检索"}
        </button>
      </form>

      <nav className="filter-tabs" aria-label="按内容类型筛选">
        {KIND_TABS.map((tab) => (
          <button
            key={tab.key || "all"}
            type="button"
            className={`filter-tab filter-tab-btn${kind === tab.key ? " active" : ""}`}
            onClick={() => onSwitchKind(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {error ? <div className="empty-sheet">{error}</div> : null}

      {result ? (
        <div>
          <p className="meta-line" style={{ marginBottom: 20 }}>
            <span>
              关于「{result.query}」找到 {result.total} 条结果
            </span>
          </p>

          {result.items.length === 0 ? (
            <div className="empty-sheet">未找到匹配的站内内容，换个关键词试试。</div>
          ) : (
            <ul className="entry-list">
              {result.items.map((item) => {
                const isExternalBookmark = item.kind === "bookmark" && Boolean(item.url);
                const internalHref =
                  item.kind === "post" || item.kind === "note"
                    ? postHref(item.kind, item.slug)
                    : item.url || "/";
                const kindLabel = KIND_LABELS[item.kind] ?? "内容";
                return (
                  <li key={`${item.kind}-${item.id}`} className="entry-item">
                    <div>
                      <h2 className="entry-title">
                        {isExternalBookmark && item.url ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {item.title} ↗
                          </a>
                        ) : (
                          <Link href={internalHref}>{item.title}</Link>
                        )}
                      </h2>
                      {item.snippet ? (
                        <p
                          className="entry-summary search-snippet"
                          dangerouslySetInnerHTML={{ __html: item.snippet }}
                        />
                      ) : null}
                      <div className="meta-line">
                        <span>
                          {item.category && item.category !== kindLabel
                            ? `${kindLabel} · ${item.category}`
                            : kindLabel}
                        </span>
                        {isExternalBookmark && item.url ? (
                          <>
                            <span className="meta-sep">/</span>
                            <span>{hostnameOf(item.url)}</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <time className="entry-date">
                      {formatEditorialDate(item.publishedAt)}
                    </time>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
