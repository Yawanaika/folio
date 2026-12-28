"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import type { SeriesDto } from "@/server/modules/series/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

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
        <Link href="/series" target="_blank" className="admin-btn admin-btn-sm">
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
            <div className="admin-field">
              <label className="admin-label">封面图 URL（选填）</label>
              <input
                className="admin-input admin-mono"
                value={cover}
                onChange={(e) => setCover(e.target.value)}
                placeholder="/m/..."
              />
            </div>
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
    </div>
  );
}
