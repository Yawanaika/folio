"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { isBlurredMediaUrl } from "@/lib/media-blur";
import { isVideoUrl, stripVideoHintHash } from "@/lib/media-type";
import type { CommentListResult } from "@/server/modules/comments/contracts";
import type { MemoDto } from "@/server/modules/memos/contracts";
import { CommentSection } from "../../_components/CommentSection";
import { ProtectedImage } from "../../_components/ProtectedImage";
import { formatEditorialDateTime } from "../../_components/format";

export function MemoDetailClient({
  memo,
  html,
  authorName,
  authorAvatar,
  initialComments,
}: {
  memo: MemoDto;
  html: string;
  authorName: string;
  authorAvatar: string;
  initialComments: CommentListResult;
}) {
  const [likes, setLikes] = useState(memo.likes);
  const [liked, setLiked] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [commentCount, setCommentCount] = useState(memo.commentCount);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/memos?likedIdsOnly=1&ids=${memo.id}`, {
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { likedIds?: number[] } | null) => {
        if (!cancelled && Array.isArray(data?.likedIds)) {
          setLiked(data.likedIds.includes(memo.id));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [memo.id]);

  useEffect(() => {
    if (!previewImg) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewImg(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [previewImg]);

  async function onToggleLike() {
    if (likeBusy) return;
    setLikeBusy(true);
    try {
      const res = await fetch(`/api/memos/${memo.id}/like`, {
        method: liked ? "DELETE" : "POST",
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { likes: number; liked: boolean };
      setLikes(data.likes);
      setLiked(data.liked);
    } catch {
      // ignore transient error
    } finally {
      setLikeBusy(false);
    }
  }

  const initialLetter = (authorName.trim() || "F").slice(0, 1);

  return (
    <div className="memo-detail-wrap">
      <article className={`memo-card${memo.isPinned ? " pinned" : ""}`}>
        <header className="memo-card-head">
          <div className="memo-author-info">
            <div className="memo-avatar">
              {authorAvatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={authorAvatar} alt={authorName} />
              ) : (
                <span>{initialLetter}</span>
              )}
            </div>
            <div className="memo-author-meta">
              <div className="memo-author-row">
                <span className="memo-author-name">{authorName}</span>
                {memo.isPinned ? (
                  <span className="memo-pin-badge">置顶</span>
                ) : null}
                {memo.mood ? (
                  <span className="memo-mood-badge">{memo.mood}</span>
                ) : null}
              </div>
              <time className="memo-time" dateTime={memo.createdAt}>
                {formatEditorialDateTime(memo.createdAt, memo.createdAt)}
              </time>
            </div>
          </div>
        </header>

        {html ? (
          <div
            className="memo-content prose memo-prose"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <div className="memo-content">{memo.content}</div>
        )}

        {memo.images.length > 0 ? (
          <div
            className={`memo-images count-${Math.min(memo.images.length, 3)}`}
          >
            {memo.images.map((src, idx) =>
              isVideoUrl(src) ? (
                <div key={`vid-${idx}`} className="memo-video-wrap">
                  <video
                    src={stripVideoHintHash(src)}
                    controls
                    playsInline
                    preload="metadata"
                    className="memo-video"
                  />
                </div>
              ) : isBlurredMediaUrl(src) ? (
                <div
                  key={`img-${idx}`}
                  className="memo-image-btn is-protected"
                >
                  <ProtectedImage
                    src={src}
                    alt=""
                    compact
                    frameClassName="memo-blur-frame"
                    onClickRevealed={(resolved) => setPreviewImg(resolved)}
                  />
                </div>
              ) : (
                <button
                  key={`img-${idx}`}
                  type="button"
                  className="memo-image-btn"
                  onClick={() => setPreviewImg(src)}
                  aria-label="查看大图"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" loading="lazy" />
                </button>
              ),
            )}
          </div>
        ) : null}

        {memo.tagList.length > 0 ? (
          <div className="memo-tags">
            {memo.tagList.map((tag) => (
              <Link
                key={tag}
                href={`/memos?tag=${encodeURIComponent(tag)}`}
                className="memo-tag-link"
              >
                #{tag}
              </Link>
            ))}
          </div>
        ) : null}

        <footer className="memo-actions">
          <button
            type="button"
            className={`memo-action-btn${liked ? " active" : ""}`}
            disabled={likeBusy}
            onClick={() => void onToggleLike()}
            aria-pressed={liked}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill={liked ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
            <span>{likes > 0 ? likes : "赞"}</span>
          </button>
          <span className="meta-line" style={{ marginLeft: "auto" }}>
            {commentCount} 条评论
          </span>
        </footer>
      </article>

      <section style={{ marginTop: 28 }} aria-label="评论">
        <CommentSection
          key={memo.id}
          targetType="memo"
          targetId={memo.id}
          initialData={initialComments}
          placeholder="回应这条碎碎念…"
          onCountChange={setCommentCount}
        />
      </section>

      {previewImg && typeof document !== "undefined"
        ? createPortal(
            <div
              className="lightbox-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="大图预览"
              onClick={() => setPreviewImg(null)}
            >
              <div
                className="memo-img-modal"
                onClick={(e) => e.stopPropagation()}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewImg}
                  alt="预览大图"
                  className="lightbox-img"
                />
                <button
                  type="button"
                  className="like-button"
                  onClick={() => setPreviewImg(null)}
                >
                  关闭
                </button>
              </div>
            </div>,
            document.querySelector(".site-root") ?? document.body,
          )
        : null}
    </div>
  );
}
