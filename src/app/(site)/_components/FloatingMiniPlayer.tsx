"use client";

import Link from "next/link";
import {
  memo,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { PlayableSong } from "@/server/modules/music/contracts";

const POS_STORAGE_KEY = "folio_mini_player_pos";
const VIEWPORT_MARGIN = 12;
const DRAG_THRESHOLD_PX = 4;

interface MiniPlayerPos {
  x: number;
  y: number;
}

function readStoredPosition(): MiniPlayerPos | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MiniPlayerPos>;
    if (
      typeof parsed.x === "number" &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === "number" &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function clampToViewport(
  x: number,
  y: number,
  width: number,
  height: number,
): MiniPlayerPos {
  const maxX = Math.max(
    VIEWPORT_MARGIN,
    window.innerWidth - width - VIEWPORT_MARGIN,
  );
  const maxY = Math.max(
    VIEWPORT_MARGIN,
    window.innerHeight - height - VIEWPORT_MARGIN,
  );
  return {
    x: Math.round(Math.min(maxX, Math.max(VIEWPORT_MARGIN, x))),
    y: Math.round(Math.min(maxY, Math.max(VIEWPORT_MARGIN, y))),
  };
}

export const FloatingMiniPlayer = memo(function FloatingMiniPlayer({
  song,
  playlistTitle,
  playing,
  errorMessage = null,
  progressPct = 0,
  progressBar,
  onTogglePlay,
  onNext,
  onClose,
}: {
  song: PlayableSong;
  playlistTitle?: string;
  playing: boolean;
  errorMessage?: string | null;
  progressPct?: number;
  progressBar?: ReactNode;
  onTogglePlay: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const boxRef = useRef<HTMLElement | null>(null);
  const [pos, setPos] = useState<MiniPlayerPos | null>(() =>
    readStoredPosition(),
  );
  const [dragging, setDragging] = useState(false);

  const suppressClickRef = useRef(false);

  useEffect(() => {
    const clampCurrent = () => {
      const el = boxRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPos((prev) => {
        if (!prev) return prev;
        const clamped = clampToViewport(
          prev.x,
          prev.y,
          rect.width,
          rect.height,
        );
        if (clamped.x === prev.x && clamped.y === prev.y) return prev;
        try {
          window.sessionStorage.setItem(
            POS_STORAGE_KEY,
            JSON.stringify(clamped),
          );
        } catch {
          // Ignore storage errors
        }
        return clamped;
      });
    };

    const rafId = window.requestAnimationFrame(clampCurrent);
    window.addEventListener("resize", clampCurrent);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", clampCurrent);
    };
  }, []);

  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button")) return;

    const el = boxRef.current;
    if (!el) return;

    dragCleanupRef.current?.();

    const rect = el.getBoundingClientRect();
    const state = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    };
    suppressClickRef.current = false;

    let dragRafId = 0;
    let pendingPos: MiniPlayerPos | null = null;

    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== state.pointerId) return;
      const dx = moveEvent.clientX - state.startClientX;
      const dy = moveEvent.clientY - state.startClientY;

      if (!state.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        state.moved = true;
        suppressClickRef.current = true;
        setDragging(true);
      }

      pendingPos = clampToViewport(
        state.originX + dx,
        state.originY + dy,
        state.width,
        state.height,
      );
      if (!dragRafId) {
        dragRafId = window.requestAnimationFrame(() => {
          dragRafId = 0;
          if (pendingPos) setPos(pendingPos);
        });
      }
    };

    const handleEnd = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== state.pointerId) return;
      if (dragRafId) {
        window.cancelAnimationFrame(dragRafId);
        dragRafId = 0;
      }
      cleanup();

      if (state.moved) {
        const dx = endEvent.clientX - state.startClientX;
        const dy = endEvent.clientY - state.startClientY;
        const finalPos = clampToViewport(
          state.originX + dx,
          state.originY + dy,
          state.width,
          state.height,
        );
        setPos(finalPos);
        try {
          window.sessionStorage.setItem(
            POS_STORAGE_KEY,
            JSON.stringify(finalPos),
          );
        } catch {
          // Ignore storage errors
        }
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }

      setDragging(false);
    };

    function cleanup() {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
      window.removeEventListener("pointercancel", handleEnd);
      dragCleanupRef.current = null;
    }

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleEnd);
    window.addEventListener("pointercancel", handleEnd);
  }

  function onResetPosition() {
    setPos(null);
    try {
      window.sessionStorage.removeItem(POS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  const positionStyle = pos
    ? {
        left: 0,
        top: 0,
        right: "auto" as const,
        bottom: "auto" as const,
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
      }
    : undefined;

  return (
    <aside
      ref={boxRef}
      className={`mini-player${dragging ? " is-dragging" : ""}${playing ? " is-playing" : ""}`}
      style={positionStyle}
      aria-label="书房唱机迷你条（可拖拽移动）"
      onPointerDown={onPointerDown}
      onClickCapture={(e) => {
        if (suppressClickRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div className="mini-player-inner">
        <span
          className="mini-player-disc-wrap"
          title="按住拖动位置（双击重置到右下角）"
          onDoubleClick={onResetPosition}
        >
          <span className={`mini-player-disc${playing ? " spinning" : ""}`}>
            {song.cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={song.cover}
                alt={song.title}
                className="mini-player-cover"
                draggable={false}
              />
            ) : null}
            <span className="mini-player-spindle" aria-hidden="true" />
          </span>
        </span>

        <Link
          href="/music"
          className="mini-player-meta"
          draggable={false}
        >
          <span className="mini-player-title-row">
            <span className="mini-player-title">{song.title}</span>
            {playing ? (
              <span className="mini-eq" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            ) : null}
          </span>
          <span
            className="mini-player-artist"
            role={errorMessage ? "alert" : undefined}
            style={errorMessage ? { color: "var(--vermilion)" } : undefined}
          >
            {errorMessage ||
              [
                song.artist,
                playlistTitle,
                song.isTrial ? `试听 ${song.trialSeconds ?? 30}s` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
          </span>
        </Link>

        <div className="mini-player-controls">
          <button
            type="button"
            className="mini-ctrl-btn mini-ctrl-primary"
            onClick={onTogglePlay}
            aria-label={playing ? "暂停" : "播放"}
            title={playing ? "暂停" : "播放"}
          >
            {playing ? (
              <svg
                width={13}
                height={13}
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            ) : (
              <svg
                width={13}
                height={13}
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <polygon points="7 4 20 12 7 20 7 4" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="mini-ctrl-btn"
            onClick={onNext}
            aria-label="下一曲"
            title="下一曲"
          >
            <svg
              width={13}
              height={13}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.85}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="5 5 15 12 5 19 5 5" fill="currentColor" />
              <line x1="19" y1="5" x2="19" y2="19" />
            </svg>
          </button>
          {pos ? (
            <button
              type="button"
              className="mini-ctrl-btn"
              onClick={onResetPosition}
              aria-label="重置播放器位置到右下角"
              title="重置播放器位置"
            >
              <svg
                width={12}
                height={12}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.85}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="1 4 1 10 7 10" />
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            className="mini-ctrl-btn"
            onClick={onClose}
            aria-label="关闭播放器"
            title="关闭播放器"
          >
            <svg
              width={13}
              height={13}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.85}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="6" y1="6" x2="18" y2="18" />
              <line x1="18" y1="6" x2="6" y2="18" />
            </svg>
          </button>
        </div>
      </div>
      {progressBar ?? (
        <div className="mini-player-progress">
          <div
            className="mini-player-progress-fill"
            style={{
              width: "100%",
              transform: `scaleX(${Math.min(1, Math.max(0, progressPct / 100)).toFixed(4)})`,
              transformOrigin: "left center",
            }}
          />
        </div>
      )}
    </aside>
  );
});
