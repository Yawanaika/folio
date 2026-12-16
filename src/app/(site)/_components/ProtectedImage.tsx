"use client";

import { useEffect, useState } from "react";
import { parseBlurredMediaUrl } from "@/lib/media-blur";
import { useVisitorAuth } from "./VisitorAuthContext";

interface ProtectedImageProps {
  src: string;
  alt: string;
  className?: string;
  frameClassName?: string;
  loading?: "lazy" | "eager";
  width?: number;
  height?: number;
  /** Called only when clicking an image that is already sharp/unblurred. */
  onClickRevealed?: (resolvedSrc: string) => void;
  /** Compact badge styling for grid thumbnails (e.g. memos/photos). */
  compact?: boolean;
}

export function ProtectedImage({
  src,
  alt,
  className,
  frameClassName,
  loading = "lazy",
  width,
  height,
  onClickRevealed,
  compact = false,
}: ProtectedImageProps) {
  const parsed = parseBlurredMediaUrl(src);
  const parsedMediaId = parsed?.mediaId ?? null;
  const { authLoaded, isSignedIn, ensureLoaded, refresh, openLoginModal } =
    useVisitorAuth();

  const [loadingFull, setLoadingFull] = useState(false);
  const [resolved, setResolved] = useState<{
    forSrc: string;
    objectUrl: string;
  } | null>(null);
  const [errorState, setErrorState] = useState<{
    forSrc: string;
    text: string;
  } | null>(null);

  const revealed = Boolean(resolved && resolved.forSrc === src);
  const resolvedObjectUrl = revealed ? resolved?.objectUrl ?? null : null;
  const errorMsg =
    errorState && errorState.forSrc === src ? errorState.text : null;

  // Eagerly check auth status only when this image is actually blur-protected
  useEffect(() => {
    if (parsedMediaId === null) return;
    void ensureLoaded();
  }, [parsedMediaId, ensureLoaded]);

  // Revoke each created blob URL whenever it is replaced or on unmount
  useEffect(() => {
    const objectUrl = resolved?.objectUrl;
    if (!objectUrl) return;
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [resolved?.objectUrl]);

  if (!parsed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt}
        className={className}
        loading={loading}
        width={width}
        height={height}
        onClick={onClickRevealed ? () => onClickRevealed(src) : undefined}
      />
    );
  }

  async function handleRevealClick(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!parsed || loadingFull) return;

    setErrorState(null);
    const snapshot = authLoaded ? { isSignedIn } : await ensureLoaded();

    if (!snapshot.isSignedIn) {
      openLoginModal("该图片已开启隐私模糊保护，请登录后手动点击查看原图。");
      return;
    }

    setLoadingFull(true);
    try {
      const res = await fetch(parsed.fullUrl, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.status === 401) {
        await refresh();
        openLoginModal("登录状态已过期，请重新登录后点击查看原图。");
        return;
      }
      if (!res.ok) {
        setErrorState({ forSrc: src, text: "原图加载失败，请点击重试" });
        return;
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      setResolved({ forSrc: src, objectUrl: objUrl });
    } catch {
      setErrorState({ forSrc: src, text: "网络异常，请稍后重试" });
    } finally {
      setLoadingFull(false);
    }
  }

  function handleReblur(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setResolved(null);
    setErrorState(null);
  }

  const displaySrc =
    revealed && resolvedObjectUrl ? resolvedObjectUrl : parsed.blurUrl;

  return (
    <span
      className={`folio-blur-frame${revealed ? " is-revealed" : " is-blurred"}${compact ? " is-compact" : ""}${frameClassName ? ` ${frameClassName}` : ""}`}
      data-folio-blur-state={revealed ? "revealed" : "blurred"}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={displaySrc}
        alt={alt}
        className={`${className ?? ""}${revealed ? "" : " folio-blur-img"}`.trim()}
        loading={loading}
        width={width}
        height={height}
        onClick={(e) => {
          if (!revealed) {
            void handleRevealClick(e);
            return;
          }
          if (onClickRevealed) {
            e.stopPropagation();
            onClickRevealed(displaySrc);
          }
        }}
      />

      {!revealed ? (
        <button
          type="button"
          className="folio-blur-overlay"
          onClick={(e) => void handleRevealClick(e)}
          disabled={loadingFull}
          aria-label={isSignedIn ? "点击去除模糊查看原图" : "登录后查看受保护图片"}
        >
          <span className="folio-blur-pill">
            <span className="folio-blur-pill-icon" aria-hidden="true">
              {isSignedIn ? (
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              ) : (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              )}
            </span>
            <span className="folio-blur-pill-text">
              {loadingFull
                ? "正在加载原图…"
                : errorMsg
                  ? errorMsg
                  : isSignedIn
                    ? "点击查看原图"
                    : "登录后查看"}
            </span>
          </span>
          {!compact ? (
            <span className="folio-blur-subhint">
              {isSignedIn
                ? "默认模糊保护 · 手动点击去除模糊"
                : "隐私模糊保护 · 仅登录用户可见"}
            </span>
          ) : null}
        </button>
      ) : (
        <button
          type="button"
          className="folio-blur-rehide"
          onClick={handleReblur}
          title="恢复模糊保护"
        >
          恢复模糊
        </button>
      )}
    </span>
  );
}
