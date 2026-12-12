"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type {
  PlayableSong,
  PlaylistResponse,
  PublicPlaylistSummary,
} from "@/server/modules/music/contracts";

export type PlayMode = "list" | "one" | "shuffle";

interface MusicPlayerContextValue {
  playlists: PublicPlaylistSummary[];
  activePlaylist: PublicPlaylistSummary | null;
  songs: PlayableSong[];
  loading: boolean;
  notice: string;
  currentIndex: number;
  currentSong: PlayableSong | null;
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playMode: PlayMode;
  audioError: string | null;
  loadPlaylist: (force?: boolean, playlistSlug?: string) => Promise<void>;
  selectPlaylist: (playlistSlug: string, autoPlay?: boolean) => Promise<void>;
  playAt: (index: number) => void;
  togglePlay: () => void;
  playOrToggle: () => Promise<boolean>;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (vol: number) => void;
  cyclePlayMode: () => void;
  stopAndHide: () => void;
}

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);

export function useMusicPlayer(): MusicPlayerContextValue {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    throw new Error("useMusicPlayer must be used within MusicPlayerProvider");
  }
  return ctx;
}

export function useOptionalMusicPlayer(): MusicPlayerContextValue | null {
  return useContext(MusicPlayerContext);
}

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
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
  return {
    x: Math.round(Math.min(maxX, Math.max(VIEWPORT_MARGIN, x))),
    y: Math.round(Math.min(maxY, Math.max(VIEWPORT_MARGIN, y))),
  };
}

function FloatingMiniPlayer({
  song,
  playlistTitle,
  playing,
  progressPct,
  onTogglePlay,
  onNext,
  onClose,
}: {
  song: PlayableSong;
  playlistTitle?: string;
  playing: boolean;
  progressPct: number;
  onTogglePlay: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const boxRef = useRef<HTMLElement | null>(null);
  const [pos, setPos] = useState<MiniPlayerPos | null>(() => readStoredPosition());
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const clampCurrent = () => {
      const el = boxRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPos((prev) => {
        if (!prev) return prev;
        const clamped = clampToViewport(prev.x, prev.y, rect.width, rect.height);
        if (clamped.x === prev.x && clamped.y === prev.y) return prev;
        try {
          window.sessionStorage.setItem(POS_STORAGE_KEY, JSON.stringify(clamped));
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
    dragRef.current = state;
    suppressClickRef.current = false;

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

      const nextPos = clampToViewport(
        state.originX + dx,
        state.originY + dy,
        state.width,
        state.height,
      );
      setPos(nextPos);
    };

    const handleEnd = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== state.pointerId) return;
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
          window.sessionStorage.setItem(POS_STORAGE_KEY, JSON.stringify(finalPos));
        } catch {
          // Ignore storage errors
        }
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }

      dragRef.current = null;
      setDragging(false);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
      window.removeEventListener("pointercancel", handleEnd);
      dragCleanupRef.current = null;
    };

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
          <span className="mini-player-artist">
            {[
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
              aria-hidden="true"
            >
              <line x1="6" y1="6" x2="18" y2="18" />
              <line x1="18" y1="6" x2="6" y2="18" />
            </svg>
          </button>
        </div>
      </div>
      <div className="mini-player-progress">
        <div
          className="mini-player-progress-fill"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </aside>
  );
}

export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedRef = useRef(false);

  const [playlists, setPlaylists] = useState<PublicPlaylistSummary[]>([]);
  const [activePlaylist, setActivePlaylist] =
    useState<PublicPlaylistSummary | null>(null);
  const [songs, setSongs] = useState<PlayableSong[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [activated, setActivated] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [playMode, setPlayMode] = useState<PlayMode>("list");
  const [audioError, setAudioError] = useState<string | null>(null);

  const currentSong = songs[currentIndex] ?? null;

  const loadPlaylist = useCallback(
    async (force = false, playlistSlug?: string) => {
      if (loadedRef.current && !force && !playlistSlug) return;
      setLoading(true);
      setAudioError(null);
      try {
        const url = playlistSlug
          ? `/api/music?playlist=${encodeURIComponent(playlistSlug)}`
          : "/api/music";
        const res = await fetch(url, { credentials: "same-origin" });
        if (!res.ok) throw new Error("获取歌单失败");
        const data = (await res.json()) as PlaylistResponse;
        setPlaylists(data.playlists ?? []);
        setActivePlaylist(data.activePlaylist ?? null);
        setSongs(data.songs);
        setNotice(data.message);
        loadedRef.current = true;
      } catch {
        setNotice("音乐列表暂时无法加载，请稍后再试。");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const selectPlaylist = useCallback(
    async (playlistSlug: string, autoPlay = false) => {
      if (!playlistSlug) return;
      if (activePlaylist?.slug === playlistSlug && loadedRef.current) return;
      setLoading(true);
      setAudioError(null);
      try {
        const res = await fetch(
          `/api/music?playlist=${encodeURIComponent(playlistSlug)}`,
          { credentials: "same-origin" },
        );
        if (!res.ok) throw new Error("切换歌单失败");
        const data = (await res.json()) as PlaylistResponse;
        setPlaylists(data.playlists ?? []);
        setActivePlaylist(data.activePlaylist ?? null);
        setSongs(data.songs);
        setNotice(data.message);
        setCurrentIndex(0);
        setCurrentTime(0);
        setDuration(0);
        loadedRef.current = true;

        const audio = audioRef.current;
        const firstSong = data.songs[0];
        if (audio) {
          audio.pause();
          audio.currentTime = 0;
          if (firstSong && (autoPlay || playing)) {
            audio.src = firstSong.src;
            setActivated(true);
            void audio.play().then(
              () => setPlaying(true),
              () => {
                setPlaying(false);
                setAudioError("当前曲目无法直接播放，请切换其他曲目。");
              },
            );
          } else {
            setPlaying(false);
          }
        }
      } catch {
        setNotice("切换歌单失败，请稍后再试。");
      } finally {
        setLoading(false);
      }
    },
    [activePlaylist?.slug, playing],
  );

  const pickNextIndex = useCallback(
    (curr: number, total: number, mode: PlayMode): number => {
      if (total <= 1) return 0;
      if (mode === "shuffle") {
        let candidate = Math.floor(Math.random() * total);
        if (candidate === curr) candidate = (curr + 1) % total;
        return candidate;
      }
      return (curr + 1) % total;
    },
    [],
  );

  const playAt = useCallback(
    (index: number) => {
      if (index < 0 || index >= songs.length) return;
      setAudioError(null);
      setActivated(true);
      setCurrentIndex(index);
      setPlaying(true);
      const audio = audioRef.current;
      const target = songs[index];
      if (audio && target) {
        if (audio.src !== target.src) {
          audio.src = target.src;
        }
        audio.currentTime = 0;
        void audio.play().catch(() => {
          setPlaying(false);
          setAudioError("当前曲目无法直接播放，请切换其他曲目。");
        });
      }
    },
    [songs],
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;
    setAudioError(null);
    setActivated(true);
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      if (!audio.src || audio.src !== currentSong.src) {
        audio.src = currentSong.src;
      }
      void audio.play().then(
        () => setPlaying(true),
        () => {
          setPlaying(false);
          setAudioError("音频加载失败，请检查音源或切换曲目。");
        },
      );
    }
  }, [currentSong, playing]);

  const playOrToggle = useCallback(async (): Promise<boolean> => {
    if (currentSong) {
      togglePlay();
      return true;
    }
    if (loading) return false;
    setLoading(true);
    setAudioError(null);
    try {
      const res = await fetch("/api/music", { credentials: "same-origin" });
      if (!res.ok) throw new Error("获取歌单失败");
      const data = (await res.json()) as PlaylistResponse;
      setPlaylists(data.playlists ?? []);
      setActivePlaylist(data.activePlaylist ?? null);
      setSongs(data.songs);
      setNotice(data.message);
      loadedRef.current = true;

      const firstSong = data.songs[0];
      if (!firstSong) return false;

      setCurrentIndex(0);
      setCurrentTime(0);
      setDuration(0);
      setActivated(true);

      const audio = audioRef.current;
      if (audio) {
        audio.src = firstSong.src;
        audio.currentTime = 0;
        try {
          await audio.play();
          setPlaying(true);
        } catch {
          setPlaying(false);
        }
      }
      return true;
    } catch {
      setNotice("音乐列表暂时无法加载，请稍后再试。");
      return false;
    } finally {
      setLoading(false);
    }
  }, [currentSong, loading, togglePlay]);

  const next = useCallback(() => {
    if (songs.length === 0) return;
    const nextIdx = pickNextIndex(currentIndex, songs.length, playMode);
    playAt(nextIdx);
  }, [currentIndex, pickNextIndex, playAt, playMode, songs.length]);

  const prev = useCallback(() => {
    if (songs.length === 0) return;
    const prevIdx = (currentIndex - 1 + songs.length) % songs.length;
    playAt(prevIdx);
  }, [currentIndex, playAt, songs.length]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(seconds)) return;
    audio.currentTime = Math.max(0, seconds);
    setCurrentTime(audio.currentTime);
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.min(1, Math.max(0, vol));
    setVolumeState(clamped);
    if (audioRef.current) audioRef.current.volume = clamped;
  }, []);

  const cyclePlayMode = useCallback(() => {
    setPlayMode((prevMode) =>
      prevMode === "list" ? "one" : prevMode === "one" ? "shuffle" : "list",
    );
  }, []);

  const stopAndHide = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setPlaying(false);
    setActivated(false);
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  const progressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const showMiniBar = activated && currentSong && pathname !== "/music";

  return (
    <MusicPlayerContext.Provider
      value={{
        playlists,
        activePlaylist,
        songs,
        loading,
        notice,
        currentIndex,
        currentSong,
        playing,
        currentTime,
        duration,
        volume,
        playMode,
        audioError,
        loadPlaylist,
        selectPlaylist,
        playAt,
        togglePlay,
        playOrToggle,
        next,
        prev,
        seek,
        setVolume,
        cyclePlayMode,
        stopAndHide,
      }}
    >
      {children}

      <audio
        ref={audioRef}
        preload="none"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) =>
          setDuration(
            Number.isFinite(e.currentTarget.duration)
              ? e.currentTarget.duration
              : 0,
          )
        }
        onEnded={() => {
          if (playMode === "one" && audioRef.current) {
            audioRef.current.currentTime = 0;
            void audioRef.current.play();
          } else {
            next();
          }
        }}
        onError={() => {
          setPlaying(false);
          setAudioError("该音频无法播放，可点击下一曲继续收听。");
        }}
      />

      {showMiniBar ? (
        <FloatingMiniPlayer
          song={currentSong}
          playlistTitle={playlists.length > 1 ? activePlaylist?.title : undefined}
          playing={playing}
          progressPct={progressPct}
          onTogglePlay={togglePlay}
          onNext={next}
          onClose={stopAndHide}
        />
      ) : null}
    </MusicPlayerContext.Provider>
  );
}
