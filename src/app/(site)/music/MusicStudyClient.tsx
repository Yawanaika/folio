"use client";

import { useEffect } from "react";
import {
  useMusicPlayer,
  useMusicPlayerProgress,
} from "../_components/MusicPlayerContext";

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "00:00";
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

const MODE_LABELS = {
  list: "顺序循环",
  one: "单曲循环",
  shuffle: "随机播放",
} as const;

function TurntableScrubber({ hasSong }: { hasSong: boolean }) {
  const { currentTime, duration, seek } = useMusicPlayerProgress();
  return (
    <div className="turntable-scrubber">
      <span className="turntable-time">{formatClock(currentTime)}</span>
      <input
        type="range"
        className="turntable-range"
        min={0}
        max={duration || 100}
        step={0.5}
        value={Math.min(currentTime, duration || 100)}
        disabled={!hasSong || duration <= 0}
        onChange={(e) => seek(Number(e.target.value))}
        aria-label="播放进度"
      />
      <span className="turntable-time">{formatClock(duration)}</span>
    </div>
  );
}

export function MusicStudyClient() {
  const {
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
    next,
    prev,
    setVolume,
    cyclePlayMode,
  } = useMusicPlayer();

  useEffect(() => {
    void loadPlaylist();
  }, [loadPlaylist]);

  return (
    <div className="music-study">
      {playlists.length > 1 ? (
        <section className="playlist-shelf-section" aria-label="选择歌单">
          <div className="playlist-shelf" role="tablist" aria-label="书房歌单列表">
            {playlists.map((pl) => {
              const isActive = activePlaylist?.slug === pl.slug;
              return (
                <button
                  key={pl.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`playlist-shelf-card${isActive ? " active" : ""}`}
                  disabled={loading && !isActive}
                  onClick={() => void selectPlaylist(pl.slug)}
                >
                  <div className="playlist-shelf-cover">
                    {pl.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={pl.cover} alt={pl.title} loading="lazy" />
                    ) : (
                      <span className="playlist-shelf-monogram">
                        {pl.title.slice(0, 1)}
                      </span>
                    )}
                  </div>
                  <div className="playlist-shelf-meta">
                    <span className="playlist-shelf-title">{pl.title}</span>
                    {pl.description ? (
                      <span className="playlist-shelf-desc">
                        {pl.description}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="turntable-card" aria-label="书房唱机">
        <div className={`turntable-disc${playing ? " spinning" : ""}`}>
          {currentSong?.cover || activePlaylist?.cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={currentSong?.cover || activePlaylist?.cover || ""}
              alt={currentSong?.title || activePlaylist?.title || "唱片封面"}
              className="turntable-cover"
            />
          ) : (
            <div className="turntable-placeholder" aria-hidden="true">
              <span>FOLIO</span>
            </div>
          )}
          <span className="turntable-spindle" aria-hidden="true" />
        </div>

        <div className="turntable-body">
          <div>
            {activePlaylist || currentSong?.isTrial ? (
              <div className="turntable-badge-row">
                {activePlaylist ? (
                  <span className="turntable-playlist-badge">
                    歌单 · {activePlaylist.title}
                  </span>
                ) : null}
                {currentSong?.isTrial ? (
                  <span
                    className="turntable-trial-badge"
                    title="受网易云黑胶 VIP 限制，当前曲目仅可试听片段"
                  >
                    VIP 试听 · {currentSong.trialSeconds ?? 30}s
                  </span>
                ) : null}
              </div>
            ) : null}
            <h2 className="turntable-title">
              {currentSong ? currentSong.title : "静候落针"}
            </h2>
            <p className="turntable-artist">
              {currentSong
                ? [currentSong.artist, currentSong.album]
                    .filter(Boolean)
                    .join(" · ")
                : "在下方曲目单中择一首播放，切换至文章阅读时不会中断。"}
            </p>
          </div>

          <TurntableScrubber hasSong={Boolean(currentSong)} />

          <div className="turntable-controls">
            <button
              type="button"
              className="like-button"
              disabled={songs.length === 0}
              onClick={prev}
            >
              上一曲
            </button>
            <button
              type="button"
              className={`like-button${playing ? " liked" : ""}`}
              disabled={songs.length === 0}
              onClick={togglePlay}
            >
              {playing ? "暂停" : "播放"}
            </button>
            <button
              type="button"
              className="like-button"
              disabled={songs.length === 0}
              onClick={next}
            >
              下一曲
            </button>
            <button
              type="button"
              className="like-button"
              onClick={cyclePlayMode}
            >
              {MODE_LABELS[playMode]}
            </button>

            <label className="turntable-volume">
              <span>音量</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                aria-label="音量"
              />
            </label>
          </div>

          {audioError ? (
            <p className="turntable-note error">{audioError}</p>
          ) : notice ? (
            <p className="turntable-note">{notice}</p>
          ) : null}
        </div>
      </section>

      <section className="playlist-section">
        <h2 className="section-heading">
          <span>
            {activePlaylist ? `${activePlaylist.title} · 曲目单` : "曲目单"}
          </span>
          <span className="section-more">
            {loading ? "加载中…" : `共 ${songs.length} 首`}
          </span>
        </h2>

        {loading && songs.length === 0 ? (
          <div className="empty-sheet">正在加载书房歌单…</div>
        ) : songs.length === 0 ? (
          <div className="empty-sheet">
            书房唱机暂无曲目。你可以在后台「音乐歌单」添加音频直链或绑定网易云歌单 ID。
          </div>
        ) : (
          <ol className="playlist-rows">
            {songs.map((song, index) => {
              const active = index === currentIndex && currentSong !== null;
              return (
                <li
                  key={song.id}
                  className={`playlist-row${active ? " active" : ""}`}
                >
                  <button
                    type="button"
                    className="playlist-row-btn"
                    onClick={() => playAt(index)}
                  >
                    <span className="playlist-index">
                      {active && playing
                        ? "▶"
                        : String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="playlist-song-title-wrap">
                      <span className="playlist-song-title">{song.title}</span>
                      {song.isTrial ? (
                        <span
                          className="playlist-trial-badge"
                          title="网易云黑胶 VIP 试听片段"
                        >
                          试听 {song.trialSeconds ?? 30}s
                        </span>
                      ) : null}
                    </span>
                    <span className="playlist-song-artist">{song.artist}</span>
                    <span className="playlist-song-source">
                      {song.source === "netease" ? "网易云" : "自选"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
