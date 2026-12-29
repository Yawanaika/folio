"use client";

import { useRef, useState, type SubmitEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Film,
  FolderOpen,
  ImagePlus,
  Pencil,
  Pin,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import {
  isVideoMime,
  isVideoUrl,
  MEDIA_ACCEPT_ATTR,
} from "@/lib/media-type";
import type { ContentVisibility } from "@/server/db/schema";
import type { MediaDto } from "@/server/modules/media/contracts";
import type { MemoDto, MemoListResult } from "@/server/modules/memos/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { AdminModalDialog } from "../../_components/AdminModalDialog";
import { AdminMediaPickerDialog } from "../../_components/AdminMediaPickerDialog";

const MEMO_PAGE_SIZE = 20;

export function MemosAdminClient({
  initialData,
}: {
  initialData: MemoListResult;
}) {
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const editImgInputRef = useRef<HTMLInputElement | null>(null);
  const [data, setData] = useState<MemoListResult>(initialData);
  const [page, setPage] = useState(initialData.page);
  const [paging, setPaging] = useState(false);
  const [content, setContent] = useState("");
  const [tags, setTags] = useState("");
  const [mood, setMood] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [imageUrlDraft, setImageUrlDraft] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [isPublic, setIsPublic] = useState(true);
  const [visibility, setVisibility] = useState<ContentVisibility>("public");
  const [accessPassword, setAccessPassword] = useState("");
  const [accessHint, setAccessHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  // Edit modal state
  const [editing, setEditing] = useState<MemoDto | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editMood, setEditMood] = useState("");
  const [editImages, setEditImages] = useState<string[]>([]);
  const [editImageUrlDraft, setEditImageUrlDraft] = useState("");
  const [editPinned, setEditPinned] = useState(false);
  const [editPublic, setEditPublic] = useState(true);
  const [editVisibility, setEditVisibility] =
    useState<ContentVisibility>("public");
  const [editAccessPassword, setEditAccessPassword] = useState("");
  const [editAccessHint, setEditAccessHint] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editModalError, setEditModalError] = useState<string | null>(null);
  const [editUploading, setEditUploading] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<"create" | "edit" | null>(
    null,
  );

  const items = data.items;

  async function refresh(targetPage = page) {
    setPaging(true);
    try {
      const res = await adminApi.get<MemoListResult>(
        `/api/admin/memos?page=${targetPage}&size=${MEMO_PAGE_SIZE}`,
      );
      if (res.items.length === 0 && targetPage > 1 && res.total > 0) {
        const prevPage = Math.max(1, res.totalPages);
        const fallback = await adminApi.get<MemoListResult>(
          `/api/admin/memos?page=${prevPage}&size=${MEMO_PAGE_SIZE}`,
        );
        setData(fallback);
        setPage(fallback.page);
      } else {
        setData(res);
        setPage(res.page);
      }
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "加载碎碎念失败"),
      });
    } finally {
      setPaging(false);
    }
  }

  function openEdit(item: MemoDto) {
    setEditing(item);
    setEditContent(item.content);
    setEditTags(item.tags);
    setEditMood(item.mood);
    setEditImages(item.images);
    setEditImageUrlDraft("");
    setEditPinned(item.isPinned);
    setEditPublic(item.isPublic);
    setEditVisibility(item.visibility ?? "public");
    setEditAccessPassword("");
    setEditAccessHint(item.accessHint ?? "");
    setEditModalError(null);
  }

  async function onUploadEditMedia(file: File) {
    if (editImages.length >= 9) {
      setEditModalError("单条碎碎念最多附加 9 个图片或视频");
      return;
    }
    setEditUploading(true);
    setEditModalError(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      const isVideo = isVideoMime(uploaded.mime);
      const finalUrl =
        isVideo && !isVideoUrl(uploaded.url)
          ? `${uploaded.url}#video`
          : uploaded.url;
      setEditImages((prev) => [...prev, finalUrl]);
    } catch (err) {
      setEditModalError(getApiErrorMessage(err, "上传失败"));
    } finally {
      setEditUploading(false);
    }
  }

  async function onSaveEdit(e: SubmitEvent) {
    e.preventDefault();
    if (!editing || editSaving) return;
    setEditSaving(true);
    setEditModalError(null);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/memos/${editing.id}`, {
        content: editContent,
        tags: editTags,
        mood: editMood,
        images: editImages,
        isPinned: editPinned,
        isPublic: editPublic,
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
      await refresh(page);
      setNotice({ type: "ok", text: "碎碎念已更新" });
    } catch (err) {
      setEditModalError(getApiErrorMessage(err, "更新碎碎念失败"));
    } finally {
      setEditSaving(false);
    }
  }

  async function onUploadMedia(file: File) {
    if (images.length >= 9) {
      setNotice({ type: "error", text: "单条碎碎念最多附加 9 个图片或视频" });
      return;
    }
    setUploading(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      const isVideo = isVideoMime(uploaded.mime);
      const finalUrl =
        isVideo && !isVideoUrl(uploaded.url)
          ? `${uploaded.url}#video`
          : uploaded.url;
      setImages((prev) => [...prev, finalUrl]);
      setNotice({
        type: "ok",
        text: isVideo ? "视频已上传至图床" : "配图已上传至图床",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "上传失败"),
      });
    } finally {
      setUploading(false);
    }
  }

  function addImageUrl() {
    const clean = imageUrlDraft.trim();
    if (!clean) return;
    if (images.length >= 9) return;
    setImages((prev) => [...prev, clean]);
    setImageUrlDraft("");
  }

  async function onCreate(e: SubmitEvent) {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      await adminApi.post("/api/admin/memos", {
        content,
        tags,
        mood,
        images,
        isPinned,
        isPublic,
        visibility,
        ...(visibility === "password" ? { accessPassword } : {}),
        accessHint,
      });
      setContent("");
      setTags("");
      setMood("");
      setImages([]);
      setIsPinned(false);
      setIsPublic(true);
      setVisibility("public");
      setAccessPassword("");
      setAccessHint("");
      await refresh(1);
      setNotice({ type: "ok", text: "碎碎念已发布" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "发布失败"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function onTogglePin(item: MemoDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/memos/${item.id}`, {
        isPinned: !item.isPinned,
      });
      await refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "操作失败"),
      });
    }
  }

  async function onTogglePublic(item: MemoDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/memos/${item.id}`, {
        isPublic: !item.isPublic,
      });
      await refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "操作失败"),
      });
    }
  }

  async function onDelete(item: MemoDto) {
    if (!window.confirm("确认删除这条碎碎念？")) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/memos/${item.id}`);
      await refresh();
      setNotice({ type: "ok", text: "已删除碎碎念" });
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
          <h1 className="admin-title">碎碎念 / 动态</h1>
          <p className="admin-subtitle">
            随手记下一两句话的灵感、技术备忘或日常碎片，支持正文内联 #标签 以及多图/视频附件
          </p>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">写一条碎碎念</h2>
        <form onSubmit={onCreate} className="admin-form-grid-2">
          <div className="admin-field admin-form-span-2">
            <textarea
              className="admin-textarea"
              rows={4}
              required
              maxLength={5000}
              placeholder="此刻想记点什么？可以直接在正文里写 #灵感 #技术 这样的标签…"
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">标签（逗号分隔，可选）</label>
            <input
              className="admin-input"
              placeholder="如：日常, 折腾, 摘录"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">状态 / 坐标 / 心情（可选）</label>
            <input
              className="admin-input"
              placeholder="如：书房夜读 / 咖啡馆"
              value={mood}
              onChange={(e) => setMood(e.target.value)}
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
              <option value="password">暗号解锁</option>
              <option value="auth">仅登录访客可见</option>
            </select>
          </div>
          {visibility === "password" ? (
            <>
              <div className="admin-field">
                <label className="admin-label">访问暗号 *</label>
                <input
                  type="password"
                  className="admin-input"
                  value={accessPassword}
                  onChange={(e) => setAccessPassword(e.target.value)}
                  placeholder="输入启封暗号…"
                  required
                />
              </div>
              <div className="admin-field admin-form-span-2">
                <label className="admin-label">暗号提示（选填）</label>
                <input
                  className="admin-input"
                  value={accessHint}
                  onChange={(e) => setAccessHint(e.target.value)}
                  placeholder="给访客的提示语…"
                />
              </div>
            </>
          ) : null}
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">图片 / 视频附件（最多 9 个，可选）</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <input
                className="admin-input admin-mono"
                style={{ flex: 1, minWidth: 220 }}
                placeholder="粘贴图片或视频 URL 后点添加，或直接上传（MP4/WebM/MOV/图片）"
                value={imageUrlDraft}
                onChange={(e) => setImageUrlDraft(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                onClick={addImageUrl}
                disabled={!imageUrlDraft.trim() || images.length >= 9}
              >
                添加链接
              </button>
              <button
                type="button"
                className="admin-btn"
                disabled={uploading || images.length >= 9}
                onClick={() => imgInputRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploading ? "上传中…" : "上传图片/视频"}</span>
              </button>
              <button
                type="button"
                className="admin-btn"
                disabled={images.length >= 9}
                onClick={() => setPickerTarget("create")}
              >
                <FolderOpen size={14} />
                <span>媒体库</span>
              </button>
              <input
                ref={imgInputRef}
                type="file"
                accept={MEDIA_ACCEPT_ATTR}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadMedia(f);
                  e.target.value = "";
                }}
              />
            </div>
            {images.length > 0 ? (
              <div className="admin-memo-thumbs">
                {images.map((src, idx) => {
                  const isVideo = isVideoUrl(src);
                  return (
                    <div key={`${src}-${idx}`} className="admin-memo-thumb">
                      {isVideo ? (
                        <>
                          <video src={src} muted playsInline preload="metadata" />
                          <span className="admin-memo-thumb-badge" title="视频">
                            <Film size={10} />
                          </span>
                        </>
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={src} alt="" />
                      )}
                      <button
                        type="button"
                        className="admin-memo-thumb-rm"
                        onClick={() =>
                          setImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="移除媒体"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
          <div
            className="admin-form-span-2"
            style={{ display: "flex", gap: 18, flexWrap: "wrap" }}
          >
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
              />
              <span>公开展示</span>
            </label>
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
              />
              <span>置顶动态</span>
            </label>
          </div>
          <div className="admin-form-span-2">
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={busy}
            >
              <Plus size={14} />
              <span>{busy ? "发布中…" : "发布碎碎念"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">
          全部碎碎念 ({data.total})
        </h2>
        {items.length === 0 ? (
          <div className="admin-empty">暂无碎碎念记录。</div>
        ) : (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>内容</th>
                    <th>互动</th>
                    <th>状态</th>
                    <th>时间</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td style={{ maxWidth: 460 }}>
                        <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.55 }}>
                          {item.content.slice(0, 180)}
                          {item.content.length > 180 ? "…" : ""}
                        </div>
                        <div className="admin-help">
                          {item.mood ? `${item.mood} · ` : ""}
                          {item.tagList.map((t) => `#${t}`).join(" ")}
                          {item.images.length > 0
                            ? ` · ${item.images.length} 个媒体`
                            : ""}
                          {item.visibility === "password"
                            ? " · 暗号锁"
                            : item.visibility === "auth"
                              ? " · 登录可见"
                              : ""}
                        </div>
                      </td>
                      <td className="admin-nowrap admin-num">
                        {item.likes} 赞 / {item.commentCount} 评
                      </td>
                      <td className="admin-nowrap">
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          style={{ padding: 0 }}
                          onClick={() => void onTogglePublic(item)}
                        >
                          <span
                            className={
                              item.isPublic
                                ? "admin-badge admin-badge-ok"
                                : "admin-badge"
                            }
                          >
                            {item.isPublic ? "公开" : "私密"}
                          </span>
                        </button>
                      </td>
                      <td className="admin-num admin-nowrap">
                        {formatDateTime(item.createdAt)}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: 4 }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            onClick={() => openEdit(item)}
                            title="编辑碎碎念"
                            aria-label={`编辑动态 #${item.id}`}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            className={`admin-btn admin-btn-sm${item.isPinned ? " admin-btn-primary" : ""}`}
                            onClick={() => void onTogglePin(item)}
                            title={item.isPinned ? "取消置顶" : "置顶"}
                            aria-label={
                              item.isPinned
                                ? `取消置顶动态 #${item.id}`
                                : `置顶动态 #${item.id}`
                            }
                          >
                            <Pin size={12} />
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            onClick={() => void onDelete(item)}
                            title="删除"
                            aria-label={`删除动态 #${item.id}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {data.totalPages > 1 ? (
              <div className="admin-pagination">
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  disabled={paging || page <= 1}
                  onClick={() => void refresh(page - 1)}
                >
                  <ChevronLeft size={13} />
                  <span>上一页</span>
                </button>
                <span className="admin-help admin-num">
                  第 {page} / {data.totalPages} 页 · 共 {data.total} 条
                </span>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  disabled={paging || page >= data.totalPages}
                  onClick={() => void refresh(page + 1)}
                >
                  <span>下一页</span>
                  <ChevronRight size={13} />
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <AdminModalDialog
        open={editing !== null}
        title="编辑碎碎念"
        subtitle={editing ? `动态 #${editing.id}` : undefined}
        size="lg"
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
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">正文内容</label>
            <textarea
              className="admin-textarea"
              rows={5}
              required
              maxLength={5000}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">标签（逗号分隔）</label>
            <input
              className="admin-input"
              value={editTags}
              onChange={(e) => setEditTags(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">状态 / 心情</label>
            <input
              className="admin-input"
              value={editMood}
              onChange={(e) => setEditMood(e.target.value)}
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
              <option value="password">暗号解锁</option>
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
                  placeholder={editing?.hasPassword ? "留空则不修改原暗号" : "输入启封暗号…"}
                  required={!editing?.hasPassword}
                />
              </div>
              <div className="admin-field admin-form-span-2">
                <label className="admin-label">暗号提示（选填）</label>
                <input
                  className="admin-input"
                  value={editAccessHint}
                  onChange={(e) => setEditAccessHint(e.target.value)}
                />
              </div>
            </>
          ) : null}
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">图片 / 视频附件（最多 9 个）</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <input
                className="admin-input admin-mono"
                style={{ flex: 1, minWidth: 200 }}
                placeholder="粘贴 URL 后添加或直传"
                value={editImageUrlDraft}
                onChange={(e) => setEditImageUrlDraft(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                disabled={!editImageUrlDraft.trim() || editImages.length >= 9}
                onClick={() => {
                  const clean = editImageUrlDraft.trim();
                  if (!clean || editImages.length >= 9) return;
                  setEditImages((prev) => [...prev, clean]);
                  setEditImageUrlDraft("");
                }}
              >
                添加链接
              </button>
              <button
                type="button"
                className="admin-btn"
                disabled={editUploading || editImages.length >= 9}
                onClick={() => editImgInputRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{editUploading ? "上传中…" : "上传附件"}</span>
              </button>
              <button
                type="button"
                className="admin-btn"
                disabled={editImages.length >= 9}
                onClick={() => setPickerTarget("edit")}
              >
                <FolderOpen size={14} />
                <span>媒体库</span>
              </button>
              <input
                ref={editImgInputRef}
                type="file"
                accept={MEDIA_ACCEPT_ATTR}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadEditMedia(f);
                  e.target.value = "";
                }}
              />
            </div>
            {editImages.length > 0 ? (
              <div className="admin-memo-thumbs">
                {editImages.map((src, idx) => {
                  const isVideo = isVideoUrl(src);
                  return (
                    <div key={`${src}-${idx}`} className="admin-memo-thumb">
                      {isVideo ? (
                        <video src={src} muted playsInline preload="metadata" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={src} alt="" />
                      )}
                      <button
                        type="button"
                        className="admin-memo-thumb-rm"
                        onClick={() =>
                          setEditImages((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        aria-label="移除媒体"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
          <div
            className="admin-form-span-2"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", gap: 16 }}>
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={editPublic}
                  onChange={(e) => setEditPublic(e.target.checked)}
                />
                <span>公开展示</span>
              </label>
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={editPinned}
                  onChange={(e) => setEditPinned(e.target.checked)}
                />
                <span>置顶动态</span>
              </label>
            </div>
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
                disabled={editSaving}
              >
                {editSaving ? "保存中…" : "保存修改"}
              </button>
            </div>
          </div>
        </form>
      </AdminModalDialog>

      <AdminMediaPickerDialog
        open={pickerTarget !== null}
        onClose={() => setPickerTarget(null)}
        mediaType="all"
        title="从媒体库选择附件"
        onSelect={(_item, resolvedUrl) => {
          if (pickerTarget === "create") {
            setImages((prev) =>
              prev.length >= 9 ? prev : [...prev, resolvedUrl],
            );
          } else if (pickerTarget === "edit") {
            setEditImages((prev) =>
              prev.length >= 9 ? prev : [...prev, resolvedUrl],
            );
          }
        }}
      />
    </div>
  );
}
