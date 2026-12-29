"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent,
  type SubmitEvent,
} from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  FolderOpen,
  ImagePlus,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { isVideoMedia, MEDIA_ACCEPT_ATTR } from "@/lib/media-type";
import type { AlbumDto, PhotoDto } from "@/server/modules/albums/contracts";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../../_components/AdminNoticeBanner";
import { AdminModalDialog } from "../../../_components/AdminModalDialog";
import { AdminMediaPickerDialog } from "../../../_components/AdminMediaPickerDialog";

const PHOTO_MIN_ZOOM = 0.5;
const PHOTO_MAX_ZOOM = 4;

function clampPhotoZoom(value: number): number {
  return (
    Math.round(Math.min(PHOTO_MAX_ZOOM, Math.max(PHOTO_MIN_ZOOM, value)) * 100) /
    100
  );
}

interface AlbumPhotoLightboxProps {
  photo: PhotoDto | null;
  index: number;
  total: number;
  isCover: boolean;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onEdit: (photo: PhotoDto) => void;
  onSetCover: (url: string) => void;
}

function AlbumPhotoLightbox({
  photo,
  index,
  total,
  isCover,
  onClose,
  onPrev,
  onNext,
  onEdit,
  onSetCover,
}: AlbumPhotoLightboxProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const titleId = useId();
  const isOpen = photo !== null;

  const [view, setView] = useState<{
    photoId: number;
    zoom: number;
    offset: { x: number; y: number };
  }>({ photoId: photo?.id ?? 0, zoom: 1, offset: { x: 0, y: 0 } });
  const [draggingId, setDraggingId] = useState<number | null>(null);

  const same = photo !== null && view.photoId === photo.id;
  const zoom = same ? view.zoom : 1;
  const offset = same ? view.offset : { x: 0, y: 0 };
  const isDragging = photo !== null && draggingId === photo.id;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    const isOutside = (ev: globalThis.PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        ev.clientX < rect.left ||
        ev.clientX > rect.right ||
        ev.clientY < rect.top ||
        ev.clientY > rect.bottom
      );
    };
    let pressed = false;
    const onDown = (ev: globalThis.PointerEvent) => {
      pressed = ev.target === dialog && isOutside(ev);
    };
    const onUp = (ev: globalThis.PointerEvent) => {
      if (pressed && ev.target === dialog && isOutside(ev)) dialog.close();
      pressed = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  useEffect(() => {
    if (!photo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && total > 1) {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight" && total > 1) {
        e.preventDefault();
        onNext();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setView((prev) => {
          const z = prev.photoId === photo.id ? prev.zoom : 1;
          const curOff = prev.photoId === photo.id ? prev.offset : { x: 0, y: 0 };
          const next = clampPhotoZoom(z + 0.25);
          return {
            photoId: photo.id,
            zoom: next,
            offset: next <= 1 ? { x: 0, y: 0 } : curOff,
          };
        });
      } else if (e.key === "-") {
        e.preventDefault();
        setView((prev) => {
          const z = prev.photoId === photo.id ? prev.zoom : 1;
          const curOff = prev.photoId === photo.id ? prev.offset : { x: 0, y: 0 };
          const next = clampPhotoZoom(z - 0.25);
          return {
            photoId: photo.id,
            zoom: next,
            offset: next <= 1 ? { x: 0, y: 0 } : curOff,
          };
        });
      } else if (e.key === "0") {
        e.preventDefault();
        setView({ photoId: photo.id, zoom: 1, offset: { x: 0, y: 0 } });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [photo, total, onPrev, onNext]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !photo) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.25 : -0.25;
      setView((prev) => {
        const curZ = prev.photoId === photo.id ? prev.zoom : 1;
        const curOff = prev.photoId === photo.id ? prev.offset : { x: 0, y: 0 };
        const nextZ = clampPhotoZoom(curZ + delta);
        return {
          photoId: photo.id,
          zoom: nextZ,
          offset: nextZ <= 1 ? { x: 0, y: 0 } : curOff,
        };
      });
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [photo]);

  function applyZoom(next: number) {
    if (!photo) return;
    const clamped = clampPhotoZoom(next);
    setView((prev) => ({
      photoId: photo.id,
      zoom: clamped,
      offset:
        clamped <= 1
          ? { x: 0, y: 0 }
          : prev.photoId === photo.id
            ? prev.offset
            : { x: 0, y: 0 },
    }));
  }

  function onPointerDown(e: PointerEvent<HTMLImageElement>) {
    if (!photo || zoom <= 1 || e.button !== 0) return;
    e.preventDefault();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
      moved: false,
    };
    setDraggingId(photo.id);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent<HTMLImageElement>) {
    if (!photo) return;
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 4) d.moved = true;
    setView({
      photoId: photo.id,
      zoom,
      offset: { x: d.originX + dx, y: d.originY + dy },
    });
  }

  function onPointerUp(e: PointerEvent<HTMLImageElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.moved) suppressClickRef.current = true;
    dragRef.current = null;
    setDraggingId(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="admin-media-lightbox"
      aria-labelledby={isOpen ? titleId : undefined}
      aria-label={isOpen ? undefined : "相册照片大图预览"}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog) dialog.returnValue = "";
        if (isOpen) onClose();
      }}
    >
      {photo ? (
        <>
          <header className="admin-media-lightbox-head">
            <div className="admin-media-lightbox-title-wrap">
              <h2 id={titleId} className="admin-media-lightbox-title">
                {photo.title || `照片 #${photo.id}`}
              </h2>
              {total > 1 ? (
                <span className="admin-help admin-num">
                  {index + 1} / {total}
                </span>
              ) : null}
            </div>
            <div className="admin-media-lightbox-controls">
              <div className="admin-media-lightbox-zoom-group">
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  aria-label="缩小"
                  onClick={() => applyZoom(zoom - 0.25)}
                  disabled={zoom <= PHOTO_MIN_ZOOM}
                >
                  <ZoomOut size={13} />
                </button>
                <span className="admin-help admin-num" style={{ minWidth: 42, textAlign: "center" }}>
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  aria-label="放大"
                  onClick={() => applyZoom(zoom + 0.25)}
                  disabled={zoom >= PHOTO_MAX_ZOOM}
                >
                  <ZoomIn size={13} />
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  aria-label="重置缩放"
                  onClick={() =>
                    setView({ photoId: photo.id, zoom: 1, offset: { x: 0, y: 0 } })
                  }
                  disabled={zoom === 1 && offset.x === 0 && offset.y === 0}
                >
                  <RotateCcw size={13} />
                </button>
              </div>
              <form method="dialog" className="admin-media-lightbox-close-form">
                <button
                  type="submit"
                  className="admin-btn admin-btn-sm admin-btn-ghost"
                  aria-label="关闭预览"
                  title="关闭 (Esc)"
                >
                  <X size={15} />
                </button>
              </form>
            </div>
          </header>

          <div ref={stageRef} className="admin-media-lightbox-stage">
            {total > 1 ? (
              <button
                type="button"
                className="admin-media-lightbox-nav admin-media-lightbox-nav-prev"
                aria-label="上一张照片"
                onClick={onPrev}
              >
                <ChevronLeft size={20} />
              </button>
            ) : null}

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={photo.id}
              src={photo.url}
              alt={photo.title || `照片 #${photo.id}`}
              draggable={false}
              className={`admin-media-lightbox-img${zoom > 1 ? " is-zoomed" : ""}${isDragging ? " is-dragging" : ""}`}
              style={{
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom})`,
              }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onClick={() => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                applyZoom(zoom > 1 ? 1 : 2);
              }}
            />

            {total > 1 ? (
              <button
                type="button"
                className="admin-media-lightbox-nav admin-media-lightbox-nav-next"
                aria-label="下一张照片"
                onClick={onNext}
              >
                <ChevronRight size={20} />
              </button>
            ) : null}

            <div className="admin-media-lightbox-tip" aria-hidden="true">
              {zoom > 1
                ? "拖拽平移 · 点击还原 · 滚轮缩放"
                : "点击放大 · 滚轮缩放 · ← / → 切换 · Esc 关闭"}
            </div>
          </div>

          <footer className="admin-media-lightbox-foot">
            <div className="admin-media-lightbox-meta admin-help admin-num">
              {photo.caption ? <span>{photo.caption}</span> : null}
              {[photo.location, photo.camera, photo.takenAt]
                .filter(Boolean)
                .map((part, idx) => (
                  <span key={`${part}-${idx}`}>· {part}</span>
                ))}
              {photo.width > 0 && photo.height > 0 ? (
                <span>
                  · {photo.width} × {photo.height}
                </span>
              ) : null}
            </div>
            <div className="admin-media-lightbox-actions">
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => {
                  onClose();
                  onEdit(photo);
                }}
              >
                <Pencil size={12} />
                <span>编辑信息</span>
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={isCover}
                onClick={() => onSetCover(photo.url)}
              >
                <Star size={12} />
                <span>{isCover ? "当前封面" : "设为封面"}</span>
              </button>
              <a
                href={photo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="admin-btn admin-btn-sm"
              >
                <ExternalLink size={12} />
                <span>原图</span>
              </a>
            </div>
          </footer>
        </>
      ) : null}
    </dialog>
  );
}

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

  // Preview lightbox state (non-video photos)
  const [previewPhotoId, setPreviewPhotoId] = useState<number | null>(null);

  // Edit album metadata modal
  const [albumEditOpen, setAlbumEditOpen] = useState(false);
  const [editAlbumTitle, setEditAlbumTitle] = useState(initialAlbum.title);
  const [editAlbumSlug, setEditAlbumSlug] = useState(initialAlbum.slug);
  const [editAlbumDesc, setEditAlbumDesc] = useState(initialAlbum.description);
  const [editAlbumSort, setEditAlbumSort] = useState(
    String(initialAlbum.sortOrder),
  );
  const [editAlbumPublic, setEditAlbumPublic] = useState(initialAlbum.isPublic);
  const [editAlbumVisibility, setEditAlbumVisibility] = useState<
    "public" | "auth" | "password"
  >(initialAlbum.visibility ?? "public");
  const [editAlbumPassword, setEditAlbumPassword] = useState("");
  const [editAlbumHint, setEditAlbumHint] = useState(
    initialAlbum.accessHint ?? "",
  );
  const [savingAlbum, setSavingAlbum] = useState(false);
  const [albumModalError, setAlbumModalError] = useState<string | null>(null);

  // Edit photo metadata modal
  const [editingPhoto, setEditingPhoto] = useState<PhotoDto | null>(null);
  const [editPhotoTitle, setEditPhotoTitle] = useState("");
  const [editPhotoCaption, setEditPhotoCaption] = useState("");
  const [editPhotoLocation, setEditPhotoLocation] = useState("");
  const [editPhotoCamera, setEditPhotoCamera] = useState("");
  const [editPhotoTakenAt, setEditPhotoTakenAt] = useState("");
  const [editPhotoSort, setEditPhotoSort] = useState("0");
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [photoModalError, setPhotoModalError] = useState<string | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);

  async function onPickFromLibrary(item: MediaDto, resolvedUrl: string) {
    setNotice(null);
    try {
      await adminApi.post(`/api/admin/albums/${album.id}/photos`, {
        url: resolvedUrl,
        remotePath: item.remotePath,
        width: item.width,
        height: item.height,
        sizeBytes: item.sizeBytes,
        mime: item.mime,
        title: item.remotePath.split("/").pop()?.replace(/\.[^.]+$/, "") || "",
      });
      await refresh();
      setNotice({ type: "ok", text: "已从媒体库加入本相册" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "从媒体库添加照片失败"),
      });
    }
  }

  const previewablePhotos = photos.filter((item) => !isVideoMedia(item));
  const previewIndex =
    previewPhotoId !== null
      ? previewablePhotos.findIndex((item) => item.id === previewPhotoId)
      : -1;
  const previewPhoto =
    previewIndex >= 0 ? (previewablePhotos[previewIndex] ?? null) : null;

  function openAlbumEdit() {
    setEditAlbumTitle(album.title);
    setEditAlbumSlug(album.slug);
    setEditAlbumDesc(album.description);
    setEditAlbumSort(String(album.sortOrder));
    setEditAlbumPublic(album.isPublic);
    setEditAlbumVisibility(album.visibility ?? "public");
    setEditAlbumPassword("");
    setEditAlbumHint(album.accessHint ?? "");
    setAlbumModalError(null);
    setAlbumEditOpen(true);
  }

  async function onSaveAlbumEdit(e: SubmitEvent) {
    e.preventDefault();
    if (savingAlbum) return;
    setSavingAlbum(true);
    setAlbumModalError(null);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/albums/${album.id}`, {
        title: editAlbumTitle,
        slug: editAlbumSlug,
        description: editAlbumDesc,
        sortOrder: Number(editAlbumSort) || 0,
        isPublic: editAlbumPublic,
        visibility: editAlbumVisibility,
        accessHint: editAlbumHint,
        ...(editAlbumVisibility === "password" && editAlbumPassword.trim()
          ? { accessPassword: editAlbumPassword.trim() }
          : {}),
        ...(editAlbumVisibility !== "password" && album.hasPassword
          ? { clearAccessPassword: true }
          : {}),
      });
      setAlbumEditOpen(false);
      setAlbumModalError(null);
      await refresh();
      setNotice({ type: "ok", text: "相册信息已更新" });
    } catch (err) {
      setAlbumModalError(getApiErrorMessage(err, "更新相册信息失败"));
    } finally {
      setSavingAlbum(false);
    }
  }

  function openPhotoEdit(item: PhotoDto) {
    setEditingPhoto(item);
    setEditPhotoTitle(item.title);
    setEditPhotoCaption(item.caption);
    setEditPhotoLocation(item.location);
    setEditPhotoCamera(item.camera);
    setEditPhotoTakenAt(item.takenAt);
    setEditPhotoSort(String(item.sortOrder));
    setPhotoModalError(null);
  }

  async function onSavePhotoEdit(e: SubmitEvent) {
    e.preventDefault();
    if (!editingPhoto || savingPhoto) return;
    setSavingPhoto(true);
    setPhotoModalError(null);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/albums/photos/${editingPhoto.id}`, {
        title: editPhotoTitle,
        caption: editPhotoCaption,
        location: editPhotoLocation,
        camera: editPhotoCamera,
        takenAt: editPhotoTakenAt,
        sortOrder: Number(editPhotoSort) || 0,
      });
      setEditingPhoto(null);
      setPhotoModalError(null);
      await refresh();
      setNotice({ type: "ok", text: "照片元数据已更新" });
    } catch (err) {
      setPhotoModalError(getApiErrorMessage(err, "更新照片信息失败"));
    } finally {
      setSavingPhoto(false);
    }
  }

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
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={() => setMediaPickerOpen(true)}
          >
            <FolderOpen size={13} />
            <span>从媒体库添加</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={openAlbumEdit}
          >
            <Pencil size={13} />
            <span>编辑相册信息</span>
          </button>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      {/* Direct upload to ImgBed */}
      <div
        role="button"
        tabIndex={0}
        aria-label="点击或拖拽上传图片或视频到相册"
        className="admin-dropzone"
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileRef.current?.click();
          }
        }}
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
                    <button
                      type="button"
                      className="admin-media-thumb-btn"
                      onClick={() => setPreviewPhotoId(item.id)}
                      aria-label={`放大预览照片 ${item.title || `#${item.id}`}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.url}
                        alt={item.title || "照片"}
                        loading="lazy"
                      />
                      <span className="admin-media-zoom-hint" aria-hidden="true">
                        <ZoomIn size={13} />
                        <span>放大</span>
                      </span>
                    </button>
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
                      className="admin-btn admin-btn-sm"
                      aria-label={`编辑照片信息 ${item.title || `#${item.id}`}`}
                      title="编辑照片元数据"
                      onClick={() => openPhotoEdit(item)}
                    >
                      <Pencil size={12} />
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

      <AlbumPhotoLightbox
        photo={previewPhoto}
        index={previewIndex}
        total={previewablePhotos.length}
        isCover={previewPhoto ? album.cover === previewPhoto.url : false}
        onClose={() => setPreviewPhotoId(null)}
        onPrev={() => {
          if (previewablePhotos.length <= 1 || previewIndex < 0) return;
          const prevIdx =
            (previewIndex - 1 + previewablePhotos.length) %
            previewablePhotos.length;
          const target = previewablePhotos[prevIdx];
          if (target) setPreviewPhotoId(target.id);
        }}
        onNext={() => {
          if (previewablePhotos.length <= 1 || previewIndex < 0) return;
          const nextIdx = (previewIndex + 1) % previewablePhotos.length;
          const target = previewablePhotos[nextIdx];
          if (target) setPreviewPhotoId(target.id);
        }}
        onEdit={openPhotoEdit}
        onSetCover={(url) => void onSetCover(url)}
      />

      <AdminModalDialog
        open={albumEditOpen}
        title="编辑相册信息"
        subtitle={`相册 #${album.id}`}
        onClose={() => {
          setAlbumEditOpen(false);
          setAlbumModalError(null);
        }}
      >
        {albumModalError ? (
          <div role="alert" className="admin-banner admin-banner-error" style={{ marginBottom: 12 }}>
            <span>{albumModalError}</span>
          </div>
        ) : null}
        <form onSubmit={onSaveAlbumEdit} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">相册名称</label>
            <input
              className="admin-input"
              required
              value={editAlbumTitle}
              onChange={(e) => setEditAlbumTitle(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">Slug</label>
            <input
              className="admin-input admin-mono"
              required
              value={editAlbumSlug}
              onChange={(e) => setEditAlbumSlug(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">简介</label>
            <input
              className="admin-input"
              value={editAlbumDesc}
              onChange={(e) => setEditAlbumDesc(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">排序值</label>
            <input
              type="number"
              className="admin-input admin-mono"
              value={editAlbumSort}
              onChange={(e) => setEditAlbumSort(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">访问权限</label>
            <select
              className="admin-select"
              value={editAlbumVisibility}
              onChange={(e) =>
                setEditAlbumVisibility(
                  e.target.value as "public" | "auth" | "password",
                )
              }
            >
              <option value="public">公开可见</option>
              <option value="auth">仅登录访客可见</option>
              <option value="password">暗号加密相册</option>
            </select>
          </div>
          {editAlbumVisibility === "password" ? (
            <>
              <div className="admin-field">
                <label className="admin-label">
                  解锁暗号{album.hasPassword ? "（留空保持原暗号）" : " *"}
                </label>
                <input
                  type="password"
                  className="admin-input"
                  required={!album.hasPassword}
                  value={editAlbumPassword}
                  onChange={(e) => setEditAlbumPassword(e.target.value)}
                  placeholder={album.hasPassword ? "留空不修改" : "设置访问暗号"}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">暗号提示（选填）</label>
                <input
                  className="admin-input"
                  value={editAlbumHint}
                  onChange={(e) => setEditAlbumHint(e.target.value)}
                  placeholder="例如：一起去旅行的城市名"
                />
              </div>
            </>
          ) : null}
          <div
            className="admin-field admin-form-span-2"
            style={{ justifyContent: "flex-end", paddingBottom: 6 }}
          >
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={editAlbumPublic}
                onChange={(e) => setEditAlbumPublic(e.target.checked)}
              />
              <span>公开展示在前台照片墙</span>
            </label>
          </div>
          <div
            className="admin-form-span-2"
            style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
          >
            <button
              type="button"
              className="admin-btn"
              onClick={() => {
                setAlbumEditOpen(false);
                setAlbumModalError(null);
              }}
            >
              取消
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={savingAlbum}
            >
              {savingAlbum ? "保存中…" : "保存相册"}
            </button>
          </div>
        </form>
      </AdminModalDialog>

      <AdminModalDialog
        open={editingPhoto !== null}
        title="编辑照片元数据"
        subtitle={editingPhoto ? `照片 #${editingPhoto.id}` : undefined}
        onClose={() => {
          setEditingPhoto(null);
          setPhotoModalError(null);
        }}
      >
        {photoModalError ? (
          <div role="alert" className="admin-banner admin-banner-error" style={{ marginBottom: 12 }}>
            <span>{photoModalError}</span>
          </div>
        ) : null}
        <form onSubmit={onSavePhotoEdit} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">作品标题</label>
            <input
              className="admin-input"
              value={editPhotoTitle}
              onChange={(e) => setEditPhotoTitle(e.target.value)}
              placeholder="如：傍晚的鸭川"
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">拍摄地点</label>
            <input
              className="admin-input"
              value={editPhotoLocation}
              onChange={(e) => setEditPhotoLocation(e.target.value)}
              placeholder="如：京都"
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">相机器材</label>
            <input
              className="admin-input"
              value={editPhotoCamera}
              onChange={(e) => setEditPhotoCamera(e.target.value)}
              placeholder="如：Ricoh GR IIIx"
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">拍摄日期</label>
            <input
              className="admin-input admin-mono"
              value={editPhotoTakenAt}
              onChange={(e) => setEditPhotoTakenAt(e.target.value)}
              placeholder="如：2026.11"
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">排序值</label>
            <input
              type="number"
              className="admin-input admin-mono"
              value={editPhotoSort}
              onChange={(e) => setEditPhotoSort(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">配文</label>
            <textarea
              className="admin-textarea"
              rows={3}
              value={editPhotoCaption}
              onChange={(e) => setEditPhotoCaption(e.target.value)}
              placeholder="一句简短的画面记录…"
            />
          </div>
          <div
            className="admin-form-span-2"
            style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
          >
            <button
              type="button"
              className="admin-btn"
              onClick={() => setEditingPhoto(null)}
            >
              取消
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={savingPhoto}
            >
              {savingPhoto ? "保存中…" : "保存元数据"}
            </button>
          </div>
        </form>
      </AdminModalDialog>

      <AdminMediaPickerDialog
        open={mediaPickerOpen}
        onClose={() => setMediaPickerOpen(false)}
        mediaType="all"
        title="从媒体库添加到相册"
        onSelect={(item, resolvedUrl) => {
          void onPickFromLibrary(item, resolvedUrl);
        }}
      />
    </div>
  );
}
