"use client";

import { useRef, useState, type FormEvent } from "react";
import { ImagePlus, Pencil, Plus, Save, Star, Trash2, X } from "lucide-react";
import { adminApi, ApiClientError } from "@/lib/admin-api";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  type ProjectDto,
  type ProjectStatus,
} from "@/server/modules/projects/contracts";

export function ProjectsAdminClient({
  initialItems,
}: {
  initialItems: ProjectDto[];
}) {
  const coverRef = useRef<HTMLInputElement | null>(null);
  const [items, setItems] = useState<ProjectDto[]>(initialItems);
  const [editingId, setEditingId] = useState<number | null>(null);

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [cover, setCover] = useState("");
  const [demoUrl, setDemoUrl] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [techStack, setTechStack] = useState("");
  const [status, setStatus] = useState<ProjectStatus>("active");
  const [period, setPeriod] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isFeatured, setIsFeatured] = useState(false);
  const [isVisible, setIsVisible] = useState(true);

  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  async function refresh() {
    const res = await adminApi.get<{ items: ProjectDto[] }>(
      "/api/admin/projects",
    );
    setItems(res.items);
  }

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setSlug("");
    setTagline("");
    setDescription("");
    setCover("");
    setDemoUrl("");
    setRepoUrl("");
    setTechStack("");
    setStatus("active");
    setPeriod("");
    setSortOrder("0");
    setIsFeatured(false);
    setIsVisible(true);
  }

  function startEdit(item: ProjectDto) {
    setNotice(null);
    setEditingId(item.id);
    setTitle(item.title);
    setSlug(item.slug);
    setTagline(item.tagline);
    setDescription(item.description);
    setCover(item.cover);
    setDemoUrl(item.demoUrl);
    setRepoUrl(item.repoUrl);
    setTechStack(item.techStack);
    setStatus(item.status);
    setPeriod(item.period);
    setSortOrder(String(item.sortOrder));
    setIsFeatured(item.isFeatured);
    setIsVisible(item.isVisible);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function onUploadCover(file: File) {
    setUploading(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setCover(uploaded.url);
      setNotice({ type: "ok", text: "项目封面已上传至自建图床" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "上传失败",
      });
    } finally {
      setUploading(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    const payload = {
      title: title.trim(),
      slug: slug.trim(),
      tagline: tagline.trim(),
      description: description.trim(),
      cover: cover.trim(),
      demoUrl: demoUrl.trim(),
      repoUrl: repoUrl.trim(),
      techStack: techStack.trim(),
      status,
      period: period.trim(),
      isFeatured,
      sortOrder: Number(sortOrder) || 0,
      isVisible,
    };

    try {
      if (editingId !== null) {
        await adminApi.patch(`/api/admin/projects/${editingId}`, payload);
        resetForm();
        await refresh();
        setNotice({ type: "ok", text: "项目已更新" });
      } else {
        await adminApi.post("/api/admin/projects", payload);
        resetForm();
        await refresh();
        setNotice({ type: "ok", text: "项目已添加并发布至前台项目页" });
      }
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof ApiClientError
            ? err.message
            : editingId !== null
              ? "更新项目失败"
              : "添加项目失败",
      });
    } finally {
      setBusy(false);
    }
  }

  async function onToggleVisible(item: ProjectDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/projects/${item.id}`, {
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

  async function onToggleFeatured(item: ProjectDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/projects/${item.id}`, {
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

  async function onDelete(item: ProjectDto) {
    if (!window.confirm(`确认删除项目「${item.title}」？`)) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/projects/${item.id}`);
      if (editingId === item.id) resetForm();
      await refresh();
      setNotice({ type: "ok", text: `已删除项目「${item.title}」` });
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
          <h1 className="admin-title">项目展示</h1>
          <p className="admin-subtitle">
            维护前台「项目」页面展示的个人作品、开源仓库与实验工具目录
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
        <h2 className="admin-card-title">
          <span>{editingId !== null ? `编辑项目 #${editingId}` : "新增项目"}</span>
          {editingId !== null ? (
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={resetForm}
            >
              <X size={12} />
              <span>取消编辑</span>
            </button>
          ) : null}
        </h2>

        <form onSubmit={onSubmit} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">项目名称</label>
            <input
              className="admin-input"
              required
              maxLength={80}
              placeholder="如：Folio 纸感书房"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">项目标识 Slug（可选，留空自动生成）</label>
            <input
              className="admin-input admin-mono"
              maxLength={80}
              placeholder="如：folio-blog"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </div>

          <div className="admin-field admin-form-span-2">
            <label className="admin-label">一句话副标题 / 定位</label>
            <input
              className="admin-input"
              maxLength={120}
              placeholder="如：基于 Next.js 与 SQLite 的单进程个人博客与数字花园"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">项目状态</label>
            <select
              className="admin-select"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
            >
              {PROJECT_STATUSES.map((key) => (
                <option key={key} value={key}>
                  {PROJECT_STATUS_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div className="admin-field">
            <label className="admin-label">时间 / 年份（可选）</label>
            <input
              className="admin-input admin-mono"
              maxLength={32}
              placeholder="如：2026 或 2025 — 2026"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">技术栈（逗号分隔）</label>
            <input
              className="admin-input"
              maxLength={240}
              placeholder="如：TypeScript, Next.js, SQLite"
              value={techStack}
              onChange={(e) => setTechStack(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">排序值（越小越靠前）</label>
            <input
              type="number"
              className="admin-input admin-mono"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">在线访问 / 演示地址（可选）</label>
            <input
              className="admin-input admin-mono"
              placeholder="https://example.com"
              value={demoUrl}
              onChange={(e) => setDemoUrl(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">源代码仓库（可选）</label>
            <input
              className="admin-input admin-mono"
              placeholder="https://github.com/yourname/repo"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
            />
          </div>

          <div className="admin-field admin-form-span-2">
            <label className="admin-label">封面图 URL（可选，建议 16:10 横图）</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="admin-input admin-mono"
                placeholder="https://..."
                value={cover}
                onChange={(e) => setCover(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                disabled={uploading}
                onClick={() => coverRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploading ? "上传中…" : "上传"}</span>
              </button>
              <input
                ref={coverRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadCover(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          <div className="admin-field admin-form-span-2">
            <label className="admin-label">项目介绍</label>
            <textarea
              className="admin-textarea"
              rows={3}
              maxLength={1000}
              placeholder="简述项目背景、核心亮点与解决的问题…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div
            className="admin-field admin-form-span-2"
            style={{ display: "flex", gap: 20, flexWrap: "wrap" }}
          >
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
              />
              <span>设为精选代表作（顶部大版面展示）</span>
            </label>

            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={isVisible}
                onChange={(e) => setIsVisible(e.target.checked)}
              />
              <span>前台可见</span>
            </label>
          </div>

          <div className="admin-form-span-2" style={{ display: "flex", gap: 8 }}>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={busy}
            >
              {editingId !== null ? <Save size={14} /> : <Plus size={14} />}
              <span>
                {busy
                  ? "提交中…"
                  : editingId !== null
                    ? "保存修改"
                    : "添加项目"}
              </span>
            </button>
            {editingId !== null ? (
              <button
                type="button"
                className="admin-btn"
                onClick={resetForm}
              >
                取消
              </button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">项目目录 ({items.length})</h2>
        {items.length === 0 ? (
          <div className="admin-empty">
            暂无项目。在上方添加后，前台「项目」页面将自动展示。
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>项目 / 技术栈</th>
                  <th>阶段</th>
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
                      <div style={{ fontWeight: 600 }}>
                        {item.title}
                        {item.period ? (
                          <span
                            className="admin-mono"
                            style={{
                              marginLeft: 8,
                              fontSize: 11,
                              fontWeight: 400,
                              color: "var(--ink-muted)",
                            }}
                          >
                            {item.period}
                          </span>
                        ) : null}
                      </div>
                      {item.tagline ? (
                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--ink-secondary)",
                            marginTop: 2,
                          }}
                        >
                          {item.tagline}
                        </div>
                      ) : null}
                      {item.techTags.length > 0 ? (
                        <div
                          className="admin-mono"
                          style={{
                            fontSize: 11,
                            color: "var(--ink-muted)",
                            marginTop: 3,
                          }}
                        >
                          {item.techTags.join(" · ")}
                        </div>
                      ) : null}
                    </td>
                    <td className="admin-nowrap">
                      <span className="admin-badge">
                        {PROJECT_STATUS_LABELS[item.status]}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        onClick={() => onToggleFeatured(item)}
                      >
                        <span
                          className={`admin-badge ${item.isFeatured ? "admin-badge-published" : ""}`}
                          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                        >
                          <Star size={11} />
                          <span>{item.isFeatured ? "精选" : "常规"}</span>
                        </span>
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        onClick={() => onToggleVisible(item)}
                      >
                        <span
                          className={`admin-badge ${item.isVisible ? "admin-badge-published" : ""}`}
                        >
                          {item.isVisible ? "显示" : "隐藏"}
                        </span>
                      </button>
                    </td>
                    <td className="admin-mono admin-num">{item.sortOrder}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => startEdit(item)}
                        >
                          <Pencil size={12} />
                          <span>编辑</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          onClick={() => onDelete(item)}
                        >
                          <Trash2 size={12} />
                          <span>删除</span>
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
  );
}
