"use client";

import Link from "next/link";
import { useRef, useState, type SubmitEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  GripVertical,
  ListOrdered,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import type {
  SeriesAdminChapterDto,
  SeriesDto,
} from "@/server/modules/series/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { AdminImageField } from "../../_components/AdminImageField";
import { AdminModalDialog } from "../../_components/AdminModalDialog";

export function SeriesAdminClient({
  initialItems,
}: {
  initialItems: SeriesDto[];
}) {
  const [items, setItems] = useState<SeriesDto[]>(initialItems);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [cover, setCover] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isVisible, setIsVisible] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  // Series chapter ordering workbench modal
  const [orderingSeries, setOrderingSeries] = useState<SeriesDto | null>(null);
  const [chapters, setChapters] = useState<SeriesAdminChapterDto[]>([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [chaptersError, setChaptersError] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const chaptersReqIdRef = useRef(0);
  const chaptersAbortRef = useRef<AbortController | null>(null);

  function closeChapterWorkbench() {
    chaptersAbortRef.current?.abort();
    chaptersAbortRef.current = null;
    chaptersReqIdRef.current += 1;
    setOrderingSeries(null);
    setChaptersError(null);
    setChaptersLoading(false);
  }

  async function openChapterWorkbench(item: SeriesDto) {
    chaptersAbortRef.current?.abort();
    const ac = new AbortController();
    chaptersAbortRef.current = ac;
    const reqId = ++chaptersReqIdRef.current;

    setOrderingSeries(item);
    setChapters([]);
    setChaptersError(null);
    setChaptersLoading(true);
    setNotice(null);
    try {
      const res = await adminApi.get<{
        seriesId: number;
        items: SeriesAdminChapterDto[];
      }>(`/api/admin/series/${item.id}/posts`, { signal: ac.signal });
      if (reqId !== chaptersReqIdRef.current) return;
      setChapters(res.items);
    } catch (err) {
      if (reqId !== chaptersReqIdRef.current || ac.signal.aborted) return;
      setChaptersError(getApiErrorMessage(err, "加载专栏章节失败"));
    } finally {
      if (reqId === chaptersReqIdRef.current) {
        setChaptersLoading(false);
      }
    }
  }

  function moveChapter(fromIdx: number, toIdx: number) {
    if (toIdx < 0 || toIdx >= chapters.length || fromIdx === toIdx) return;
    setChapters((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      if (moved) next.splice(toIdx, 0, moved);
      return next;
    });
  }

  async function saveChapterOrder() {
    if (!orderingSeries || savingOrder) return;
    setSavingOrder(true);
    setChaptersError(null);
    setNotice(null);
    try {
      const res = await adminApi.put<{
        seriesId: number;
        items: SeriesAdminChapterDto[];
      }>(`/api/admin/series/${orderingSeries.id}/posts`, {
        orderedPostIds: chapters.map((c) => c.id),
      });
      setChapters(res.items);
      const savedTitle = orderingSeries.title;
      closeChapterWorkbench();
      await reload();
      setNotice({
        type: "ok",
        text: `已保存专栏「${savedTitle}」的章节顺序（共 ${res.items.length} 篇）`,
      });
    } catch (err) {
      setChaptersError(getApiErrorMessage(err, "保存章节顺序失败"));
    } finally {
      setSavingOrder(false);
    }
  }

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setSlug("");
    setDescription("");
    setCover("");
    setSortOrder("0");
    setIsVisible(true);
  }

  function startEdit(item: SeriesDto) {
    setEditingId(item.id);
    setTitle(item.title);
    setSlug(item.slug);
    setDescription(item.description);
    setCover(item.cover);
    setSortOrder(String(item.sortOrder));
    setIsVisible(item.isVisible);
    setNotice(null);
  }

  async function reload() {
    const res = await adminApi.get<{ items: SeriesDto[] }>("/api/admin/series");
    setItems(res.items);
  }

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const payload = {
        title: title.trim(),
        slug: slug.trim() || undefined,
        description: description.trim(),
        cover: cover.trim(),
        sortOrder: Number.parseInt(sortOrder, 10) || 0,
        isVisible,
      };
      if (editingId) {
        await adminApi.patch(`/api/admin/series/${editingId}`, payload);
        setNotice({ type: "ok", text: "专栏已更新" });
      } else {
        await adminApi.post("/api/admin/series", payload);
        setNotice({ type: "ok", text: "专栏已创建" });
      }
      resetForm();
      await reload();
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "保存专栏失败") });
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(item: SeriesDto) {
    if (!window.confirm(`确认删除专栏《${item.title}》？关联文章不会被删除。`)) {
      return;
    }
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/series/${item.id}`);
      if (editingId === item.id) resetForm();
      await reload();
      setNotice({ type: "ok", text: "专栏已删除" });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "删除失败") });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">专栏连载</h1>
          <p className="admin-subtitle">
            将多篇长文或笔记编纂为有序系列，文章页将自动展示连载目录与上下章导航
          </p>
        </div>
        <Link
          href="/series"
          target="_blank"
          rel="noopener noreferrer"
          className="admin-btn admin-btn-sm"
        >
          <BookOpen size={14} />
          <span>预览前台专栏</span>
        </Link>
      </header>

      <AdminNoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="admin-two-col">
        <section className="admin-card">
          <h2 className="admin-card-title">
            {editingId ? `编辑专栏 #${editingId}` : "新建专栏"}
          </h2>
          <form onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="admin-field">
              <label className="admin-label">专栏名称 *</label>
              <input
                className="admin-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：SQLite 单体架构手记"
                required
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">Slug（留空自动生成）</label>
              <input
                className="admin-input admin-mono"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="sqlite-monolith-notes"
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">简介</label>
              <textarea
                className="admin-textarea"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="简述专栏主题与阅读路线…"
              />
            </div>
            <AdminImageField
              label="封面图 URL（选填）"
              value={cover}
              onChange={setCover}
              placeholder="/m/... 或 https://..."
              onError={(msg) => setNotice({ type: "error", text: msg })}
            />
            <div className="admin-grid-2">
              <div className="admin-field">
                <label className="admin-label">排序权重（越小越靠前）</label>
                <input
                  type="number"
                  className="admin-input admin-mono"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                />
              </div>
              <div className="admin-field" style={{ justifyContent: "flex-end" }}>
                <label className="admin-checkbox">
                  <input
                    type="checkbox"
                    checked={isVisible}
                    onChange={(e) => setIsVisible(e.target.checked)}
                  />
                  <span>前台公开展示</span>
                </label>
              </div>
            </div>
            <div className="admin-actions">
              <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                <Plus size={14} />
                <span>{saving ? "保存中…" : editingId ? "保存修改" : "创建专栏"}</span>
              </button>
              {editingId ? (
                <button type="button" className="admin-btn" onClick={resetForm}>
                  取消编辑
                </button>
              ) : null}
            </div>
          </form>
        </section>

        <section className="admin-card">
          <h2 className="admin-card-title">全部专栏 ({items.length})</h2>
          {items.length === 0 ? (
            <div className="admin-empty">暂无专栏，在左侧创建后可在文章编辑页关联章节。</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>专栏</th>
                    <th>章节</th>
                    <th>状态</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.title}</div>
                        <div className="admin-mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                          /series/{item.slug}
                        </div>
                      </td>
                      <td className="admin-num">{item.postCount}</td>
                      <td>
                        <span className={`admin-badge${item.isVisible ? " admin-badge-ok" : ""}`}>
                          {item.isVisible ? "公开" : "隐藏"}
                        </span>
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            onClick={() => void openChapterWorkbench(item)}
                            title="调整该专栏下的文章章节顺序"
                          >
                            <ListOrdered size={13} />
                            <span>排章节</span>
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            onClick={() => startEdit(item)}
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            aria-label={`删除专栏 ${item.title}`}
                            title="删除专栏"
                            onClick={() => void onDelete(item)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <AdminModalDialog
        open={orderingSeries !== null}
        title={orderingSeries ? `章节排序：${orderingSeries.title}` : "章节排序"}
        subtitle="支持拖拽条目或点击上下箭头调整阅读顺序，保存后立即写入各篇 seriesOrder"
        size="lg"
        onClose={closeChapterWorkbench}
      >
        {chaptersError ? (
          <div role="alert" className="admin-banner admin-banner-error" style={{ marginBottom: 12 }}>
            <span>{chaptersError}</span>
          </div>
        ) : null}
        {chaptersLoading ? (
          <div className="admin-empty">正在加载专栏章节…</div>
        ) : chapters.length === 0 ? (
          chaptersError ? null : (
            <div className="admin-empty">
              该专栏下暂无关联文章或笔记，请在文章编辑页选择此专栏。
            </div>
          )
        ) : (
          <>
            <ol className="admin-series-order-list">
              {chapters.map((ch, idx) => (
                <li
                  key={ch.id}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx !== null) moveChapter(dragIdx, idx);
                    setDragIdx(null);
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  className={`admin-series-order-item${dragIdx === idx ? " is-dragging" : ""}`}
                >
                  <span className="admin-series-order-grip" aria-hidden="true">
                    <GripVertical size={14} />
                  </span>
                  <span className="admin-num admin-series-order-num">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Link
                      href={`/admin/posts/${ch.id}`}
                      style={{ fontWeight: 600 }}
                    >
                      {ch.title}
                    </Link>
                    <div className="admin-help admin-mono">
                      {ch.kind === "note" ? "笔记" : "文章"} · {ch.slug} ·{" "}
                      {ch.status === "published" ? "已发布" : ch.status}
                    </div>
                  </div>
                  <div style={{ display: "inline-flex", gap: 4 }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      disabled={idx === 0}
                      aria-label={`上移章节 ${ch.title}`}
                      onClick={() => moveChapter(idx, idx - 1)}
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      disabled={idx === chapters.length - 1}
                      aria-label={`下移章节 ${ch.title}`}
                      onClick={() => moveChapter(idx, idx + 1)}
                    >
                      <ArrowDown size={12} />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                marginTop: 14,
              }}
            >
              <button
                type="button"
                className="admin-btn"
                onClick={() => setOrderingSeries(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                disabled={savingOrder}
                onClick={() => void saveChapterOrder()}
              >
                <Save size={13} />
                <span>{savingOrder ? "保存中…" : "保存章节顺序"}</span>
              </button>
            </div>
          </>
        )}
      </AdminModalDialog>
    </div>
  );
}
