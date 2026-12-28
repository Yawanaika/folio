"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { isBlurredMediaUrl } from "@/lib/media-blur";
import { isVideoMedia, stripVideoHintHash } from "@/lib/media-type";
import type { AlbumDto, PhotoDto } from "@/server/modules/albums/contracts";
import { CommentSection } from "../_components/CommentSection";
import { ProtectedImage } from "../_components/ProtectedImage";

interface PhotoGalleryClientProps {
  albums: AlbumDto[];
  photos: PhotoDto[];
  initialAlbumSlug?: string;
}

export function PhotoGalleryClient({
  albums,
  photos,
  initialAlbumSlug = "",
}: PhotoGalleryClientProps) {
  const [activeSlug, setActiveSlug] = useState(initialAlbumSlug);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showComments, setShowComments] = useState(false);
  const [revealedMap, setRevealedMap] = useState<Record<number, string>>({});

  const visiblePhotos = activeSlug
    ? photos.filter((p) => p.albumSlug === activeSlug)
    : photos;

  const activePhoto =
    lightboxIndex !== null ? visiblePhotos[lightboxIndex] ?? null : null;

  useEffect(() => {
    if (lightboxIndex === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (event.key === "Escape") {
        setLightboxIndex(null);
        setShowComments(false);
      } else if (!isTyping && event.key === "ArrowRight") {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev + 1) % visiblePhotos.length,
        );
      } else if (!isTyping && event.key === "ArrowLeft") {
        setLightboxIndex((prev) =>
          prev === null
            ? null
            : (prev - 1 + visiblePhotos.length) % visiblePhotos.length,
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [lightboxIndex, visiblePhotos.length]);

  return (
    <div>
      {albums.length > 0 ? (
        <nav className="filter-tabs" aria-label="相册筛选">
          <button
            type="button"
            className={`filter-tab filter-tab-btn${activeSlug === "" ? " active" : ""}`}
            onClick={() => {
              setActiveSlug("");
              setLightboxIndex(null);
              setRevealedMap({});
            }}
          >
            全部影像 ({photos.length})
          </button>
          {albums.map((alb) =>
            alb.visibility && alb.visibility !== "public" ? (
              <Link
                key={alb.id}
                href={`/photos/${encodeURIComponent(alb.slug)}`}
                className="filter-tab"
                title={alb.locked ? "加密 / 成员可见影集，点击前往解锁" : "私密影集独立页"}
              >
                {alb.locked ? "🔒 " : "🔓 "}
                {alb.title} ({alb.photoCount})
              </Link>
            ) : (
              <button
                key={alb.id}
                type="button"
                className={`filter-tab filter-tab-btn${activeSlug === alb.slug ? " active" : ""}`}
                onClick={() => {
                  setActiveSlug(alb.slug);
                  setLightboxIndex(null);
                  setRevealedMap({});
                }}
              >
                {alb.title} ({alb.photoCount})
              </button>
            ),
          )}
        </nav>
      ) : null}

      {activeSlug ? (
        <div className="meta-line" style={{ marginBottom: 16 }}>
          <Link
            href={`/photos/${encodeURIComponent(activeSlug)}`}
            className="section-more"
          >
            打开此影集独立分享页 →
          </Link>
        </div>
      ) : null}

      {visiblePhotos.length === 0 ? (
        <div className="empty-sheet">
          影集尚在整理中，暂无公开照片。
        </div>
      ) : (
        <div className="photo-masonry">
          {visiblePhotos.map((item, idx) => {
            const isVideo = isVideoMedia(item);
            const isProtected = !isVideo && isBlurredMediaUrl(item.url);
            const metaLine = [item.location, item.camera, item.takenAt || item.albumTitle]
              .filter(Boolean)
              .join(" · ");
            return (
              <figure
                key={item.id}
                className={`photo-frame stagger-item${isProtected ? " is-protected" : ""}`}
                style={{ "--stagger-i": Math.min(idx, 10) } as CSSProperties}
                role={isProtected ? undefined : "button"}
                tabIndex={isProtected ? undefined : 0}
                aria-label={
                  isProtected
                    ? undefined
                    : `查看大图：${item.title || item.albumTitle || "摄影作品"}`
                }
                onClick={isProtected ? undefined : () => setLightboxIndex(idx)}
                onKeyDown={
                  isProtected
                    ? undefined
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setLightboxIndex(idx);
                        }
                      }
                }
              >
                <div className="photo-img-box">
                  {isVideo ? (
                    <>
                      <video
                        src={stripVideoHintHash(item.url)}
                        muted
                        playsInline
                        preload="metadata"
                      />
                      <span className="photo-video-badge" aria-hidden="true">
                        ▶ 视频
                      </span>
                    </>
                  ) : isProtected ? (
                    <ProtectedImage
                      src={item.url}
                      alt={item.title || item.caption || "摄影作品"}
                      width={item.width || undefined}
                      height={item.height || undefined}
                      compact
                      frameClassName="photo-blur-frame"
                      onClickRevealed={(resolvedSrc) => {
                        setRevealedMap((prev) =>
                          prev[item.id] === resolvedSrc
                            ? prev
                            : { ...prev, [item.id]: resolvedSrc },
                        );
                        setLightboxIndex(idx);
                      }}
                      onReblur={() =>
                        setRevealedMap((prev) => {
                          if (!(item.id in prev)) return prev;
                          const next = { ...prev };
                          delete next[item.id];
                          return next;
                        })
                      }
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.url}
                      alt={item.title || item.caption || "摄影作品"}
                      loading="lazy"
                      decoding="async"
                      width={item.width || undefined}
                      height={item.height || undefined}
                    />
                  )}
                </div>
                <figcaption className="photo-caption-bar">
                  <div className="photo-caption-head">
                    <div className="photo-title">
                      {item.title || item.albumTitle || "无题"}
                    </div>
                    <span className="photo-index-num" aria-hidden="true">
                      NO. {String(idx + 1).padStart(2, "0")}
                    </span>
                  </div>
                  {metaLine ? <div className="photo-meta">{metaLine}</div> : null}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}

      {activePhoto && lightboxIndex !== null && typeof document !== "undefined"
        ? createPortal(
            <div
              className="lightbox-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={activePhoto.title || "照片大图预览"}
              onClick={() => {
                setLightboxIndex(null);
                setShowComments(false);
              }}
            >
              <div
                className="lightbox-sheet"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="lightbox-stage">
                  {isVideoMedia(activePhoto) ? (
                    <video
                      key={activePhoto.id}
                      src={stripVideoHintHash(activePhoto.url)}
                      controls
                      autoPlay
                      playsInline
                      preload="metadata"
                      className="lightbox-video"
                    />
                  ) : (
                    <ProtectedImage
                      key={activePhoto.id}
                      src={activePhoto.url}
                      initialRevealedSrc={revealedMap[activePhoto.id] ?? null}
                      onReblur={() =>
                        setRevealedMap((prev) => {
                          if (!(activePhoto.id in prev)) return prev;
                          const next = { ...prev };
                          delete next[activePhoto.id];
                          return next;
                        })
                      }
                      alt={
                        activePhoto.title || activePhoto.caption || "摄影作品"
                      }
                      className="lightbox-img"
                      frameClassName="lightbox-blur-frame"
                      loading="eager"
                    />
                  )}
            </div>

            <div className="lightbox-info">
              <div>
                <h2 className="lightbox-title">
                  {activePhoto.title || "无题"}
                </h2>
                {activePhoto.caption ? (
                  <p className="lightbox-caption">{activePhoto.caption}</p>
                ) : null}
                <div className="meta-line">
                  {activePhoto.albumTitle ? (
                    <span>{activePhoto.albumTitle}</span>
                  ) : null}
                  {activePhoto.location ? (
                    <>
                      <span className="meta-sep">/</span>
                      <span>{activePhoto.location}</span>
                    </>
                  ) : null}
                  {activePhoto.camera ? (
                    <>
                      <span className="meta-sep">/</span>
                      <span>{activePhoto.camera}</span>
                    </>
                  ) : null}
                  {activePhoto.takenAt ? (
                    <>
                      <span className="meta-sep">/</span>
                      <span>{activePhoto.takenAt}</span>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="lightbox-nav">
                <span className="meta-line">
                  {lightboxIndex + 1} / {visiblePhotos.length}
                </span>
                {visiblePhotos.length > 1 ? (
                  <>
                    <button
                      type="button"
                      className="like-button"
                      onClick={() =>
                        setLightboxIndex(
                          (lightboxIndex - 1 + visiblePhotos.length) %
                            visiblePhotos.length,
                        )
                      }
                    >
                      上一张
                    </button>
                    <button
                      type="button"
                      className="like-button"
                      onClick={() =>
                        setLightboxIndex(
                          (lightboxIndex + 1) % visiblePhotos.length,
                        )
                      }
                    >
                      下一张
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className={`like-button${showComments ? " liked" : ""}`}
                  onClick={() => setShowComments((v) => !v)}
                >
                  {showComments ? "收起评论" : "照片评论"}
                </button>
                <button
                  type="button"
                  className="like-button"
                  onClick={() => {
                    setLightboxIndex(null);
                    setShowComments(false);
                  }}
                >
                  关闭
                </button>
              </div>
            </div>

            {showComments ? (
              <div className="lightbox-comments">
                <CommentSection
                  key={`photo-${activePhoto.id}`}
                  targetType="photo"
                  targetId={activePhoto.id}
                  title="照片评论"
                  placeholder="说说这张照片给你的感受…"
                  compact
                />
              </div>
            ) : null}
          </div>
        </div>,
            document.querySelector(".site-root") ?? document.body,
          )
        : null}
    </div>
  );
}
