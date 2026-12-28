"use client";

import { useEffect, useRef, useState } from "react";
import {
  parseBlurredMediaUrl,
  type ParsedBlurredMediaUrl,
} from "@/lib/media-blur";
import { useVisitorAuth } from "./VisitorAuthContext";

interface ProtectedImageProps {
  src: string;
  alt: string;
  className?: string;
  frameClassName?: string;
  loading?: "lazy" | "eager";
  width?: number;
  height?: number;
  /** Optional already-revealed object URL (e.g. reused by gallery lightbox to avoid re-fetching). */
  initialRevealedSrc?: string | null;
  /** Called only when clicking an image that is already sharp/unblurred. */
  onClickRevealed?: (resolvedSrc: string) => void;
  /** Called when the user re-blurs this image or a borrowed URL becomes invalid. */
  onReblur?: () => void;
  /** Compact badge styling for grid thumbnails (e.g. memos/photos). */
  compact?: boolean;
}

/**
 * Hook-free fast path for normal (non-blurred) images so they never subscribe
 * to VisitorAuthContext or re-render when visitor auth state updates.
 */
export function ProtectedImage(props: ProtectedImageProps) {
  const parsed = parseBlurredMediaUrl(props.src);
  if (!parsed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={props.src}
        alt={props.alt}
        className={props.className}
        loading={props.loading ?? "lazy"}
        decoding="async"
        fetchPriority={props.loading === "eager" ? "high" : undefined}
        width={props.width}
        height={props.height}
        onClick={
          props.onClickRevealed
            ? () => props.onClickRevealed!(props.src)
            : undefined
        }
      />
    );
  }

  return <BlurredProtectedImage {...props} parsed={parsed} />;
}

function BlurredProtectedImage({
  src,
  alt,
  className,
  frameClassName,
  loading = "lazy",
  width,
  height,
  initialRevealedSrc = null,
  onClickRevealed,
  onReblur,
  compact = false,
  parsed,
}: ProtectedImageProps & { parsed: ParsedBlurredMediaUrl }) {
  const parsedMediaId = parsed.mediaId;
  const {
    authLoaded,
    isSignedIn,
    authGeneration,
    ensureLoaded,
    refresh,
    openLoginModal,
  } = useVisitorAuth();

  const [loadingFull, setLoadingFull] = useState(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const currentSrcRef = useRef(src);
  useEffect(() => {
    currentSrcRef.current = src;
    abortRef.current?.abort();
    abortRef.current = null;
  }, [src]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);
  const [resolved, setResolved] = useState<{
    forSrc: string;
    objectUrl: string;
    owned: boolean;
    authGen: number;
  } | null>(() =>
    initialRevealedSrc
      ? {
          forSrc: src,
          objectUrl: initialRevealedSrc,
          owned: false,
          authGen: authGeneration,
        }
      : null,
  );
  const [errorState, setErrorState] = useState<{
    forSrc: string;
    text: string;
  } | null>(null);

  const revealed = Boolean(
    resolved &&
      resolved.forSrc === src &&
      resolved.authGen === authGeneration &&
      (!authLoaded || isSignedIn),
  );
  const resolvedObjectUrl = revealed ? resolved?.objectUrl ?? null : null;
  const errorMsg =
    errorState && errorState.forSrc === src ? errorState.text : null;

  // Eagerly check auth status only when this image is actually blur-protected
  useEffect(() => {
    void ensureLoaded();
  }, [parsedMediaId, ensureLoaded]);

  // Revoke owned blob URLs when unmounted, replaced, or invalidated by logout
  useEffect(() => {
    if (!resolved?.owned || !resolved.objectUrl) return;
    const objectUrl = resolved.objectUrl;
    if (
      resolved.authGen !== authGeneration ||
      (authLoaded && !isSignedIn)
    ) {
      URL.revokeObjectURL(objectUrl);
      return;
    }
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [resolved, authGeneration, authLoaded, isSignedIn]);

  async function handleRevealClick(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (loadingFull) return;

    setErrorState(null);
    const snapshot = authLoaded ? { isSignedIn } : await ensureLoaded();

    if (!snapshot.isSignedIn) {
      openLoginModal("该图片已开启隐私模糊保护，请登录后手动点击查看原图。");
      return;
    }

    setLoadingFull(true);
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    const requestedSrc = src;
    try {
      const res = await fetch(parsed.fullUrl, {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      if (res.status === 401) {
        await refresh();
        if (mountedRef.current) {
          openLoginModal("登录状态已过期，请重新登录后点击查看原图。");
        }
        return;
      }
      if (!res.ok) {
        setErrorState({ forSrc: requestedSrc, text: "原图加载失败，请点击重试" });
        return;
      }
      const blob = await res.blob();
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        currentSrcRef.current !== requestedSrc
      ) {
        return;
      }
      const objUrl = URL.createObjectURL(blob);
      setResolved({
        forSrc: requestedSrc,
        objectUrl: objUrl,
        owned: true,
        authGen: authGeneration,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (mountedRef.current) {
        setErrorState({ forSrc: requestedSrc, text: "网络异常，请稍后重试" });
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (mountedRef.current) {
        setLoadingFull(false);
      }
    }
  }

  function handleReblur(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setResolved(null);
    setErrorState(null);
    onReblur?.();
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
        decoding="async"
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
        onError={() => {
          if (revealed && resolved && !resolved.owned) {
            setResolved(null);
            onReblur?.();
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
