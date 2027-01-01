"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import type {
  SearchHit,
  SearchResult,
} from "@/server/modules/search/contracts";
import type { NavTabItem } from "@/server/modules/settings/contracts";
import {
  formatEditorialDate,
  hostnameOf,
  isExternalHref,
  postHref,
} from "./format";
import { useOptionalMusicPlayer } from "./MusicPlayerContext";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navTabs: NavTabItem[];
  onToggleTheme: (origin?: { clientX: number; clientY: number }) => void;
}

type PaletteOption =
  | {
      id: string;
      group: "nav" | "action";
      title: string;
      subtitle: string;
      badge: string;
      href?: string;
      external?: boolean;
      action?: "toggle-theme" | "full-search" | "random-wander" | "toggle-music";
    }
  | {
      id: string;
      group: "hit";
      title: string;
      subtitle: string;
      badge: string;
      date: string;
      snippetHtml: string;
      href: string;
      external: boolean;
    };

const HIT_BADGE_MAP: Record<string, string> = {
  post: "文章",
  note: "笔记",
  page: "页面",
  series: "专栏",
  book: "书单",
  bookmark: "书签",
  memo: "动态",
  project: "项目",
  anime: "动漫",
  album: "相册",
  game: "游戏",
};

function hitToOption(hit: SearchHit): PaletteOption {
  const isBookmark = hit.kind === "bookmark";
  const href =
    isBookmark && hit.url
      ? hit.url
      : hit.kind === "post" || hit.kind === "note"
        ? postHref(hit.kind, hit.slug)
        : hit.url || "/";
  const badge = HIT_BADGE_MAP[hit.kind] ?? "内容";
  return {
    id: `hit-${hit.kind}-${hit.id}`,
    group: "hit",
    title: hit.title,
    subtitle:
      isBookmark && hit.url
        ? hostnameOf(hit.url)
        : hit.category || badge,
    badge,
    date: formatEditorialDate(hit.publishedAt),
    snippetHtml: hit.snippet || "",
    href,
    external: isBookmark && Boolean(hit.url),
  };
}

interface SearchState {
  query: string;
  hits: SearchHit[];
  total: number;
}

const EMPTY_SEARCH: SearchState = {
  query: "",
  hits: [],
  total: 0,
};

function CommandPaletteDialog({
  onClose,
  navTabs,
  onToggleTheme,
}: Omit<CommandPaletteProps, "open">) {
  const router = useRouter();
  const pathname = usePathname();
  const musicPlayer = useOptionalMusicPlayer();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState("");
  const [searchState, setSearchState] = useState<SearchState>(EMPTY_SEARCH);
  const [activeIndex, setActiveIndex] = useState(0);

  const cleanedQuery = query.trim();
  const hasQuery = cleanedQuery.length > 0;
  const searchMatched = hasQuery && searchState.query === cleanedQuery;
  const hits = searchMatched ? searchState.hits : EMPTY_SEARCH.hits;
  const total = searchMatched ? searchState.total : 0;
  const loading = hasQuery && !searchMatched;

  const isMusicPlaying = Boolean(musicPlayer?.playing);
  const currentSongTitle = musicPlayer?.currentSong?.title ?? "";

  // Focus input and lock background scroll while mounted
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Debounced live search against /api/search
  useEffect(() => {
    if (!cleanedQuery) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: cleanedQuery, limit: "8" });
      void fetch(`/api/search?${params.toString()}`, {
        signal: controller.signal,
      })
        .then((res) => (res.ok ? (res.json() as Promise<SearchResult>) : null))
        .then((data) => {
          if (controller.signal.aborted) return;
          setSearchState({
            query: cleanedQuery,
            hits: data?.items ?? [],
            total: data?.total ?? 0,
          });
          setActiveIndex(0);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setSearchState({
            query: cleanedQuery,
            hits: [],
            total: 0,
          });
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cleanedQuery]);

  const options = useMemo<PaletteOption[]>(() => {
    if (cleanedQuery) {
      const hitItems = hits.map(hitToOption);
      return [
        ...hitItems,
        {
          id: "action-full-search",
          group: "action",
          title: `在全文搜索页查看「${cleanedQuery}」`,
          subtitle:
            total > hits.length
              ? `共 ${total} 条匹配结果`
              : "按类型筛选并查看完整结果",
          badge: "搜索页",
          action: "full-search",
        },
      ];
    }

    const quickNavs: PaletteOption[] = [
      {
        id: "nav-home",
        group: "nav",
        title: "返回首页",
        subtitle: "书房封面与精选跨页",
        badge: "首页",
        href: "/",
        external: false,
      },
    ];

    for (const tab of navTabs) {
      if (!tab.enabled || tab.href === "/search" || tab.href === "/") continue;
      const isExternal = isExternalHref(tab.href);
      quickNavs.push({
        id: `nav-${tab.id}`,
        group: "nav",
        title: tab.label,
        subtitle: tab.href,
        badge: isExternal ? "外链" : "栏目",
        href: tab.href,
        external: isExternal,
      });
    }

    quickNavs.push(
      {
        id: "action-wander",
        group: "action",
        title: "随手翻一页 · 随机漫游",
        subtitle: "随机打开书房里的一篇旧文、动态或光影记录",
        badge: "漫游",
        action: "random-wander",
      },
      {
        id: "action-music",
        group: "action",
        title: isMusicPlaying
          ? `暂停书房唱片：${currentSongTitle || "正在播放"}`
          : "播放书房唱片音乐",
        subtitle: isMusicPlaying
          ? "暂停当前背景音乐"
          : "唤起迷你黑胶播放器并开始播放书房歌单",
        badge: "音乐",
        action: "toggle-music",
      },
      {
        id: "action-theme",
        group: "action",
        title: "切换亮色 / 暗色书房模式",
        subtitle: "在晨光宣纸与深夜台灯主题之间切换",
        badge: "主题",
        action: "toggle-theme",
      },
      {
        id: "action-search-page",
        group: "action",
        title: "前往全文搜索页",
        subtitle: "按文章或书签分类深度检索",
        badge: "搜索",
        href: "/search",
        external: false,
      },
    );

    return quickNavs;
  }, [cleanedQuery, currentSongTitle, hits, isMusicPlaying, navTabs, total]);

  const executeOption = useCallback(
    (
      item: PaletteOption | undefined,
      origin?: { clientX: number; clientY: number },
    ) => {
      if (!item) return;
      if (item.group === "action" && item.action === "toggle-theme") {
        onClose();
        onToggleTheme(origin);
        return;
      }
      if (item.group === "action" && item.action === "random-wander") {
        onClose();
        const qs = pathname ? `?exclude=${encodeURIComponent(pathname)}` : "";
        void fetch(`/api/random${qs}`, {
          credentials: "same-origin",
          cache: "no-store",
        })
          .then((res) =>
            res.ok ? (res.json() as Promise<{ href?: string }>) : null,
          )
          .then((data) => {
            if (typeof data?.href === "string" && data.href.startsWith("/")) {
              router.push(data.href);
            } else {
              router.push("/posts");
            }
          })
          .catch(() => {
            router.push("/posts");
          });
        return;
      }
      if (item.group === "action" && item.action === "toggle-music") {
        onClose();
        if (musicPlayer) {
          void musicPlayer.playOrToggle().then((ok) => {
            if (!ok) router.push("/music");
          });
        } else {
          router.push("/music");
        }
        return;
      }
      if (item.group === "action" && item.action === "full-search") {
        onClose();
        router.push(
          cleanedQuery
            ? `/search?q=${encodeURIComponent(cleanedQuery)}`
            : "/search",
        );
        return;
      }
      if (item.href) {
        onClose();
        if (item.external) {
          window.open(item.href, "_blank", "noopener,noreferrer");
        } else {
          router.push(item.href);
        }
      }
    },
    [cleanedQuery, musicPlayer, onClose, onToggleTheme, pathname, router],
  );

  // Global Escape handler so pressing Esc works even after moving focus off the input
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-cmd-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function onQueryChange(nextValue: string) {
    setQuery(nextValue);
    setActiveIndex(0);
    if (!nextValue.trim()) {
      setSearchState(EMPTY_SEARCH);
    }
  }

  function onInputKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev + 1) % options.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      executeOption(options[activeIndex]);
    }
  }

  return createPortal(
    <div
      className="cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="书房快捷检索面板"
      onClick={onClose}
    >
      <div className="cmd-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cmd-input-row">
          <svg
            className="cmd-search-icon"
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.8-3.8" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="folio-cmd-listbox"
            aria-activedescendant={
              options[activeIndex] ? `folio-cmd-opt-${activeIndex}` : undefined
            }
            aria-autocomplete="list"
            className="cmd-input"
            placeholder="检索文章、书签，或快速前往书房栏目…"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={onInputKeyDown}
            aria-label="快捷检索与导航"
          />
          {loading ? (
            <span className="cmd-status" aria-live="polite">
              检索中
            </span>
          ) : (
            <button
              type="button"
              className="cmd-esc-btn"
              onClick={onClose}
              aria-label="关闭命令面板"
            >
              ESC
            </button>
          )}
        </div>

        <div id="folio-cmd-group-label" className="cmd-group-label">
          {hasQuery
            ? hits.length > 0
              ? `检索结果 · 共 ${total} 条`
              : loading
                ? "正在翻阅索引…"
                : "未找到直接匹配条目"
            : "快捷导览与书房指令"}
        </div>

        <div
          ref={listRef}
          id="folio-cmd-listbox"
          className="cmd-list"
          role="listbox"
          aria-labelledby="folio-cmd-group-label"
        >
          {options.map((opt, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={opt.id}
                id={`folio-cmd-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-cmd-index={idx}
                className={`cmd-item${isSelected ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={(e) =>
                  executeOption(opt, {
                    clientX: e.clientX,
                    clientY: e.clientY,
                  })
                }
              >
                <div className="cmd-item-main">
                  <div className="cmd-item-title-row">
                    <span className="cmd-item-title">{opt.title}</span>
                    <span className="cmd-item-badge">{opt.badge}</span>
                  </div>
                  {opt.group === "hit" && opt.snippetHtml ? (
                    <span
                      className="cmd-item-snippet search-snippet"
                      dangerouslySetInnerHTML={{ __html: opt.snippetHtml }}
                    />
                  ) : (
                    <span className="cmd-item-sub">{opt.subtitle}</span>
                  )}
                </div>
                <span className="cmd-item-meta" aria-hidden="true">
                  {opt.group === "hit" && opt.date ? opt.date : "↵"}
                </span>
              </button>
            );
          })}
        </div>

        <footer className="cmd-footer">
          <span className="cmd-hint-group">
            <kbd className="cmd-kbd">↑</kbd>
            <kbd className="cmd-kbd">↓</kbd>
            <span>选择</span>
          </span>
          <span className="cmd-hint-group">
            <kbd className="cmd-kbd">↵</kbd>
            <span>打开</span>
          </span>
          <span className="cmd-hint-group">
            <kbd className="cmd-kbd">ESC</kbd>
            <span>关闭</span>
          </span>
        </footer>
      </div>
    </div>,
    document.querySelector(".site-root") ?? document.body,
  );
}

export function CommandPalette({
  open,
  onClose,
  navTabs,
  onToggleTheme,
}: CommandPaletteProps) {
  if (!open || typeof document === "undefined") {
    return null;
  }

  return (
    <CommandPaletteDialog
      onClose={onClose}
      navTabs={navTabs}
      onToggleTheme={onToggleTheme}
    />
  );
}
