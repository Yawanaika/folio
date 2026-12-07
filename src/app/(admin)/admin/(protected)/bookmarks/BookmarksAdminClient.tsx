"use client";

import { useRef, useState, type FormEvent } from "react";
import { ImagePlus, Plus, Star, Trash2 } from "lucide-react";
import { adminApi, ApiClientError } from "@/lib/admin-api";
import type { BookmarkDto } from "@/server/modules/bookmarks/contracts";
import type { MediaDto } from "@/server/modules/media/contracts";

export function BookmarksAdminClient({
  initialItems,
}: {
  initialItems: BookmarkDto[];
}) {
  const iconRef = useRef<HTMLInputElement | null>(null);
  const [items, setItems] = useState<BookmarkDto[]>(initialItems);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState("开发工具");
  const [tags, setTags] = useState("");
  const [icon, setIcon] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isFeatured, setIsFeatured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  async function refresh() {
    const res = await adminApi.get<{ items: BookmarkDto[] }>(
      "/api/admin/bookmarks",
    );
    setItems(res.items);
  }

  async function onUploadIcon(file: File) {
    setUploading(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setIcon(uploaded.url);
      setNotice({ type: "ok", text: "图标已上传至自建图床" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "上传失败",
      });
    } finally {
      setUploading(false);
    }
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      await adminApi.post("/api/admin/bookmarks", {
        title,
        url,
        category: category.trim() || "常用",
        tags,
        icon,
        description,
        sortOrder: Number(sortOrder) || 0,
        isFeatured,
        isVisible: true,
      });
      setTitle("");
      setUrl("");
      setTags("");
      setIcon("");
      setDescription("");
      setSortOrder("0");
      setIsFeatured(false);
      await refresh();
      setNotice({ type: "ok", text: "书签已添加并同步至全局搜索索引" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "添加书签失败",
      });
    } finally {
      setBusy(false);
    }
  }

  async function onToggleFeatured(item: BookmarkDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/bookmarks/${item.id}`, {
        isFeatured: !item.isFeatured,
      });
      await refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "更新失败",
      });
    }
  }

  async function onToggleVisible(item: BookmarkDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/bookmarks/${item.id}`, {
        isVisible: !item.isVisible,
      });
      await refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "更新失败",
      });
    }
  }

  async function onDelete(item: BookmarkDto) {
    if (!window.confirm(`确认删除书签「${item.title}」？`)) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/bookmarks/${item.id}`);
      await refresh();
      setNotice({ type: "ok", text: `已删除书签「${item.title}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "删除失败",
      });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">书签收藏</h1>
          <p className="admin-subtitle">
            维护前台「书签」页面的分类链接收藏，公开书签会自动加入全局搜索索引
          </p>
        </div>
      </header>

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">新增书签</h2>
        <form onSubmit={onCreate} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">书签标题</label>
            <input
              className="admin-input"
              required
              placeholder="如：SQLite FTS5 官方文档"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">链接地址</label>
            <input
              className="admin-input admin-mono"
              required
              placeholder="https://..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">分类</label>
            <input
              className="admin-input"
              placeholder="如：开发工具 / 设计灵感 / 常用文档"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">标签（逗号分隔，可选）</label>
            <input
              className="admin-input"
              placeholder="如：SQLite, 性能, 工具"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">图标 URL（可选）</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="admin-input admin-mono"
                placeholder="https://..."
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                disabled={uploading}
                onClick={() => iconRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploading ? "上传中…" : "上传"}</span>
              </button>
              <input
                ref={iconRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadIcon(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
          <div className="admin-field">
            <label className="admin-label">排序值</label>
            <input
              type="number"
              className="admin-input admin-mono"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">简介 / 推荐理由</label>
            <input
              className="admin-input"
              placeholder="一句话说明这个网站值得收藏的原因…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="admin-form-span-2">
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
              />
              <span>设为精选书签（优先置顶展示）</span>
            </label>
          </div>
          <div className="admin-form-span-2">
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={busy}
            >
              <Plus size={14} />
              <span>{busy ? "添加中…" : "添加书签"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">书签列表 ({items.length})</h2>
        {items.length === 0 ? (
          <div className="admin-empty">暂无书签。</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>标题 / 网址</th>
                  <th>分类</th>
                  <th>精选</th>
                  <th>状态</th>
                  <th>排序</th>
                  <th style={{ textAlign: "right" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.title}</div>
                      <div
                        className="admin-mono"
                        style={{ fontSize: 11, color: "var(--ink-muted)" }}
                      >
                        {item.url}
                      </div>
                      {item.description ? (
                        <div className="admin-help">{item.description}</div>
                      ) : null}
                    </td>
                    <td className="admin-nowrap">{item.category}</td>
                    <td>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        onClick={() => void onToggleFeatured(item)}
                        aria-label="切换精选"
                      >
                        <Star
                          size={14}
                          fill={item.isFeatured ? "currentColor" : "none"}
                        />
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        style={{ padding: 0 }}
                        onClick={() => void onToggleVisible(item)}
                      >
                        <span
                          className={
                            item.isVisible
                              ? "admin-badge admin-badge-ok"
                              : "admin-badge"
                          }
                        >
                          {item.isVisible ? "公开" : "隐藏"}
                        </span>
                      </button>
                    </td>
                    <td className="admin-num">{item.sortOrder}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        onClick={() => void onDelete(item)}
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
  );
}
