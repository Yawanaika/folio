"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  PlayableSong,
  PlaylistResponse,
  PublicPlaylistSummary,
} from "@/server/modules/music/contracts";
import { FloatingMiniPlayer } from "./FloatingMiniPlayer";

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
  setVolume: (vol: number) => void;
  cyclePlayMode: () => void;
  stopAndHide: () => void;
}

interface MusicPlayerProgressValue {
  currentTime: number;
  duration: number;
  seek: (seconds: number) => void;
}

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);
const MusicPlayerProgressContext =
  createContext<MusicPlayerProgressValue | null>(null);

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

export function useMusicPlayerProgress(): MusicPlayerProgressValue {
  const ctx = useContext(MusicPlayerProgressContext);
  if (!ctx) {
    throw new Error(
      "useMusicPlayerProgress must be used within MusicPlayerProvider",
    );
  }
  return ctx;
}

export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const playSeqRef = useRef(0);
  const playingRef = useRef(false);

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

  const fetchAndApplyPlaylist = useCallback(
    async (
      playlistSlug?: string,
      errorNotice = "音乐列表暂时无法加载，请稍后再试。",
    ): Promise<PlaylistResponse | null> => {
      const seq = ++fetchSeqRef.current;
      setLoading(true);
      setAudioError(null);
      try {
        const url = playlistSlug
          ? `/api/music?playlist=${encodeURIComponent(playlistSlug)}`
          : "/api/music";
        const res = await fetch(url, { credentials: "same-origin" });
        if (!res.ok) {
          if (seq === fetchSeqRef.current) {
            setNotice(errorNotice);
          }
          return null;
        }
        const data = (await res.json()) as PlaylistResponse;
        if (seq !== fetchSeqRef.current) return null;
        setPlaylists(data.playlists ?? []);
        setActivePlaylist(data.activePlaylist ?? null);
        setSongs(data.songs);
        setCurrentIndex((prev) =>
          data.songs.length === 0 ? 0 : Math.min(prev, data.songs.length - 1),
        );
        setNotice(data.message);
        loadedRef.current = true;
        return data;
      } catch {
        if (seq === fetchSeqRef.current) {
          setNotice(errorNotice);
        }
        return null;
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  const loadPlaylist = useCallback(
    async (force = false, playlistSlug?: string) => {
      if (loadedRef.current && !force && !playlistSlug) return;
      await fetchAndApplyPlaylist(playlistSlug);
    },
    [fetchAndApplyPlaylist],
  );

  const selectPlaylist = useCallback(
    async (playlistSlug: string, autoPlay = false) => {
      if (!playlistSlug) return;
      if (activePlaylist?.slug === playlistSlug && loadedRef.current) {
        if (autoPlay && !playingRef.current && audioRef.current) {
          const audio = audioRef.current;
          const activeSong = songs[currentIndex] ?? songs[0];
          if (activeSong) {
            if (audio.getAttribute("src") !== activeSong.src) {
              audio.src = activeSong.src;
            }
            setActivated(true);
            const playSeq = ++playSeqRef.current;
            void audio.play().then(
              () => {
                if (playSeq === playSeqRef.current) {
                  playingRef.current = true;
                  setPlaying(true);
                }
              },
              () => {
                if (playSeq === playSeqRef.current) {
                  playingRef.current = false;
                  setPlaying(false);
                }
              },
            );
          }
        }
        return;
      }
      const data = await fetchAndApplyPlaylist(
        playlistSlug,
        "切换歌单失败，请稍后再试。",
      );
      if (!data) return;

      setCurrentIndex(0);
      setCurrentTime(0);
      setDuration(0);

      const audio = audioRef.current;
      const firstSong = data.songs[0];
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
        if (firstSong && (autoPlay || playingRef.current)) {
          audio.src = firstSong.src;
          setActivated(true);
          const playSeq = ++playSeqRef.current;
          void audio.play().then(
            () => {
              if (playSeq === playSeqRef.current) {
                playingRef.current = true;
                setPlaying(true);
              }
            },
            (err: unknown) => {
              if (
                playSeq !== playSeqRef.current ||
                (err instanceof DOMException && err.name === "AbortError")
              ) {
                return;
              }
              playingRef.current = false;
              setPlaying(false);
              setAudioError("当前曲目无法直接播放，请切换其他曲目。");
            },
          );
        } else {
          playingRef.current = false;
          setPlaying(false);
        }
      }
    },
    [activePlaylist?.slug, currentIndex, fetchAndApplyPlaylist, songs],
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
        if (audio.getAttribute("src") !== target.src) {
          audio.src = target.src;
        }
        audio.currentTime = 0;
        const playSeq = ++playSeqRef.current;
        playingRef.current = true;
        void audio.play().catch((err: unknown) => {
          if (
            playSeq !== playSeqRef.current ||
            (err instanceof DOMException && err.name === "AbortError")
          ) {
            return;
          }
          playingRef.current = false;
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
      playSeqRef.current += 1;
      audio.pause();
      playingRef.current = false;
      setPlaying(false);
    } else {
      if (audio.getAttribute("src") !== currentSong.src) {
        audio.src = currentSong.src;
      }
      const playSeq = ++playSeqRef.current;
      void audio.play().then(
        () => {
          if (playSeq === playSeqRef.current) {
            playingRef.current = true;
            setPlaying(true);
          }
        },
        (err: unknown) => {
          if (
            playSeq !== playSeqRef.current ||
            (err instanceof DOMException && err.name === "AbortError")
          ) {
            return;
          }
          playingRef.current = false;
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
    const data = await fetchAndApplyPlaylist();
    const firstSong = data?.songs[0];
    if (!firstSong) return false;

    setCurrentIndex(0);
    setCurrentTime(0);
    setDuration(0);
    setActivated(true);

    const audio = audioRef.current;
    if (audio) {
      audio.src = firstSong.src;
      audio.currentTime = 0;
      const playSeq = ++playSeqRef.current;
      try {
        await audio.play();
        if (playSeq === playSeqRef.current) {
          playingRef.current = true;
          setPlaying(true);
        }
      } catch {
        if (playSeq === playSeqRef.current) {
          playingRef.current = false;
          setPlaying(false);
        }
      }
    }
    return true;
  }, [currentSong, fetchAndApplyPlaylist, loading, togglePlay]);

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
    playSeqRef.current += 1;
    playingRef.current = false;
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

  // Memoized without high-frequency currentTime/duration so HomeHero and
  // CommandPalette do not re-render on every audio timeupdate tick.
  const playerValue = useMemo<MusicPlayerContextValue>(
    () => ({
      playlists,
      activePlaylist,
      songs,
      loading,
      notice,
      currentIndex,
      currentSong,
      playing,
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
      setVolume,
      cyclePlayMode,
      stopAndHide,
    }),
    [
      activePlaylist,
      audioError,
      currentIndex,
      currentSong,
      cyclePlayMode,
      loadPlaylist,
      loading,
      next,
      notice,
      playAt,
      playMode,
      playOrToggle,
      playing,
      playlists,
      prev,
      selectPlaylist,
      setVolume,
      songs,
      stopAndHide,
      togglePlay,
      volume,
    ],
  );

  const progressValue = useMemo<MusicPlayerProgressValue>(
    () => ({ currentTime, duration, seek }),
    [currentTime, duration, seek],
  );

  const showMiniBar = activated && currentSong && pathname !== "/music";

  return (
    <MusicPlayerContext.Provider value={playerValue}>
      <MusicPlayerProgressContext.Provider value={progressValue}>
        {children}

        <audio
          ref={audioRef}
          preload="none"
          onPlay={() => {
            playingRef.current = true;
            setPlaying(true);
          }}
          onPause={() => {
            playingRef.current = false;
            setPlaying(false);
          }}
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
              void audioRef.current.play().catch(() => {
                playingRef.current = false;
                setPlaying(false);
              });
            } else {
              next();
            }
          }}
          onError={() => {
            playingRef.current = false;
            setPlaying(false);
            setAudioError("该音频无法播放，可点击下一曲继续收听。");
          }}
        />

        {showMiniBar ? (
          <FloatingMiniPlayer
            song={currentSong}
            playlistTitle={
              playlists.length > 1 ? activePlaylist?.title : undefined
            }
            playing={playing}
            errorMessage={audioError}
            onTogglePlay={togglePlay}
            onNext={next}
            onClose={stopAndHide}
            progressBar={<MiniPlayerProgressBar />}
          />
        ) : null}
      </MusicPlayerProgressContext.Provider>
    </MusicPlayerContext.Provider>
  );
}

function MiniPlayerProgressBar() {
  const { currentTime, duration } = useMusicPlayerProgress();
  const ratio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  return (
    <div className="mini-player-progress">
      <div
        className="mini-player-progress-fill"
        style={{
          width: "100%",
          transform: `scaleX(${ratio.toFixed(4)})`,
          transformOrigin: "left center",
        }}
      />
    </div>
  );
}
