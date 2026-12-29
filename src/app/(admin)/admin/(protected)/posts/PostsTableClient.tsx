"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PenLine, Pin, Search, Trash2 } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import type {
  BatchPostsInput,
  BatchPostsResult,
  PaginatedPostsDto,
} from "@/server/modules/posts";
import type { SeriesDto } from "@/server/modules/series/contracts";
import type { CategoryDto } from "@/server/modules/taxonomy";
import { POST_KIND_LABELS, POST_STATUS_META } from "../../_lib/constants";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

const MATURITY_LABELS: Record<string, string> = {
  seedling: "萌芽",
  budding: "成长",
  evergreen: "常青",
};

export function PostsTableClient({
  initialData,
  categories = [],
  seriesList = [],
}: {
  initialData: PaginatedPostsDto;
  categories?: CategoryDto[];
  seriesList?: SeriesDto[];
}) {
  const [data, setData] = useState<PaginatedPostsDto>(initialData);
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminNotice>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchCatId, setBatchCatId] = useState("");
  const [batchSeriesId, setBatchSeriesId] = useState("");
  const didMountRef = useRef(false);
  const requestIdRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingFilterReload = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const loadPosts = useCallback(
    async (opts: {
      page: number;
      kind: string;
      status: string;
      q: string;
    }) => {
      const requestId = ++requestIdRef.current;
      const params = new URLSearchParams({
        page: String(opts.page),
        size: "20",
      });
      if (opts.kind) params.set("kind", opts.kind);
      if (opts.status) params.set("status", opts.status);
      if (opts.q.trim()) params.set("q", opts.q.trim());

      setLoading(true);
      setError(null);
      try {
        const res = await adminApi.get<PaginatedPostsDto>(
          `/api/admin/posts?${params.toString()}`,
        );
        if (requestId === requestIdRef.current) {
          if (res.items.length === 0 && opts.page > 1 && res.total > 0) {
            const fallbackPage = Math.max(1, res.totalPages);
            const fallbackParams = new URLSearchParams(params);
            fallbackParams.set("page", String(fallbackPage));
            const fallbackRes = await adminApi.get<PaginatedPostsDto>(
              `/api/admin/posts?${fallbackParams.toString()}`,
            );
            if (requestId === requestIdRef.current) {
              setPage(fallbackPage);
              setData(fallbackRes);
              setSelectedIds(new Set());
            }
            return;
          }
          setData(res);
          setSelectedIds(new Set());
        }
      } catch (err) {
        if (requestId === requestIdRef.current) {
          setError(getApiErrorMessage(err, "加载内容失败"));
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      debounceTimerRef.current = null;
      setPage(1);
      void loadPosts({ page: 1, kind, status, q });
    }, 220);
    debounceTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (debounceTimerRef.current === timer) {
        debounceTimerRef.current = null;
      }
    };
  }, [kind, loadPosts, q, status]);

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const allSelected =
    data.items.length > 0 &&
    data.items.every((item) => selectedIds.has(item.id));

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(data.items.map((i) => i.id)));
    }
  }

  async function runBatch(
    action: BatchPostsInput["action"],
    extra: Partial<Pick<BatchPostsInput, "categoryId" | "seriesId">> = {},
  ) {
    const ids = [...selectedIds];
    if (ids.length === 0 || batchBusy) return;
    if (
      action === "delete" &&
      !window.confirm(`确认永久删除选中的 ${ids.length} 篇内容？此操作不可撤销。`)
    ) {
      return;
    }
    clearPendingFilterReload();
    setBatchBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await adminApi.post<BatchPostsResult>("/api/admin/posts/batch", {
        ids,
        action,
        ...extra,
      });
      setSelectedIds(new Set());
      await loadPosts({ page, kind, status, q });
      setNotice({
        type: "ok",
        text: `批量操作完成，共处理 ${res.affected} 篇内容`,
      });
    } catch (err) {
      setError(getApiErrorMessage(err, "批量操作失败"));
    } finally {
      setBatchBusy(false);
    }
  }

  async function onDelete(id: number, title: string) {
    if (!window.confirm(`确认删除《${title}》？此操作不可撤销。`)) return;
    clearPendingFilterReload();
    setDeletingId(id);
    setError(null);
    try {
      await adminApi.delete(`/api/admin/posts/${id}`);
      const nextPage = data.items.length <= 1 && page > 1 ? page - 1 : page;
      setPage(nextPage);
      await loadPosts({ page: nextPage, kind, status, q });
    } catch (err) {
      setError(getApiErrorMessage(err, "删除失败"));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">内容管理</h1>
          <p className="admin-subtitle">
            统一管理博客长文、数字花园笔记与独立页面
          </p>
        </div>
        <div className="admin-actions">
          <Link href="/admin/posts/new" className="admin-btn admin-btn-primary">
            <PenLine size={14} />
            <span>新建内容</span>
          </Link>
        </div>
      </header>

      {error ? (
        <div className="admin-banner admin-banner-error">
          <span>{error}</span>
        </div>
      ) : null}

      <AdminNoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="admin-card">
        <div className="admin-toolbar">
          <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
            <Search
              size={14}
              style={{
                position: "absolute",
                left: 10,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--ink-muted)",
              }}
            />
            <input
              className="admin-input"
              style={{ paddingLeft: 32 }}
              placeholder="搜索标题或 Slug…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <select
            className="admin-select"
            style={{ width: 130 }}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(1);
            }}
          >
            <option value="">全部类型</option>
            <option value="post">长文</option>
            <option value="note">花园笔记</option>
            <option value="page">独立页</option>
          </select>

          <select
            className="admin-select"
            style={{ width: 130 }}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">全部状态</option>
            <option value="published">已发布</option>
            <option value="draft">草稿</option>
            <option value="scheduled">定时发布</option>
            <option value="archived">归档</option>
          </select>

          <span className="admin-help" style={{ marginLeft: "auto" }}>
            {loading ? "加载中…" : `共 ${data.total} 篇`}
          </span>
        </div>

        {selectedIds.size > 0 ? (
          <div className="admin-batch-bar">
            <span className="admin-help">
              已选 <strong>{selectedIds.size}</strong> 篇
            </span>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-primary"
              disabled={batchBusy}
              onClick={() => void runBatch("publish")}
            >
              批量发布
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={batchBusy}
              onClick={() => void runBatch("draft")}
            >
              转为草稿
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={batchBusy}
              onClick={() => void runBatch("archive")}
            >
              归档下线
            </button>
            {categories.length > 0 ? (
              <div style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                <select
                  className="admin-select"
                  style={{ width: 130, height: 30, fontSize: 12 }}
                  value={batchCatId}
                  onChange={(e) => setBatchCatId(e.target.value)}
                  aria-label="选择批量目标分类"
                >
                  <option value="">移出分类</option>
                  {categories.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  disabled={batchBusy}
                  onClick={() =>
                    void runBatch("setCategory", {
                      categoryId: batchCatId ? Number(batchCatId) : null,
                    })
                  }
                >
                  应用分类
                </button>
              </div>
            ) : null}
            {seriesList.length > 0 ? (
              <div style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                <select
                  className="admin-select"
                  style={{ width: 140, height: 30, fontSize: 12 }}
                  value={batchSeriesId}
                  onChange={(e) => setBatchSeriesId(e.target.value)}
                  aria-label="选择批量目标专栏"
                >
                  <option value="">移出专栏</option>
                  {seriesList.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  disabled={batchBusy}
                  onClick={() =>
                    void runBatch("setSeries", {
                      seriesId: batchSeriesId ? Number(batchSeriesId) : null,
                    })
                  }
                >
                  归入专栏
                </button>
              </div>
            ) : null}
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-danger"
              disabled={batchBusy}
              onClick={() => void runBatch("delete")}
            >
              批量删除
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-ghost"
              onClick={() => setSelectedIds(new Set())}
            >
              取消选择
            </button>
          </div>
        ) : null}

        {data.items.length === 0 ? (
          <div className="admin-empty">当前筛选条件下暂无内容。</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      aria-label="全选当前页内容"
                    />
                  </th>
                  <th>标题 / Slug</th>
                  <th>类型</th>
                  <th>分类 / 标签</th>
                  <th>状态</th>
                  <th>字数</th>
                  <th>阅读 / 赞</th>
                  <th>更新时间</th>
                  <th style={{ textAlign: "right" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const st = POST_STATUS_META[item.status] ?? {
                    label: item.status,
                    cls: "admin-badge",
                  };
                  return (
                    <tr key={item.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item.id)}
                          onChange={() => toggleSelect(item.id)}
                          aria-label={`选择 ${item.title}`}
                        />
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          {item.isPinned ? (
                            <Pin size={13} color="var(--brand)" />
                          ) : null}
                          <Link
                            href={`/admin/posts/${item.id}`}
                            style={{ fontWeight: 600 }}
                          >
                            {item.title}
                          </Link>
                        </div>
                        <div
                          className="admin-mono"
                          style={{ fontSize: 11, color: "var(--ink-muted)" }}
                        >
                          {item.kind === "page"
                            ? `/${item.slug}`
                            : `/${item.kind === "note" ? "notes" : "posts"}/${item.slug}`}
                        </div>
                      </td>
                      <td className="admin-nowrap">
                        <div>{POST_KIND_LABELS[item.kind] ?? item.kind}</div>
                        {item.maturity ? (
                          <span className="admin-badge admin-badge-brand">
                            {MATURITY_LABELS[item.maturity] ?? item.maturity}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <div style={{ fontSize: 12 }}>
                          {item.category ? item.category.name : "—"}
                        </div>
                        <div
                          style={{
                            display: "flex",
                            gap: 4,
                            flexWrap: "wrap",
                            marginTop: 3,
                          }}
                        >
                          {item.tags.map((t) => (
                            <span key={t.id} className="admin-badge">
                              #{t.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span className={st.cls}>{st.label}</span>
                      </td>
                      <td className="admin-num">
                        {item.wordCount.toLocaleString("zh-CN")}
                      </td>
                      <td className="admin-num">
                        {item.views} / {item.likes}
                      </td>
                      <td className="admin-num">
                        {formatDateTime(item.updatedAt)}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div
                          style={{
                            display: "inline-flex",
                            gap: 6,
                            alignItems: "center",
                          }}
                        >
                          <Link
                            href={`/admin/posts/${item.id}`}
                            className="admin-btn admin-btn-sm"
                          >
                            编辑
                          </Link>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            aria-label={`删除文章 ${item.title}`}
                            title="删除文章"
                            disabled={deletingId === item.id}
                            onClick={() => onDelete(item.id, item.title)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data.totalPages > 1 ? (
          <div className="admin-pagination">
            <span>
              第 {data.page} / {data.totalPages} 页
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={page <= 1 || loading}
                onClick={() => {
                  clearPendingFilterReload();
                  const next = page - 1;
                  setPage(next);
                  void loadPosts({ page: next, kind, status, q });
                }}
              >
                上一页
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={page >= data.totalPages || loading}
                onClick={() => {
                  clearPendingFilterReload();
                  const next = page + 1;
                  setPage(next);
                  void loadPosts({ page: next, kind, status, q });
                }}
              >
                下一页
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
