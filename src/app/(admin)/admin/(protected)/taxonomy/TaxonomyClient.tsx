"use client";

import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { adminApi, ApiClientError, toSlugCandidate } from "@/lib/admin-api";
import type { CategoryDto, TagDto } from "@/server/modules/taxonomy";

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
  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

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

  async function refreshAll() {
    const [catRes, tagRes] = await Promise.all([
      adminApi.get<{ items: CategoryDto[] }>("/api/admin/categories"),
      adminApi.get<{ items: TagDto[] }>("/api/admin/tags"),
    ]);
    setCategories(catRes.items);
    setTags(tagRes.items);
  }

  async function onCreateCategory(e: FormEvent) {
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
        text: err instanceof ApiClientError ? err.message : "创建分类失败",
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
        text: err instanceof ApiClientError ? err.message : "删除分类失败",
      });
    }
  }

  async function onCreateTag(e: FormEvent) {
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
        text: err instanceof ApiClientError ? err.message : "创建标签失败",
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
        text: err instanceof ApiClientError ? err.message : "删除标签失败",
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

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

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
                  {categories.map((cat) => (
                    <tr key={cat.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{cat.name}</div>
                        <div
                          className="admin-mono"
                          style={{ fontSize: 11, color: "var(--ink-muted)" }}
                        >
                          {cat.slug}
                        </div>
                      </td>
                      <td className="admin-num">{cat.sortOrder}</td>
                      <td className="admin-num">{cat.postCount}</td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          onClick={() => void onDeleteCategory(cat)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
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
                  {tags.map((item) => (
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
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          onClick={() => void onDeleteTag(item)}
                        >
                          <Trash2 size={13} />
                        </button>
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
