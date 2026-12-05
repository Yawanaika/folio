"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  adminApi,
  ApiClientError,
  formatDateTime,
  toSlugCandidate,
} from "@/lib/admin-api";
import type { AlbumDto } from "@/server/modules/albums/contracts";

export function AlbumsClient({ initialAlbums }: { initialAlbums: AlbumDto[] }) {
  const [albums, setAlbums] = useState<AlbumDto[]>(initialAlbums);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isPublic, setIsPublic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  async function refresh() {
    const res = await adminApi.get<{ items: AlbumDto[] }>("/api/admin/albums");
    setAlbums(res.items);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      await adminApi.post("/api/admin/albums", {
        title,
        slug,
        description,
        sortOrder: Number(sortOrder) || 0,
        isPublic,
      });
      setTitle("");
      setSlug("");
      setDescription("");
      setSortOrder("0");
      setIsPublic(true);
      await refresh();
      setNotice({ type: "ok", text: "相册已创建" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "创建相册失败",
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
        text: err instanceof ApiClientError ? err.message : "更新状态失败",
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
        text: err instanceof ApiClientError ? err.message : "删除失败",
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

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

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
                        {alb.slug}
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
                          className="admin-btn admin-btn-sm admin-btn-danger"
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
    </div>
  );
}
