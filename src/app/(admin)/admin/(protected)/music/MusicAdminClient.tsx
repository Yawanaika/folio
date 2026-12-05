"use client";

import { useRef, useState, type FormEvent } from "react";
import { ImagePlus, Plus, Save, Trash2 } from "lucide-react";
import { adminApi, ApiClientError } from "@/lib/admin-api";
import type { MediaDto } from "@/server/modules/media/contracts";
import type {
  MusicConfig,
  MusicSourceMode,
  MusicTrackDto,
} from "@/server/modules/music/contracts";

interface MusicAdminClientProps {
  initialConfig: MusicConfig;
  initialTracks: MusicTrackDto[];
}

export function MusicAdminClient({
  initialConfig,
  initialTracks,
}: MusicAdminClientProps) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<MusicSourceMode>(initialConfig.mode);
  const [playlistId, setPlaylistId] = useState(initialConfig.neteasePlaylistId);
  const [songIds, setSongIds] = useState(initialConfig.neteaseSongIds);
  const [savingConfig, setSavingConfig] = useState(false);

  const [tracks, setTracks] = useState<MusicTrackDto[]>(initialTracks);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [cover, setCover] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [addingTrack, setAddingTrack] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  async function refresh() {
    const res = await adminApi.get<{
      config: MusicConfig;
      tracks: MusicTrackDto[];
    }>("/api/admin/music");
    setMode(res.config.mode);
    setPlaylistId(res.config.neteasePlaylistId);
    setSongIds(res.config.neteaseSongIds);
    setTracks(res.tracks);
  }

  async function onSaveConfig(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setSavingConfig(true);
    try {
      await adminApi.put("/api/admin/music", {
        mode,
        neteasePlaylistId: playlistId.trim(),
        neteaseSongIds: songIds.trim(),
      });
      setNotice({ type: "ok", text: "书房音乐来源配置已保存" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存配置失败",
      });
    } finally {
      setSavingConfig(false);
    }
  }

  async function onUploadCover(file: File) {
    setUploadingCover(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setCover(uploaded.url);
      setNotice({ type: "ok", text: "唱片封面已上传至自建图床" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "封面上传失败",
      });
    } finally {
      setUploadingCover(false);
    }
  }

  async function onAddTrack(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setAddingTrack(true);
    try {
      await adminApi.post("/api/admin/music/tracks", {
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
      await refresh();
      setNotice({ type: "ok", text: "已添加到自选曲目单" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "添加曲目失败",
      });
    } finally {
      setAddingTrack(false);
    }
  }

  async function onToggleVisible(item: MusicTrackDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/music/tracks/${item.id}`, {
        isVisible: !item.isVisible,
      });
      await refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "更新失败",
      });
    }
  }

  async function onDeleteTrack(item: MusicTrackDto) {
    if (!window.confirm(`确认删除曲目《${item.title}》？`)) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/music/tracks/${item.id}`);
      await refresh();
      setNotice({ type: "ok", text: `已删除曲目《${item.title}》` });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "删除失败",
      });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">音乐歌单</h1>
          <p className="admin-subtitle">
            配置书房音乐播放器的曲目来源，支持自选音频直链与网易云歌单/单曲 ID
          </p>
        </div>
      </header>

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">音源模式与网易云绑定</h2>
        <form onSubmit={onSaveConfig} className="admin-form-grid-2">
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">播放来源模式</label>
            <select
              className="admin-select"
              value={mode}
              onChange={(e) => setMode(e.target.value as MusicSourceMode)}
            >
              <option value="tracks">仅播放自选音频直链曲目</option>
              <option value="netease">仅播放网易云歌单 / 单曲 ID</option>
              <option value="both">混合播放（自选曲目 + 网易云）</option>
            </select>
          </div>
          <div className="admin-field">
            <label className="admin-label">网易云歌单 ID（优先）</label>
            <input
              className="admin-input admin-mono"
              placeholder="例如：3778678"
              value={playlistId}
              onChange={(e) => setPlaylistId(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">或网易云单曲 ID（逗号分隔）</label>
            <input
              className="admin-input admin-mono"
              placeholder="例如：186016, 28949129"
              value={songIds}
              onChange={(e) => setSongIds(e.target.value)}
            />
          </div>
          <div className="admin-form-span-2">
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={savingConfig}
            >
              <Save size={14} />
              <span>{savingConfig ? "保存中…" : "保存音源配置"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">新增自选曲目（音频直链）</h2>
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
            <label className="admin-label">音频直链 URL（mp3 / m4a / ogg）</label>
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
                onClick={() => coverInputRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploadingCover ? "上传中…" : "上传"}</span>
              </button>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadCover(f);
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
        <h2 className="admin-card-title">自选曲目单 ({tracks.length})</h2>
        {tracks.length === 0 ? (
          <div className="admin-empty">暂无自选曲目。</div>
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
    </div>
  );
}
