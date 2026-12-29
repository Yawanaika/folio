"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { adminApi, formatBytes, formatDateTime } from "@/lib/admin-api";
import type { MediaDto, MediaReferenceDto } from "@/server/modules/media/contracts";

function getReferenceHref(ref: MediaReferenceDto): string | null {
  switch (ref.source) {
    case "post":
    case "draft":
      return `/admin/posts/${ref.id}`;
    case "album":
      return `/admin/albums/${ref.id}`;
    case "photo":
      return "/admin/albums";
    case "memo":
      return "/admin/memos";
    case "book":
      return "/admin/books";
    case "series":
      return "/admin/series";
    case "project":
      return "/admin/projects";
    case "friend":
      return "/admin/friends";
    case "anime":
      return "/admin/anime";
    case "bookmark":
      return "/admin/bookmarks";
    case "music":
      return "/admin/music";
    case "setting":
    case "user":
      return "/admin/settings";
    default:
      return null;
  }
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

function clampZoom(value: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)) * 100) / 100;
}

export interface MediaLightboxDialogProps {
  item: MediaDto | null;
  index: number;
  total: number;
  togglingId: number | null;
  copiedKey: string | null;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleBlur: (item: MediaDto) => void;
  onCopyUrl: (item: MediaDto) => void;
  onCopyMarkdown: (item: MediaDto) => void;
}

interface ImageViewState {
  itemId: number;
  zoom: number;
  offset: { x: number; y: number };
  loadFailed: boolean;
}

interface MediaLightboxContentProps {
  item: MediaDto;
  index: number;
  total: number;
  titleId: string;
  closeBtnRef: React.RefObject<HTMLButtonElement | null>;
  togglingId: number | null;
  copiedKey: string | null;
  onPrev: () => void;
  onNext: () => void;
  onToggleBlur: (item: MediaDto) => void;
  onCopyUrl: (item: MediaDto) => void;
  onCopyMarkdown: (item: MediaDto) => void;
}

function MediaLightboxContent({
  item,
  index,
  total,
  titleId,
  closeBtnRef,
  togglingId,
  copiedKey,
  onPrev,
  onNext,
  onToggleBlur,
  onCopyUrl,
  onCopyMarkdown,
}: MediaLightboxContentProps) {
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

  const [viewState, setViewState] = useState<ImageViewState>(() => ({
    itemId: item.id,
    zoom: 1,
    offset: { x: 0, y: 0 },
    loadFailed: false,
  }));
  const [draggingItemId, setDraggingItemId] = useState<number | null>(null);
  const [refsState, setRefsState] = useState<{
    itemId: number;
    loading: boolean;
    error: boolean;
    items: MediaReferenceDto[];
  }>({
    itemId: item.id,
    loading: true,
    error: false,
    items: [],
  });

  useEffect(() => {
    let cancelled = false;
    void adminApi
      .get<{ id: number; count: number; references: MediaReferenceDto[] }>(
        `/api/admin/media/${item.id}/references`,
      )
      .then((res) => {
        if (cancelled) return;
        setRefsState({
          itemId: item.id,
          loading: false,
          error: false,
          items: res.references ?? [],
        });
      })
      .catch(() => {
        if (cancelled) return;
        setRefsState({
          itemId: item.id,
          loading: false,
          error: true,
          items: [],
        });
      });
    return () => {
      cancelled = true;
    };
  }, [item.id]);

  const refsLoading = refsState.itemId !== item.id || refsState.loading;
  const refsError = refsState.itemId === item.id && refsState.error;
  const references = refsState.itemId === item.id ? refsState.items : [];

  const isSameItem = viewState.itemId === item.id;
  const zoom = isSameItem ? viewState.zoom : 1;
  const offset = isSameItem ? viewState.offset : { x: 0, y: 0 };
  const loadFailed = isSameItem ? viewState.loadFailed : false;
  const isDragging = draggingItemId === item.id;

  const zoomPercent = Math.round(zoom * 100);
  const urlCopied = copiedKey === `url:${item.id}`;
  const mdCopied = copiedKey === `md:${item.id}`;
  const dimensionText =
    item.width > 0 && item.height > 0
      ? `${item.width} × ${item.height}`
      : item.mime || "image";

  function applyZoom(nextZoom: number) {
    const clamped = clampZoom(nextZoom);
    setViewState((prev) => {
      const currentOffset = prev.itemId === item.id ? prev.offset : { x: 0, y: 0 };
      const currentFailed = prev.itemId === item.id ? prev.loadFailed : false;
      return {
        itemId: item.id,
        zoom: clamped,
        offset: clamped <= 1 ? { x: 0, y: 0 } : currentOffset,
        loadFailed: currentFailed,
      };
    });
  }

  function stepZoom(delta: number) {
    setViewState((prev) => {
      const baseZoom = prev.itemId === item.id ? prev.zoom : 1;
      const baseOffset = prev.itemId === item.id ? prev.offset : { x: 0, y: 0 };
      const baseFailed = prev.itemId === item.id ? prev.loadFailed : false;
      const next = clampZoom(baseZoom + delta);
      return {
        itemId: item.id,
        zoom: next,
        offset: next <= 1 ? { x: 0, y: 0 } : baseOffset,
        loadFailed: baseFailed,
      };
    });
  }

  function resetZoom() {
    setViewState((prev) => ({
      itemId: item.id,
      zoom: 1,
      offset: { x: 0, y: 0 },
      loadFailed: prev.itemId === item.id ? prev.loadFailed : false,
    }));
  }

  function toggleQuickZoom() {
    if (zoom > 1) {
      resetZoom();
    } else {
      setViewState((prev) => ({
        itemId: item.id,
        zoom: 2,
        offset: { x: 0, y: 0 },
        loadFailed: prev.itemId === item.id ? prev.loadFailed : false,
      }));
    }
  }

  // Non-passive wheel zoom over the preview stage
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
      setViewState((prev) => {
        const baseZoom = prev.itemId === item.id ? prev.zoom : 1;
        const baseOffset = prev.itemId === item.id ? prev.offset : { x: 0, y: 0 };
        const baseFailed = prev.itemId === item.id ? prev.loadFailed : false;
        const next = clampZoom(baseZoom + delta);
        return {
          itemId: item.id,
          zoom: next,
          offset: next <= 1 ? { x: 0, y: 0 } : baseOffset,
          loadFailed: baseFailed,
        };
      });
    };

    stageEl.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stageEl.removeEventListener("wheel", onWheel);
    };
  }, [item.id]);

  // Keyboard navigation & zoom controls (Esc is handled natively by <dialog>)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === "ArrowLeft" && total > 1) {
        event.preventDefault();
        dragRef.current = null;
        onPrev();
      } else if (event.key === "ArrowRight" && total > 1) {
        event.preventDefault();
        dragRef.current = null;
        onNext();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setViewState((prev) => {
          const baseZoom = prev.itemId === item.id ? prev.zoom : 1;
          const baseOffset = prev.itemId === item.id ? prev.offset : { x: 0, y: 0 };
          const baseFailed = prev.itemId === item.id ? prev.loadFailed : false;
          return {
            itemId: item.id,
            zoom: clampZoom(baseZoom + ZOOM_STEP),
            offset: baseOffset,
            loadFailed: baseFailed,
          };
        });
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        setViewState((prev) => {
          const baseZoom = prev.itemId === item.id ? prev.zoom : 1;
          const baseOffset = prev.itemId === item.id ? prev.offset : { x: 0, y: 0 };
          const baseFailed = prev.itemId === item.id ? prev.loadFailed : false;
          const next = clampZoom(baseZoom - ZOOM_STEP);
          return {
            itemId: item.id,
            zoom: next,
            offset: next <= 1 ? { x: 0, y: 0 } : baseOffset,
            loadFailed: baseFailed,
          };
        });
      } else if (event.key === "0") {
        event.preventDefault();
        setViewState((prev) => ({
          itemId: item.id,
          zoom: 1,
          offset: { x: 0, y: 0 },
          loadFailed: prev.itemId === item.id ? prev.loadFailed : false,
        }));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [item.id, onNext, onPrev, total]);

  function onImagePointerDown(event: PointerEvent<HTMLImageElement>) {
    if (event.button !== 0 || zoom <= 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
      moved: false,
    };
    setDraggingItemId(item.id);
  }

  function onImagePointerMove(event: PointerEvent<HTMLImageElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    if (drag.moved) {
      setViewState((prev) => ({
        itemId: item.id,
        zoom: prev.itemId === item.id ? prev.zoom : zoom,
        offset: { x: drag.originX + dx, y: drag.originY + dy },
        loadFailed: false,
      }));
    }
  }

  function onImagePointerUp(event: PointerEvent<HTMLImageElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag.moved) {
      suppressClickRef.current = true;
    }
    dragRef.current = null;
    setDraggingItemId(null);
  }

  function onImageClick() {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    toggleQuickZoom();
  }

  return (
    <>
      <header className="admin-media-lightbox-head">
        <div className="admin-media-lightbox-title-wrap">
          <h2
            id={titleId}
            className="admin-media-lightbox-title admin-mono"
            title={item.remotePath}
          >
            {item.remotePath}
          </h2>
          <span className="admin-help admin-num">
            {index + 1} / {total}
          </span>
          {item.isBlurred ? (
            <span className="admin-media-lightbox-blur-pill">
              <EyeOff size={11} />
              <span>已模糊保护</span>
            </span>
          ) : null}
        </div>

        <div className="admin-media-lightbox-controls">
          <div className="admin-media-lightbox-zoom-group" role="group" aria-label="缩放控制">
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => stepZoom(-ZOOM_STEP)}
              aria-label="缩小"
              title="缩小 (-)"
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-num"
              onClick={() => applyZoom(1)}
              title="重置为适应窗口 (0)"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => stepZoom(ZOOM_STEP)}
              aria-label="放大"
              title="放大 (+)"
            >
              <ZoomIn size={13} />
            </button>
            {zoom !== 1 || offset.x !== 0 || offset.y !== 0 ? (
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={resetZoom}
                aria-label="重置视图"
                title="重置视图 (0)"
              >
                <RotateCcw size={13} />
              </button>
            ) : null}
          </div>

          <form method="dialog" className="admin-media-lightbox-close-form">
            <button
              ref={closeBtnRef}
              type="submit"
              className="admin-btn admin-btn-sm"
              aria-label="关闭大图预览"
            >
              <X size={14} />
              <span>关闭</span>
            </button>
          </form>
        </div>
      </header>

      <div ref={stageRef} className="admin-media-lightbox-stage">
        {total > 1 ? (
          <button
            type="button"
            className="admin-media-lightbox-nav admin-media-lightbox-nav-prev"
            onClick={() => {
              dragRef.current = null;
              onPrev();
            }}
            aria-label="上一张图片"
            title="上一张 (←)"
          >
            <ChevronLeft size={20} />
          </button>
        ) : null}

        {loadFailed ? (
          <div className="admin-media-lightbox-error">
            <div>图片加载失败，可尝试新标签页打开原图。</div>
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="admin-btn admin-btn-sm"
            >
              <ExternalLink size={12} />
              <span>新标签页打开</span>
            </a>
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={item.id}
            src={item.url}
            alt={item.remotePath}
            draggable={false}
            className={`admin-media-lightbox-img${zoom > 1 ? " is-zoomed" : ""}${isDragging ? " is-dragging" : ""}`}
            style={{
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom})`,
            }}
            onPointerDown={onImagePointerDown}
            onPointerMove={onImagePointerMove}
            onPointerUp={onImagePointerUp}
            onPointerCancel={onImagePointerUp}
            onClick={onImageClick}
            onError={() =>
              setViewState({
                itemId: item.id,
                zoom: 1,
                offset: { x: 0, y: 0 },
                loadFailed: true,
              })
            }
          />
        )}

        {total > 1 ? (
          <button
            type="button"
            className="admin-media-lightbox-nav admin-media-lightbox-nav-next"
            onClick={() => {
              dragRef.current = null;
              onNext();
            }}
            aria-label="下一张图片"
            title="下一张 (→)"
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

      <div className="admin-media-lightbox-refs">
        <span className="admin-media-lightbox-refs-label">
          <Link2 size={12} />
          <span>站内引用</span>
        </span>
        {refsLoading ? (
          <span className="admin-help">正在扫描引用关系…</span>
        ) : refsError ? (
          <span className="admin-help">引用信息加载失败</span>
        ) : references.length === 0 ? (
          <span className="admin-help">未发现站内引用（可作为孤立资源清理）</span>
        ) : (
          <div className="admin-media-lightbox-refs-list">
            {references.map((ref, refIdx) => {
              const href = getReferenceHref(ref);
              return href ? (
                <Link
                  key={`${ref.source}-${ref.id}-${refIdx}`}
                  href={href}
                  className="admin-media-ref-pill"
                >
                  {ref.label}
                </Link>
              ) : (
                <span
                  key={`${ref.source}-${ref.id}-${refIdx}`}
                  className="admin-media-ref-pill"
                >
                  {ref.label}
                </span>
              );
            })}
          </div>
        )}
      </div>

      <footer className="admin-media-lightbox-foot">
        <div className="admin-media-lightbox-meta admin-help admin-num">
          <span>{dimensionText}</span>
          <span>·</span>
          <span>{formatBytes(item.sizeBytes)}</span>
          {item.mime ? (
            <>
              <span>·</span>
              <span>{item.mime}</span>
            </>
          ) : null}
          <span>·</span>
          <span>{item.uploadChannel}</span>
          <span>·</span>
          <span>{formatDateTime(item.createdAt)}</span>
        </div>

        <div className="admin-media-lightbox-actions">
          <button
            type="button"
            className={`admin-btn admin-btn-sm${item.isBlurred ? " admin-media-btn-blur-active" : ""}`}
            disabled={togglingId === item.id}
            onClick={() => onToggleBlur(item)}
          >
            {item.isBlurred ? <EyeOff size={12} /> : <Eye size={12} />}
            <span>{item.isBlurred ? "已模糊" : "模糊"}</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={() => onCopyUrl(item)}
          >
            {urlCopied ? <Check size={12} /> : <Copy size={12} />}
            <span>{urlCopied ? "已复制" : "直链"}</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={() => onCopyMarkdown(item)}
          >
            {mdCopied ? <Check size={12} /> : <Copy size={12} />}
            <span>{mdCopied ? "已复制" : "MD"}</span>
          </button>
          <a
            href={item.url}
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
  );
}

export function MediaLightboxDialog({
  item,
  index,
  total,
  togglingId,
  copiedKey,
  onClose,
  onPrev,
  onNext,
  onToggleBlur,
  onCopyUrl,
  onCopyMarkdown,
}: MediaLightboxDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const isOpen = item !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
        closeBtnRef.current?.focus();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Light-dismiss fallback for browsers without native <dialog closedby="any"> (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (event: globalThis.PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      pressedOutside = event.target === dialog && isOutside(event);
    };
    const onPointerUp = (event: globalThis.PointerEvent) => {
      if (pressedOutside && event.target === dialog && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="admin-media-lightbox"
      aria-labelledby={isOpen ? titleId : undefined}
      aria-label={isOpen ? undefined : "图片大图预览"}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog) dialog.returnValue = "";
        if (isOpen) onClose();
      }}
    >
      {item ? (
        <MediaLightboxContent
          item={item}
          index={index}
          total={total}
          titleId={titleId}
          closeBtnRef={closeBtnRef}
          togglingId={togglingId}
          copiedKey={copiedKey}
          onPrev={onPrev}
          onNext={onNext}
          onToggleBlur={onToggleBlur}
          onCopyUrl={onCopyUrl}
          onCopyMarkdown={onCopyMarkdown}
        />
      ) : null}
    </dialog>
  );
}
