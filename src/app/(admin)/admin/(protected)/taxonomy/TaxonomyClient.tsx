"use client";

import { useState, type SubmitEvent } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { adminApi, getApiErrorMessage, toSlugCandidate } from "@/lib/admin-api";
import type { CategoryDto, TagDto } from "@/server/modules/taxonomy";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

interface TaxonomyClientProps {
  initialCategories: CategoryDto[];
  initialTags: TagDto[];
}

export function TaxonomyClient({
  initialCategories,
  initialTags,
}: TaxonomyClientProps) {
  const [categories, setCategories] = useState<CategoryDto[]>(initialCategories);
  const [tags, setTags] = useState<TagDto[]>(initialTags);
  const [notice, setNotice] = useState<AdminNotice>(null);

  // Category form state
  const [catName, setCatName] = useState("");
  const [catSlug, setCatSlug] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [catSort, setCatSort] = useState("0");
  const [catBusy, setCatBusy] = useState(false);

  // Tag form state
  const [tagName, setTagName] = useState("");
  const [tagSlug, setTagSlug] = useState("");
  const [tagBusy, setTagBusy] = useState(false);

  // Inline edit state for category
  const [editCatId, setEditCatId] = useState<number | null>(null);
  const [editCatName, setEditCatName] = useState("");
  const [editCatSlug, setEditCatSlug] = useState("");
  const [editCatDesc, setEditCatDesc] = useState("");
  const [editCatSort, setEditCatSort] = useState("0");
  const [editCatBusy, setEditCatBusy] = useState(false);

  // Inline edit state for tag
  const [editTagId, setEditTagId] = useState<number | null>(null);
  const [editTagName, setEditTagName] = useState("");
  const [editTagSlug, setEditTagSlug] = useState("");
  const [editTagBusy, setEditTagBusy] = useState(false);

  function startEditCategory(cat: CategoryDto) {
    setEditCatId(cat.id);
    setEditCatName(cat.name);
    setEditCatSlug(cat.slug);
    setEditCatDesc(cat.description);
    setEditCatSort(String(cat.sortOrder));
  }

  async function onSaveCategory(id: number) {
    if (editCatBusy) return;
    setEditCatBusy(true);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/categories/${id}`, {
        name: editCatName,
        slug: editCatSlug,
        description: editCatDesc,
        sortOrder: Number(editCatSort) || 0,
      });
      setEditCatId(null);
      await refreshAll();
      setNotice({ type: "ok", text: "分类已更新" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新分类失败"),
      });
    } finally {
      setEditCatBusy(false);
    }
  }

  function startEditTag(item: TagDto) {
    setEditTagId(item.id);
    setEditTagName(item.name);
    setEditTagSlug(item.slug);
  }

  async function onSaveTag(id: number) {
    if (editTagBusy) return;
    setEditTagBusy(true);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/tags/${id}`, {
        name: editTagName,
        slug: editTagSlug,
      });
      setEditTagId(null);
      await refreshAll();
      setNotice({ type: "ok", text: "标签已更新" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新标签失败"),
      });
    } finally {
      setEditTagBusy(false);
    }
  }

  async function refreshAll() {
    const [catRes, tagRes] = await Promise.all([
      adminApi.get<{ items: CategoryDto[] }>("/api/admin/categories"),
      adminApi.get<{ items: TagDto[] }>("/api/admin/tags"),
    ]);
    setCategories(catRes.items);
    setTags(tagRes.items);
  }

  async function onCreateCategory(e: SubmitEvent) {
    e.preventDefault();
    setNotice(null);
    setCatBusy(true);
    try {
      await adminApi.post("/api/admin/categories", {
        name: catName,
        slug: catSlug,
        description: catDesc,
        sortOrder: Number(catSort) || 0,
      });
      setCatName("");
      setCatSlug("");
      setCatDesc("");
      setCatSort("0");
      await refreshAll();
      setNotice({ type: "ok", text: "分类已创建" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "创建分类失败"),
      });
    } finally {
      setCatBusy(false);
    }
  }

  async function onDeleteCategory(item: CategoryDto) {
    if (
      !window.confirm(
        `确认删除分类「${item.name}」？其下文章将变为未分类，不会被删除。`,
      )
    ) {
      return;
    }
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/categories/${item.id}`);
      await refreshAll();
      setNotice({ type: "ok", text: `已删除分类「${item.name}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除分类失败"),
      });
    }
  }

  async function onCreateTag(e: SubmitEvent) {
    e.preventDefault();
    setNotice(null);
    setTagBusy(true);
    try {
      await adminApi.post("/api/admin/tags", {
        name: tagName,
        slug: tagSlug,
      });
      setTagName("");
      setTagSlug("");
      await refreshAll();
      setNotice({ type: "ok", text: "标签已创建" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "创建标签失败"),
      });
    } finally {
      setTagBusy(false);
    }
  }

  async function onDeleteTag(item: TagDto) {
    if (!window.confirm(`确认删除标签「#${item.name}」？`)) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/tags/${item.id}`);
      await refreshAll();
      setNotice({ type: "ok", text: `已删除标签「#${item.name}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除标签失败"),
      });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">分类与标签</h1>
          <p className="admin-subtitle">维护内容组织结构，已发布文章计数自动同步</p>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      <div className="admin-two-col">
        {/* Categories */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>分类 ({categories.length})</span>
          </h2>

          <form
            onSubmit={onCreateCategory}
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 10,
              marginBottom: 18,
              paddingBottom: 16,
              borderBottom: "1px solid var(--border)",
            }}
          >
            <div className="admin-field">
              <label className="admin-label">名称</label>
              <input
                className="admin-input"
                required
                placeholder="如：工程笔记"
                value={catName}
                onChange={(e) => {
                  const next = e.target.value;
                  setCatName(next);
                  if (!catSlug) setCatSlug(toSlugCandidate(next));
                }}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">Slug</label>
              <input
                className="admin-input admin-mono"
                required
                placeholder="engineering"
                value={catSlug}
                onChange={(e) => setCatSlug(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">简介</label>
              <input
                className="admin-input"
                placeholder="可选"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">排序值</label>
              <input
                type="number"
                className="admin-input admin-mono"
                value={catSort}
                onChange={(e) => setCatSort(e.target.value)}
              />
            </div>
            <div style={{ gridColumn: "span 2" }}>
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={catBusy}
              >
                <Plus size={14} />
                <span>{catBusy ? "创建中…" : "新增分类"}</span>
              </button>
            </div>
          </form>

          {categories.length === 0 ? (
            <div className="admin-empty">暂无分类。</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>名称 / Slug</th>
                    <th>排序</th>
                    <th>文章数</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((cat) =>
                    editCatId === cat.id ? (
                      <tr key={cat.id}>
                        <td colSpan={4}>
                          <div className="admin-inline-edit-grid">
                            <input
                              className="admin-input"
                              placeholder="分类名称"
                              value={editCatName}
                              onChange={(e) => setEditCatName(e.target.value)}
                            />
                            <input
                              className="admin-input admin-mono"
                              placeholder="slug"
                              value={editCatSlug}
                              onChange={(e) => setEditCatSlug(e.target.value)}
                            />
                            <input
                              className="admin-input"
                              placeholder="简介（可选）"
                              value={editCatDesc}
                              onChange={(e) => setEditCatDesc(e.target.value)}
                            />
                            <input
                              type="number"
                              className="admin-input admin-mono"
                              placeholder="排序"
                              value={editCatSort}
                              onChange={(e) => setEditCatSort(e.target.value)}
                            />
                          </div>
                          <div style={{ display: "flex", gap: 6, marginTop: 8, justifyContent: "flex-end" }}>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm"
                              onClick={() => setEditCatId(null)}
                            >
                              <X size={12} />
                              <span>取消</span>
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-primary"
                              disabled={editCatBusy}
                              onClick={() => void onSaveCategory(cat.id)}
                            >
                              <Check size={12} />
                              <span>{editCatBusy ? "保存中…" : "保存"}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      <tr key={cat.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{cat.name}</div>
                          <div
                            className="admin-mono"
                            style={{ fontSize: 11, color: "var(--ink-muted)" }}
                          >
                            {cat.slug}
                            {cat.description ? ` · ${cat.description}` : ""}
                          </div>
                        </td>
                        <td className="admin-num">{cat.sortOrder}</td>
                        <td className="admin-num">{cat.postCount}</td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", gap: 6 }}>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm"
                              aria-label={`编辑分类 ${cat.name}`}
                              title="编辑分类"
                              onClick={() => startEditCategory(cat)}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-danger"
                              aria-label={`删除分类 ${cat.name}`}
                              title="删除分类"
                              onClick={() => void onDeleteCategory(cat)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Tags */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>标签 ({tags.length})</span>
          </h2>

          <form
            onSubmit={onCreateTag}
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 10,
              marginBottom: 18,
              paddingBottom: 16,
              borderBottom: "1px solid var(--border)",
            }}
          >
            <div className="admin-field">
              <label className="admin-label">名称</label>
              <input
                className="admin-input"
                required
                placeholder="如：SQLite"
                value={tagName}
                onChange={(e) => {
                  const next = e.target.value;
                  setTagName(next);
                  if (!tagSlug) setTagSlug(toSlugCandidate(next));
                }}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">Slug</label>
              <input
                className="admin-input admin-mono"
                required
                placeholder="sqlite"
                value={tagSlug}
                onChange={(e) => setTagSlug(e.target.value)}
              />
            </div>
            <div style={{ gridColumn: "span 2" }}>
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={tagBusy}
              >
                <Plus size={14} />
                <span>{tagBusy ? "创建中…" : "新增标签"}</span>
              </button>
            </div>
          </form>

          {tags.length === 0 ? (
            <div className="admin-empty">暂无标签。</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>标签 / Slug</th>
                    <th>文章数</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {tags.map((item) =>
                    editTagId === item.id ? (
                      <tr key={item.id}>
                        <td colSpan={3}>
                          <div className="admin-inline-edit-grid">
                            <input
                              className="admin-input"
                              placeholder="标签名称"
                              value={editTagName}
                              onChange={(e) => setEditTagName(e.target.value)}
                            />
                            <input
                              className="admin-input admin-mono"
                              placeholder="slug"
                              value={editTagSlug}
                              onChange={(e) => setEditTagSlug(e.target.value)}
                            />
                          </div>
                          <div style={{ display: "flex", gap: 6, marginTop: 8, justifyContent: "flex-end" }}>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm"
                              onClick={() => setEditTagId(null)}
                            >
                              <X size={12} />
                              <span>取消</span>
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-primary"
                              disabled={editTagBusy}
                              onClick={() => void onSaveTag(item.id)}
                            >
                              <Check size={12} />
                              <span>{editTagBusy ? "保存中…" : "保存"}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>#{item.name}</div>
                          <div
                            className="admin-mono"
                            style={{ fontSize: 11, color: "var(--ink-muted)" }}
                          >
                            {item.slug}
                          </div>
                        </td>
                        <td className="admin-num">{item.postCount}</td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", gap: 6 }}>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm"
                              aria-label={`编辑标签 ${item.name}`}
                              title="编辑标签"
                              onClick={() => startEditTag(item)}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-danger"
                              aria-label={`删除标签 ${item.name}`}
                              title="删除标签"
                              onClick={() => void onDeleteTag(item)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
