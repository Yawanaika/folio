"use client";

import { useRef, useState, type SubmitEvent } from "react";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type {
  MusicPlaylistDto,
  MusicTrackDto,
} from "@/server/modules/music/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

export interface PlaylistTracksPanelProps {
  playlist: MusicPlaylistDto;
  tracks: MusicTrackDto[];
  uploadingCover: boolean;
  onUploadCover: (file: File, onDone: (url: string) => void) => Promise<void>;
  onTracksChanged: () => Promise<void>;
  onNotice: (notice: AdminNotice) => void;
}

export function PlaylistTracksPanel({
  playlist,
  tracks,
  uploadingCover,
  onUploadCover,
  onTracksChanged,
  onNotice,
}: PlaylistTracksPanelProps) {
  const trackCoverRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [cover, setCover] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [addingTrack, setAddingTrack] = useState(false);

  async function onAddTrack(e: SubmitEvent) {
    e.preventDefault();
    onNotice(null);
    setAddingTrack(true);
    try {
      await adminApi.post("/api/admin/music/tracks", {
        playlistId: playlist.id,
        title,
        artist: artist || "未知音乐人",
        album,
        cover,
        audioUrl,
        sortOrder: Number(sortOrder) || 0,
        isVisible: true,
      });
      setTitle("");
      setArtist("");
      setAlbum("");
      setCover("");
      setAudioUrl("");
      setSortOrder("0");
      await onTracksChanged();
      onNotice({ type: "ok", text: `已添加曲目到歌单「${playlist.title}」` });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "添加曲目失败"),
      });
    } finally {
      setAddingTrack(false);
    }
  }

  async function onToggleVisible(item: MusicTrackDto) {
    onNotice(null);
    try {
      await adminApi.patch(`/api/admin/music/tracks/${item.id}`, {
        isVisible: !item.isVisible,
      });
      await onTracksChanged();
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新失败"),
      });
    }
  }

  async function onDeleteTrack(item: MusicTrackDto) {
    if (!window.confirm(`确认删除曲目《${item.title}》？`)) return;
    onNotice(null);
    try {
      await adminApi.delete(`/api/admin/music/tracks/${item.id}`);
      await onTracksChanged();
      onNotice({ type: "ok", text: `已删除曲目《${item.title}》` });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除失败"),
      });
    }
  }

  return (
    <>
      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">
          向「{playlist.title}」添加自选曲目
        </h2>
        <form onSubmit={onAddTrack} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">曲名</label>
            <input
              className="admin-input"
              required
              placeholder="如：Merry Christmas Mr. Lawrence"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">音乐人</label>
            <input
              className="admin-input"
              placeholder="如：坂本龙一"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">专辑（可选）</label>
            <input
              className="admin-input"
              placeholder="如：1996"
              value={album}
              onChange={(e) => setAlbum(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">排序值</label>
            <input
              type="number"
              className="admin-input admin-mono"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">
              音频直链 URL（mp3 / m4a / ogg）
            </label>
            <input
              className="admin-input admin-mono"
              required
              placeholder="https://..."
              value={audioUrl}
              onChange={(e) => setAudioUrl(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">唱片封面 URL（可选）</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="admin-input admin-mono"
                placeholder="https://..."
                value={cover}
                onChange={(e) => setCover(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                disabled={uploadingCover}
                onClick={() => trackCoverRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploadingCover ? "上传中…" : "上传"}</span>
              </button>
              <input
                ref={trackCoverRef}
                type="file"
                accept={IMAGE_ACCEPT_ATTR}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadCover(f, setCover);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
          <div className="admin-form-span-2">
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={addingTrack}
            >
              <Plus size={14} />
              <span>{addingTrack ? "添加中…" : "添加曲目"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">
          「{playlist.title}」自选曲目 ({tracks.length})
        </h2>
        {tracks.length === 0 ? (
          <div className="admin-empty">此歌单暂无自选曲目。</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>曲名 / 专辑</th>
                  <th>音乐人</th>
                  <th>状态</th>
                  <th>排序</th>
                  <th style={{ textAlign: "right" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {tracks.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.title}</div>
                      {item.album ? (
                        <div className="admin-help">{item.album}</div>
                      ) : null}
                    </td>
                    <td className="admin-nowrap">{item.artist}</td>
                    <td>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        style={{ padding: 0 }}
                        onClick={() => void onToggleVisible(item)}
                      >
                        <span
                          className={
                            item.isVisible
                              ? "admin-badge admin-badge-ok"
                              : "admin-badge"
                          }
                        >
                          {item.isVisible ? "显示" : "隐藏"}
                        </span>
                      </button>
                    </td>
                    <td className="admin-num">{item.sortOrder}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        aria-label={`删除曲目 ${item.title}`}
                        title="删除曲目"
                        onClick={() => void onDeleteTrack(item)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
