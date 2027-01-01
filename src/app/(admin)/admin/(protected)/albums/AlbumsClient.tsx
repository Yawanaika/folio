"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  adminApi,
  formatDateTime,
  getApiErrorMessage,
  toSlugCandidate,
} from "@/lib/admin-api";
import type { ContentVisibility } from "@/server/db/schema";
import type { AlbumDto } from "@/server/modules/albums/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { AdminModalDialog } from "../../_components/AdminModalDialog";
import { AdminImageField } from "../../_components/AdminImageField";

export function AlbumsClient({ initialAlbums }: { initialAlbums: AlbumDto[] }) {
  const [albums, setAlbums] = useState<AlbumDto[]>(initialAlbums);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isPublic, setIsPublic] = useState(true);
  const [visibility, setVisibility] = useState<ContentVisibility>("public");
  const [accessPassword, setAccessPassword] = useState("");
  const [accessHint, setAccessHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  // Edit album modal state
  const [editing, setEditing] = useState<AlbumDto | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSlug, setEditSlug] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCover, setEditCover] = useState("");
  const [editSortOrder, setEditSortOrder] = useState("0");
  const [editIsPublic, setEditIsPublic] = useState(true);
  const [editVisibility, setEditVisibility] =
    useState<ContentVisibility>("public");
  const [editAccessPassword, setEditAccessPassword] = useState("");
  const [editAccessHint, setEditAccessHint] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editModalError, setEditModalError] = useState<string | null>(null);

  function openEdit(item: AlbumDto) {
    setEditing(item);
    setEditTitle(item.title);
    setEditSlug(item.slug);
    setEditDescription(item.description);
    setEditCover(item.cover);
    setEditSortOrder(String(item.sortOrder));
    setEditIsPublic(item.isPublic);
    setEditVisibility(item.visibility ?? "public");
    setEditAccessPassword("");
    setEditAccessHint(item.accessHint ?? "");
    setEditModalError(null);
  }

  async function onSaveEdit(e: SubmitEvent) {
    e.preventDefault();
    if (!editing || editBusy) return;
    setEditBusy(true);
    setEditModalError(null);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/albums/${editing.id}`, {
        title: editTitle,
        slug: editSlug,
        description: editDescription,
        cover: editCover,
        sortOrder: Number(editSortOrder) || 0,
        isPublic: editIsPublic,
        visibility: editVisibility,
        accessHint: editAccessHint,
        ...(editVisibility === "password" && editAccessPassword.trim()
          ? { accessPassword: editAccessPassword.trim() }
          : {}),
        ...(editVisibility !== "password" && editing.hasPassword
          ? { clearAccessPassword: true }
          : {}),
      });
      setEditing(null);
      setEditModalError(null);
      await refresh();
      setNotice({ type: "ok", text: "相册信息已更新" });
    } catch (err) {
      setEditModalError(getApiErrorMessage(err, "更新相册失败"));
    } finally {
      setEditBusy(false);
    }
  }

  async function refresh() {
    const res = await adminApi.get<{ items: AlbumDto[] }>("/api/admin/albums");
    setAlbums(res.items);
  }

  async function onCreate(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    setNotice(null);
    setBusy(true);
    try {
      await adminApi.post("/api/admin/albums", {
        title,
        slug,
        description,
        sortOrder: Number(sortOrder) || 0,
        isPublic,
        visibility,
        ...(visibility === "password" ? { accessPassword } : {}),
        accessHint,
      });
      setTitle("");
      setSlug("");
      setDescription("");
      setSortOrder("0");
      setIsPublic(true);
      setVisibility("public");
      setAccessPassword("");
      setAccessHint("");
      await refresh();
      setNotice({ type: "ok", text: "相册已创建" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "创建相册失败"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function onTogglePublic(item: AlbumDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/albums/${item.id}`, {
        isPublic: !item.isPublic,
      });
      await refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新状态失败"),
      });
    }
  }

  async function onDelete(item: AlbumDto) {
    if (
      !window.confirm(
        `确认删除相册「${item.title}」？相册内所有照片记录也会一并删除。`,
      )
    ) {
      return;
    }
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/albums/${item.id}`);
      await refresh();
      setNotice({ type: "ok", text: `已删除相册「${item.title}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除失败"),
      });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">照片墙</h1>
          <p className="admin-subtitle">
            创建摄影集并管理照片，支持直传自建 CloudFlare-ImgBed 图床
          </p>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">新建相册</h2>
        <form onSubmit={onCreate} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">相册名称</label>
            <input
              className="admin-input"
              required
              placeholder="如：秋日 Kyoto"
              value={title}
              onChange={(e) => {
                const next = e.target.value;
                setTitle(next);
                if (!slug) setSlug(toSlugCandidate(next));
              }}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">Slug</label>
            <input
              className="admin-input admin-mono"
              required
              placeholder="autumn-kyoto"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">简介</label>
            <input
              className="admin-input"
              placeholder="可选描述…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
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
            <label className="admin-label">访问权限</label>
            <select
              className="admin-select"
              value={visibility}
              onChange={(e) =>
                setVisibility(e.target.value as ContentVisibility)
              }
            >
              <option value="public">完全公开</option>
              <option value="password">暗号加密相册（亲友可见）</option>
              <option value="auth">仅登录访客可见</option>
            </select>
          </div>
          {visibility === "password" ? (
            <>
              <div className="admin-field">
                <label className="admin-label">相册访问暗号 *</label>
                <input
                  type="password"
                  className="admin-input"
                  required
                  value={accessPassword}
                  onChange={(e) => setAccessPassword(e.target.value)}
                  placeholder="输入访问暗号…"
                />
              </div>
              <div className="admin-field admin-form-span-2">
                <label className="admin-label">暗号提示（选填）</label>
                <input
                  className="admin-input"
                  value={accessHint}
                  onChange={(e) => setAccessHint(e.target.value)}
                  placeholder="给亲友的提示语…"
                />
              </div>
            </>
          ) : null}
          <div
            className="admin-form-span-2"
            style={{ display: "flex", alignItems: "center", gap: 16 }}
          >
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
              />
              <span>公开展示在前台照片墙</span>
            </label>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={busy}
            >
              <Plus size={14} />
              <span>{busy ? "创建中…" : "创建相册"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">全部相册 ({albums.length})</h2>
        {albums.length === 0 ? (
          <div className="admin-empty">暂无相册，请在上方创建第一个相册。</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>相册</th>
                  <th>照片数</th>
                  <th>状态</th>
                  <th>排序</th>
                  <th>更新时间</th>
                  <th style={{ textAlign: "right" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {albums.map((alb) => (
                  <tr key={alb.id}>
                    <td>
                      <Link
                        href={`/admin/albums/${alb.id}`}
                        style={{ fontWeight: 600 }}
                      >
                        {alb.title}
                      </Link>
                      <div
                        className="admin-mono"
                        style={{ fontSize: 11, color: "var(--ink-muted)" }}
                      >
                        /photos/{alb.slug}
                        {alb.visibility === "password"
                          ? " · 暗号锁"
                          : alb.visibility === "auth"
                            ? " · 登录可见"
                            : ""}
                      </div>
                    </td>
                    <td className="admin-num">{alb.photoCount}</td>
                    <td>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        style={{ padding: 0 }}
                        onClick={() => void onTogglePublic(alb)}
                      >
                        <span
                          className={
                            alb.isPublic
                              ? "admin-badge admin-badge-ok"
                              : "admin-badge"
                          }
                        >
                          {alb.isPublic ? "公开" : "隐藏"}
                        </span>
                      </button>
                    </td>
                    <td className="admin-num">{alb.sortOrder}</td>
                    <td className="admin-num">{formatDateTime(alb.updatedAt)}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div
                        style={{
                          display: "inline-flex",
                          gap: 6,
                          alignItems: "center",
                        }}
                      >
                        <Link
                          href={`/admin/albums/${alb.id}`}
                          className="admin-btn admin-btn-sm"
                        >
                          管理照片
                        </Link>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          aria-label={`编辑相册 ${alb.title}`}
                          title="编辑相册"
                          onClick={() => openEdit(alb)}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          aria-label={`删除相册 ${alb.title}`}
                          title="删除相册"
                          onClick={() => void onDelete(alb)}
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

      <AdminModalDialog
        open={editing !== null}
        title="编辑相册信息"
        subtitle={editing ? `相册 #${editing.id}` : undefined}
        onClose={() => {
          setEditing(null);
          setEditModalError(null);
        }}
      >
        {editModalError ? (
          <div role="alert" className="admin-banner admin-banner-error" style={{ marginBottom: 12 }}>
            <span>{editModalError}</span>
          </div>
        ) : null}
        <form onSubmit={onSaveEdit} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">相册名称</label>
            <input
              className="admin-input"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">Slug</label>
            <input
              className="admin-input admin-mono"
              required
              value={editSlug}
              onChange={(e) => setEditSlug(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">简介</label>
            <input
              className="admin-input"
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
            />
          </div>
          <div className="admin-form-span-2">
            <AdminImageField
              label="封面地址（可选）"
              value={editCover}
              onChange={setEditCover}
              placeholder="/m/... 或 https://..."
              onError={(msg) => setEditModalError(msg)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">排序值</label>
            <input
              type="number"
              className="admin-input admin-mono"
              value={editSortOrder}
              onChange={(e) => setEditSortOrder(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">访问权限</label>
            <select
              className="admin-select"
              value={editVisibility}
              onChange={(e) =>
                setEditVisibility(e.target.value as ContentVisibility)
              }
            >
              <option value="public">完全公开</option>
              <option value="password">暗号加密相册</option>
              <option value="auth">仅登录访客可见</option>
            </select>
          </div>
          {editVisibility === "password" ? (
            <>
              <div className="admin-field">
                <label className="admin-label">
                  访问暗号{editing?.hasPassword ? "（留空保持原暗号）" : " *"}
                </label>
                <input
                  type="password"
                  className="admin-input"
                  value={editAccessPassword}
                  onChange={(e) => setEditAccessPassword(e.target.value)}
                  required={!editing?.hasPassword}
                  placeholder={editing?.hasPassword ? "留空不改" : "输入暗号…"}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">暗号提示（选填）</label>
                <input
                  className="admin-input"
                  value={editAccessHint}
                  onChange={(e) => setEditAccessHint(e.target.value)}
                />
              </div>
            </>
          ) : null}
          <div
            className="admin-form-span-2"
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
          >
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={editIsPublic}
                onChange={(e) => setEditIsPublic(e.target.checked)}
              />
              <span>公开展示在前台照片墙</span>
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="admin-btn"
                onClick={() => setEditing(null)}
              >
                取消
              </button>
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={editBusy}
              >
                {editBusy ? "保存中…" : "保存修改"}
              </button>
            </div>
          </div>
        </form>
      </AdminModalDialog>
    </div>
  );
}
