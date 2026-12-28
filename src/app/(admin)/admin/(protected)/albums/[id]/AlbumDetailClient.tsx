"use client";

import Link from "next/link";
import { useRef, useState, type SubmitEvent } from "react";
import {
  ArrowLeft,
  Film,
  ImagePlus,
  Plus,
  Star,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { isVideoMedia, MEDIA_ACCEPT_ATTR } from "@/lib/media-type";
import type { AlbumDto, PhotoDto } from "@/server/modules/albums/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../../_components/AdminNoticeBanner";

interface AlbumDetailClientProps {
  initialAlbum: AlbumDto;
  initialPhotos: PhotoDto[];
}

export function AlbumDetailClient({
  initialAlbum,
  initialPhotos,
}: AlbumDetailClientProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [album, setAlbum] = useState<AlbumDto>(initialAlbum);
  const [photos, setPhotos] = useState<PhotoDto[]>(initialPhotos);
  const [uploading, setUploading] = useState(false);

  // Manual URL add form
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoTitle, setPhotoTitle] = useState("");
  const [photoCaption, setPhotoCaption] = useState("");
  const [photoLocation, setPhotoLocation] = useState("");
  const [photoCamera, setPhotoCamera] = useState("");
  const [photoTakenAt, setPhotoTakenAt] = useState("");
  const [adding, setAdding] = useState(false);

  const [notice, setNotice] = useState<AdminNotice>(null);

  async function refresh() {
    const res = await adminApi.get<{ album: AlbumDto; photos: PhotoDto[] }>(
      `/api/admin/albums/${album.id}`,
    );
    setAlbum(res.album);
    setPhotos(res.photos);
  }

  async function uploadFiles(files: FileList | File[]) {
    if (uploading) return;
    const list = Array.from(files).filter((f) => f.size > 0);
    if (list.length === 0) return;

    setUploading(true);
    setNotice(null);
    let okCount = 0;
    try {
      for (const file of list) {
        await adminApi.upload<PhotoDto>(
          `/api/admin/albums/${album.id}/photos`,
          file,
        );
        okCount++;
      }
      await refresh();
      setNotice({ type: "ok", text: `成功上传 ${okCount} 份影像至本相册` });
    } catch (err) {
      if (okCount > 0) {
        try {
          await refresh();
        } catch {
          // Keep original upload error below
        }
      }
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "影像上传失败"),
      });
    } finally {
      setUploading(false);
    }
  }

  async function onAddByUrl(e: SubmitEvent) {
    e.preventDefault();
    setNotice(null);
    setAdding(true);
    try {
      await adminApi.post(`/api/admin/albums/${album.id}/photos`, {
        url: photoUrl,
        title: photoTitle,
        caption: photoCaption,
        location: photoLocation,
        camera: photoCamera,
        takenAt: photoTakenAt,
      });
      setPhotoUrl("");
      setPhotoTitle("");
      setPhotoCaption("");
      setPhotoLocation("");
      setPhotoCamera("");
      setPhotoTakenAt("");
      await refresh();
      setNotice({ type: "ok", text: "照片已加入相册" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "添加照片失败"),
      });
    } finally {
      setAdding(false);
    }
  }

  async function onSetCover(url: string) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/albums/${album.id}`, { cover: url });
      await refresh();
      setNotice({ type: "ok", text: "已设为相册封面" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "设置封面失败"),
      });
    }
  }

  async function onDeletePhoto(item: PhotoDto) {
    if (!window.confirm(`确认从相册移除照片「${item.title || item.id}」？`)) {
      return;
    }
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/albums/photos/${item.id}`);
      await refresh();
      setNotice({ type: "ok", text: "照片已移除" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "移除失败"),
      });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Link href="/admin/albums" className="admin-btn admin-btn-sm">
              <ArrowLeft size={14} />
              <span>返回相册</span>
            </Link>
            <h1 className="admin-title" style={{ fontSize: 22 }}>
              {album.title}
            </h1>
          </div>
          <p className="admin-subtitle">
            {album.description || `共 ${photos.length} 张作品`}
          </p>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      {/* Direct upload to ImgBed */}
      <div
        className="admin-dropzone"
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files);
        }}
      >
        <UploadCloud
          size={24}
          style={{ marginBottom: 6, color: "var(--ink-secondary)" }}
        />
        <div style={{ fontWeight: 600 }}>
          {uploading
            ? "正在上传至自建图床并写入相册…"
            : "点击或拖拽图片 / 视频到此处，直传自建图床并加入本相册"}
        </div>
        <div className="admin-help" style={{ marginTop: 4 }}>
          支持图片（PNG / JPEG / WebP / GIF / AVIF，≤ 10MB）及视频（MP4 / WebM / MOV / OGG，≤ 50MB）
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept={MEDIA_ACCEPT_ATTR}
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {/* Add via URL with metadata */}
      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ImagePlus size={15} />
            通过图片 / 视频链接添加（附拍摄信息）
          </span>
        </h2>
        <form onSubmit={onAddByUrl} className="admin-form-grid-2">
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">图片或视频直链 URL</label>
            <input
              className="admin-input admin-mono"
              required
              placeholder="https://... (.jpg/.png/.mp4/.webm 或加 #video 标记)"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">作品标题</label>
            <input
              className="admin-input"
              placeholder="如：傍晚的鸭川"
              value={photoTitle}
              onChange={(e) => setPhotoTitle(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">拍摄地点</label>
            <input
              className="admin-input"
              placeholder="如：京都"
              value={photoLocation}
              onChange={(e) => setPhotoLocation(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">相机器材</label>
            <input
              className="admin-input"
              placeholder="如：Ricoh GR IIIx"
              value={photoCamera}
              onChange={(e) => setPhotoCamera(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">拍摄日期</label>
            <input
              className="admin-input admin-mono"
              placeholder="如：2026.11"
              value={photoTakenAt}
              onChange={(e) => setPhotoTakenAt(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">配文</label>
            <input
              className="admin-input"
              placeholder="一句简短的画面记录…"
              value={photoCaption}
              onChange={(e) => setPhotoCaption(e.target.value)}
            />
          </div>
          <div className="admin-form-span-2">
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={adding}
            >
              <Plus size={14} />
              <span>{adding ? "添加中…" : "加入相册"}</span>
            </button>
          </div>
        </form>
      </section>

      {photos.length === 0 ? (
        <div className="admin-card">
          <div className="admin-empty">此相册暂无照片。</div>
        </div>
      ) : (
        <div className="admin-media-grid">
          {photos.map((item) => {
            const isCover = album.cover === item.url;
            const isVideo = isVideoMedia(item);
            return (
              <article key={item.id} className="admin-media-card">
                <div className="admin-media-thumb">
                  {isVideo ? (
                    <>
                      <video
                        src={item.url}
                        muted
                        playsInline
                        preload="metadata"
                        controls
                      />
                      <span className="admin-media-type-badge">
                        <Film size={11} />
                        <span>视频</span>
                      </span>
                    </>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.url}
                      alt={item.title || "照片"}
                      loading="lazy"
                    />
                  )}
                </div>
                <div className="admin-media-body">
                  <div style={{ fontWeight: 600 }}>
                    {item.title || "无题"}
                  </div>
                  {item.caption ? (
                    <div className="admin-help">{item.caption}</div>
                  ) : null}
                  <div className="admin-help admin-num">
                    {[item.location, item.camera, item.takenAt]
                      .filter(Boolean)
                      .join(" · ") || "未填拍摄信息"}
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      style={{ flex: 1 }}
                      disabled={isCover || isVideo}
                      title={isVideo ? "视频暂不能设为相册封面" : undefined}
                      onClick={() => void onSetCover(item.url)}
                    >
                      <Star size={12} />
                      <span>
                        {isCover ? "当前封面" : isVideo ? "视频作品" : "设为封面"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-danger"
                      aria-label={`删除照片 ${item.title || `#${item.id}`}`}
                      title="删除照片"
                      onClick={() => void onDeletePhoto(item)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
