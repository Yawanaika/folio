"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Command, CornerDownLeft, Search, X } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";

export interface AdminCommandPage {
  href: string;
  label: string;
  group: string;
}

interface RemoteHit {
  type: "post" | "book" | "series" | "album";
  id: number;
  title: string;
  subtitle: string;
  href: string;
}

interface PaletteEntry {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  href?: string;
  action?: "toggle-theme" | "open-site";
}

function AdminCommandPaletteBody({
  pages,
  onClose,
  onToggleTheme,
}: {
  pages: AdminCommandPage[];
  onClose: () => void;
  onToggleTheme: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [remoteHits, setRemoteHits] = useState<RemoteHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setSearchError(null);
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
      void adminApi
        .get<{ items: RemoteHit[] }>(`/api/admin/command-search${qs}`, {
          signal: ac.signal,
        })
        .then((res) => {
          if (!cancelled) {
            setRemoteHits(res.items ?? []);
            setActiveIdx(0);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled && !ac.signal.aborted) {
            setRemoteHits([]);
            setSearchError(getApiErrorMessage(err, "搜索内容失败，请稍后重试"));
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, query.trim() ? 160 : 0);

    return () => {
      cancelled = true;
      ac.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const quickActions: PaletteEntry[] = [
      {
        id: "act-new-post",
        title: "新建长文",
        subtitle: "打开 Markdown 写作台新建一篇博客文章",
        badge: "快捷操作",
        href: "/admin/posts/new?kind=post",
      },
      {
        id: "act-new-note",
        title: "新建花园笔记",
        subtitle: "快速创建一条数字花园萌芽笔记",
        badge: "快捷操作",
        href: "/admin/posts/new?kind=note",
      },
      {
        id: "act-theme",
        title: "切换亮色 / 暗色主题",
        subtitle: "即时切换管理后台与站点的深浅色模式",
        badge: "快捷操作",
        action: "toggle-theme",
      },
      {
        id: "act-site",
        title: "打开前台书房首页",
        subtitle: "跳转到公开前台 /",
        badge: "前台",
        action: "open-site",
      },
    ];

    const matchedActions = q
      ? quickActions.filter(
          (a) =>
            a.title.toLowerCase().includes(q) ||
            a.subtitle.toLowerCase().includes(q),
        )
      : quickActions;

    const matchedPages: PaletteEntry[] = pages
      .filter(
        (p) =>
          !q ||
          p.label.toLowerCase().includes(q) ||
          p.group.toLowerCase().includes(q) ||
          p.href.toLowerCase().includes(q),
      )
      .slice(0, q ? 12 : 8)
      .map((p) => ({
        id: `page-${p.href}`,
        title: p.label,
        subtitle: `${p.group} · ${p.href}`,
        badge: "页面",
        href: p.href,
      }));

    const mappedHits: PaletteEntry[] = remoteHits.map((hit) => ({
      id: `hit-${hit.type}-${hit.id}`,
      title: hit.title,
      subtitle: hit.subtitle,
      badge:
        hit.type === "post"
          ? "内容"
          : hit.type === "series"
            ? "专栏"
            : hit.type === "book"
              ? "书单"
              : "影集",
      href: hit.href,
    }));

    return [...matchedActions, ...matchedPages, ...mappedHits];
  }, [pages, query, remoteHits]);

  const safeActiveIdx =
    entries.length === 0 ? 0 : Math.min(activeIdx, entries.length - 1);

  function executeEntry(entry: PaletteEntry) {
    onClose();
    if (entry.action === "toggle-theme") {
      onToggleTheme();
      return;
    }
    if (entry.action === "open-site") {
      router.push("/");
      return;
    }
    if (entry.href) {
      router.push(entry.href);
    }
  }

  function onInputKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (entries.length > 0) {
        setActiveIdx((prev) => (prev + 1) % entries.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (entries.length > 0) {
        setActiveIdx((prev) => (prev - 1 + entries.length) % entries.length);
      }
    } else if (e.key === "Enter") {
      const picked = entries[safeActiveIdx];
      if (picked) {
        e.preventDefault();
        executeEntry(picked);
      }
    }
  }

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-cmdk-idx="${safeActiveIdx}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [safeActiveIdx]);

  return (
    <div className="admin-cmdk-inner">
      <div className="admin-cmdk-input-row">
        <Search size={16} className="admin-cmdk-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          className="admin-cmdk-input"
          placeholder="搜索后台页面、文章/笔记、专栏、书单、影集或快捷命令…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIdx(0);
          }}
          onKeyDown={onInputKeyDown}
          aria-label="后台全局命令搜索"
        />
        <button
          type="button"
          className="admin-btn admin-btn-sm admin-btn-ghost"
          onClick={onClose}
          aria-label="关闭命令面板"
        >
          <X size={14} />
        </button>
      </div>

      <div
        ref={listRef}
        className="admin-cmdk-list"
        role="listbox"
        aria-label="匹配结果"
      >
        {searchError ? (
          <div role="alert" className="admin-banner admin-banner-error" style={{ margin: "8px 12px" }}>
            <span>{searchError}</span>
          </div>
        ) : null}
        {entries.length === 0 ? (
          <div className="admin-empty" style={{ padding: "24px 16px" }}>
            {loading ? "正在检索…" : "未找到匹配的页面或内容。"}
          </div>
        ) : (
          entries.map((entry, idx) => (
            <button
              key={entry.id}
              type="button"
              role="option"
              data-cmdk-idx={idx}
              aria-selected={idx === safeActiveIdx}
              className={`admin-cmdk-item${idx === safeActiveIdx ? " is-active" : ""}`}
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => executeEntry(entry)}
            >
              <div className="admin-cmdk-item-main">
                <span className="admin-cmdk-item-title">{entry.title}</span>
                <span className="admin-cmdk-item-sub">{entry.subtitle}</span>
              </div>
              <span className="admin-badge">{entry.badge}</span>
            </button>
          ))
        )}
      </div>

      <footer className="admin-cmdk-foot">
        <span>
          <Command size={11} style={{ verticalAlign: "-1px" }} /> K 打开 / 关闭
        </span>
        <span>↑ ↓ 选择</span>
        <span>
          <CornerDownLeft size={11} style={{ verticalAlign: "-1px" }} /> 跳转
        </span>
        <span>Esc 退出</span>
      </footer>
    </div>
  );
}

export function AdminCommandPalette({
  open,
  pages,
  onClose,
  onToggleTheme,
}: {
  open: boolean;
  pages: AdminCommandPage[];
  onClose: () => void;
  onToggleTheme: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    const isOutside = (ev: globalThis.PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        ev.clientX < rect.left ||
        ev.clientX > rect.right ||
        ev.clientY < rect.top ||
        ev.clientY > rect.bottom
      );
    };
    let pressed = false;
    const onDown = (ev: globalThis.PointerEvent) => {
      pressed = ev.target === dialog && isOutside(ev);
    };
    const onUp = (ev: globalThis.PointerEvent) => {
      if (pressed && ev.target === dialog && isOutside(ev)) dialog.close();
      pressed = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="admin-cmdk-dialog"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog) dialog.returnValue = "";
        if (open) onCloseRef.current();
      }}
    >
      <h2 id={titleId} className="admin-sr-only">
        后台全局命令面板
      </h2>
      {open ? (
        <AdminCommandPaletteBody
          pages={pages}
          onClose={onClose}
          onToggleTheme={onToggleTheme}
        />
      ) : null}
    </dialog>
  );
}
