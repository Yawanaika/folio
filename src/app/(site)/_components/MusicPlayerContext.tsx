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
  type ReactNode,
} from "react";
import type {
  PlayableSong,
  PlaylistResponse,
} from "@/server/modules/music/contracts";

export type PlayMode = "list" | "one" | "shuffle";

interface MusicPlayerContextValue {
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
  loadPlaylist: (force?: boolean) => Promise<void>;
  playAt: (index: number) => void;
  togglePlay: () => void;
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

export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedRef = useRef(false);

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

  const loadPlaylist = useCallback(async (force = false) => {
    if (loadedRef.current && !force) return;
    setLoading(true);
    try {
      const res = await fetch("/api/music", { credentials: "same-origin" });
      if (!res.ok) throw new Error("获取歌单失败");
      const data = (await res.json()) as PlaylistResponse;
      setSongs(data.songs);
      setNotice(data.message);
      loadedRef.current = true;
    } catch {
      setNotice("音乐列表暂时无法加载，请稍后再试。");
    } finally {
      setLoading(false);
    }
  }, []);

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
        playAt,
        togglePlay,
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
        <aside className="mini-player" aria-label="书房唱机迷你条">
          <div className="mini-player-progress">
            <div
              className="mini-player-progress-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mini-player-inner">
            <Link href="/music" className="mini-player-meta">
              <span className="mini-player-title">{currentSong.title}</span>
              <span className="mini-player-artist">{currentSong.artist}</span>
            </Link>
            <div className="mini-player-controls">
              <button
                type="button"
                className="mini-ctrl-btn"
                onClick={togglePlay}
                aria-label={playing ? "暂停" : "播放"}
              >
                {playing ? "暂停" : "播放"}
              </button>
              <button
                type="button"
                className="mini-ctrl-btn"
                onClick={next}
                aria-label="下一曲"
              >
                下曲
              </button>
              <button
                type="button"
                className="mini-ctrl-btn"
                onClick={stopAndHide}
                aria-label="关闭播放器"
              >
                ×
              </button>
            </div>
          </div>
        </aside>
      ) : null}
    </MusicPlayerContext.Provider>
  );
}
