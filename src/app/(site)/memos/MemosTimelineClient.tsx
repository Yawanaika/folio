"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { isBlurredMediaUrl } from "@/lib/media-blur";
import { isVideoUrl, stripVideoHintHash } from "@/lib/media-type";
import type { MemoDto, MemoListResult } from "@/server/modules/memos/contracts";
import { CommentSection } from "../_components/CommentSection";
import { ContentLockGate } from "../_components/ContentLockGate";
import { ProtectedImage } from "../_components/ProtectedImage";
import { buildPagedHref, formatEditorialDateTime } from "../_components/format";

export function MemosTimelineClient({
  initialData,
  initialTag,
  authorName,
  authorAvatar,
  renderedHtmlById = {},
}: {
  initialData: MemoListResult;
  initialTag: string;
  authorName: string;
  authorAvatar: string;
  renderedHtmlById?: Record<number, string>;
}) {
  const [likeOverrides, setLikeOverrides] = useState<Record<number, number>>({});
  const [commentCountOverrides, setCommentCountOverrides] = useState<
    Record<number, number>
  >({});
  const items = initialData.items.map((m) => {
    const nextLikes = m.id in likeOverrides ? likeOverrides[m.id]! : m.likes;
    const nextCommentCount =
      m.id in commentCountOverrides
        ? commentCountOverrides[m.id]!
        : m.commentCount;
    if (nextLikes === m.likes && nextCommentCount === m.commentCount) return m;
    return { ...m, likes: nextLikes, commentCount: nextCommentCount };
  });
  const [likedIds, setLikedIds] = useState<Set<number>>(new Set());
  const [likeBusyId, setLikeBusyId] = useState<number | null>(null);
  const [openCommentIds, setOpenCommentIds] = useState<Set<number>>(new Set());
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  // Hydrate visitor's liked memo IDs via lightweight likedIdsOnly query (~30B instead of 20 full memos)
  useEffect(() => {
    if (initialData.items.length === 0) return;
    let cancelled = false;
    const ids = initialData.items.map((m) => m.id).join(",");
    void fetch(`/api/memos?likedIdsOnly=1&ids=${encodeURIComponent(ids)}`, {
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { likedIds?: number[] } | null) => {
        if (!cancelled && Array.isArray(data?.likedIds)) {
          setLikedIds(new Set(data.likedIds));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialData.items]);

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

  async function onToggleLike(memoItem: MemoDto) {
    if (likeBusyId === memoItem.id) return;
    const alreadyLiked = likedIds.has(memoItem.id);
    setLikeBusyId(memoItem.id);
    try {
      const res = await fetch(`/api/memos/${memoItem.id}/like`, {
        method: alreadyLiked ? "DELETE" : "POST",
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { likes: number; liked: boolean };
      setLikeOverrides((prev) => ({ ...prev, [memoItem.id]: data.likes }));
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (data.liked) next.add(memoItem.id);
        else next.delete(memoItem.id);
        return next;
      });
    } catch {
      // Ignore transient network errors on like toggle
    } finally {
      setLikeBusyId(null);
    }
  }

  function toggleComments(memoId: number) {
    setOpenCommentIds((prev) => {
      const next = new Set(prev);
      if (next.has(memoId)) next.delete(memoId);
      else next.add(memoId);
      return next;
    });
  }

  function buildPageHref(nextPage: number): string {
    return buildPagedHref("/memos", nextPage, { tag: initialTag || undefined });
  }

  const initialLetter = (authorName.trim() || "F").slice(0, 1);

  return (
    <div>
      {initialData.tags.length > 0 ? (
        <nav className="filter-tabs" aria-label="按标签筛选碎碎念">
          <Link
            href="/memos"
            className={`filter-tab${!initialTag ? " active" : ""}`}
          >
            全部
          </Link>
          {initialData.tags.slice(0, 16).map((t) => (
            <Link
              key={t.name}
              href={`/memos?tag=${encodeURIComponent(t.name)}`}
              className={`filter-tab${initialTag === t.name ? " active" : ""}`}
            >
              #{t.name} ({t.count})
            </Link>
          ))}
        </nav>
      ) : null}

      {items.length === 0 ? (
        <div className="empty-sheet">
          {initialTag
            ? `标签 #${initialTag} 下暂无碎碎念。`
            : "还没有发过碎碎念。"}
        </div>
      ) : (
        <div className="memos-feed">
          {items.map((item) => {
            const isLiked = likedIds.has(item.id);
            const commentsOpen = openCommentIds.has(item.id);
            return (
              <article
                key={item.id}
                id={`memo-${item.id}`}
                className={`memo-card${item.isPinned ? " pinned" : ""}`}
              >
                <header className="memo-card-head">
                  <div className="memo-author-info">
                    <div className="memo-avatar">
                      {authorAvatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={authorAvatar} alt={authorName} loading="lazy" />
                      ) : (
                        <span>{initialLetter}</span>
                      )}
                    </div>
                    <div className="memo-author-meta">
                      <div className="memo-author-row">
                        <span className="memo-author-name">{authorName}</span>
                        {item.isPinned ? (
                          <span className="memo-pin-badge">置顶</span>
                        ) : null}
                        {item.mood ? (
                          <span className="memo-mood-badge">{item.mood}</span>
                        ) : null}
                      </div>
                      <Link
                        href={`/memos/${item.id}`}
                        className="memo-time-link"
                        title="打开这条碎碎念的永久链接"
                      >
                        <time className="memo-time" dateTime={item.createdAt}>
                          {formatEditorialDateTime(item.createdAt, item.createdAt)}
                        </time>
                      </Link>
                    </div>
                  </div>
                </header>

                {item.locked ? (
                  <ContentLockGate
                    targetType="memo"
                    targetId={item.id}
                    visibility={item.visibility ?? "password"}
                    hint={item.accessHint}
                    compact
                  />
                ) : renderedHtmlById[item.id] ? (
                  <div
                    className="memo-content prose memo-prose"
                    dangerouslySetInnerHTML={{
                      __html: renderedHtmlById[item.id]!,
                    }}
                  />
                ) : (
                  <div className="memo-content">{item.content}</div>
                )}

                {item.images.length > 0 ? (
                  <div
                    className={`memo-images count-${Math.min(item.images.length, 3)}`}
                  >
                    {item.images.map((src, idx) =>
                      isVideoUrl(src) ? (
                        <div
                          key={`${item.id}-vid-${idx}`}
                          className="memo-video-wrap"
                        >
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
                          key={`${item.id}-img-${idx}`}
                          className="memo-image-btn is-protected"
                        >
                          <ProtectedImage
                            src={src}
                            alt=""
                            compact
                            frameClassName="memo-blur-frame"
                            onClickRevealed={(resolved) =>
                              setPreviewImg(resolved)
                            }
                          />
                        </div>
                      ) : (
                        <button
                          key={`${item.id}-img-${idx}`}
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

                {item.tagList.length > 0 ? (
                  <div className="memo-tags">
                    {item.tagList.map((tag) => (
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

                {!item.locked ? (
                  <footer className="memo-actions">
                    <button
                      type="button"
                      className={`memo-action-btn${isLiked ? " active" : ""}`}
                      disabled={likeBusyId === item.id}
                      onClick={() => void onToggleLike(item)}
                      aria-pressed={isLiked}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill={isLiked ? "currentColor" : "none"}
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                      </svg>
                      <span>{item.likes > 0 ? item.likes : "赞"}</span>
                    </button>

                    <button
                      type="button"
                      className={`memo-action-btn${commentsOpen ? " active" : ""}`}
                      onClick={() => toggleComments(item.id)}
                      aria-expanded={commentsOpen}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                      </svg>
                      <span>
                        {item.commentCount > 0
                          ? `评论 ${item.commentCount}`
                          : "评论"}
                      </span>
                    </button>
                  </footer>
                ) : null}

                {!item.locked && commentsOpen ? (
                  <div className="memo-comments-drawer">
                    <CommentSection
                      targetType="memo"
                      targetId={item.id}
                      compact
                      placeholder="回应这条碎碎念…"
                      onCountChange={(count) =>
                        setCommentCountOverrides((prev) =>
                          prev[item.id] === count
                            ? prev
                            : { ...prev, [item.id]: count },
                        )
                      }
                    />
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {initialData.totalPages > 1 ? (
        <nav className="pagination-bar" aria-label="碎碎念分页">
          <span>
            第 {initialData.page} / {initialData.totalPages} 页
          </span>
          <div className="pagination-links">
            {initialData.page > 1 ? (
              <Link href={buildPageHref(initialData.page - 1)}>← 上一页</Link>
            ) : null}
            {initialData.page < initialData.totalPages ? (
              <Link href={buildPageHref(initialData.page + 1)}>下一页 →</Link>
            ) : null}
          </div>
        </nav>
      ) : null}

      {previewImg && typeof document !== "undefined"
        ? createPortal(
            <div
              className="lightbox-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="图片预览"
              onClick={() => setPreviewImg(null)}
            >
              <div
                className="memo-img-modal"
                onClick={(e) => e.stopPropagation()}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewImg} alt="动态配图预览" />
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
