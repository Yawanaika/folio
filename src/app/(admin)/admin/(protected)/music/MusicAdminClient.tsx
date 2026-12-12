"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { ImagePlus, Plus, Save, Trash2 } from "lucide-react";
import { adminApi, ApiClientError } from "@/lib/admin-api";
import type { MediaDto } from "@/server/modules/media/contracts";
import type {
  MusicPlaylistDto,
  MusicSourceMode,
  MusicTrackDto,
  NeteaseAdminSettingsDto,
  NeteaseTrialPolicy,
} from "@/server/modules/music/contracts";

interface MusicAdminClientProps {
  initialPlaylists: MusicPlaylistDto[];
  initialTracks: MusicTrackDto[];
  initialNetease: NeteaseAdminSettingsDto;
}

export function MusicAdminClient({
  initialPlaylists,
  initialTracks,
  initialNetease,
}: MusicAdminClientProps) {
  const trackCoverRef = useRef<HTMLInputElement | null>(null);
  const plCoverRef = useRef<HTMLInputElement | null>(null);
  const newPlCoverRef = useRef<HTMLInputElement | null>(null);

  const [playlists, setPlaylists] = useState<MusicPlaylistDto[]>(initialPlaylists);
  const [tracks, setTracks] = useState<MusicTrackDto[]>(initialTracks);
  const [netease, setNetease] = useState<NeteaseAdminSettingsDto>(initialNetease);
  const [trialPolicy, setTrialPolicy] = useState<NeteaseTrialPolicy>(
    initialNetease.trialPolicy,
  );
  const [cookieInput, setCookieInput] = useState("");
  const [savingNetease, setSavingNetease] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<number>(
    initialPlaylists[0]?.id ?? 0,
  );

  const activePlaylist = useMemo(
    () =>
      playlists.find((p) => p.id === selectedPlaylistId) ??
      playlists[0] ??
      null,
    [playlists, selectedPlaylistId],
  );

  // Edit active playlist form state
  const [editTitle, setEditTitle] = useState(activePlaylist?.title ?? "");
  const [editSlug, setEditSlug] = useState(activePlaylist?.slug ?? "");
  const [editDesc, setEditDesc] = useState(activePlaylist?.description ?? "");
  const [editCover, setEditCover] = useState(activePlaylist?.cover ?? "");
  const [editMode, setEditMode] = useState<MusicSourceMode>(
    activePlaylist?.sourceMode ?? "tracks",
  );
  const [editNeteasePl, setEditNeteasePl] = useState(
    activePlaylist?.neteasePlaylistId ?? "",
  );
  const [editNeteaseSongs, setEditNeteaseSongs] = useState(
    activePlaylist?.neteaseSongIds ?? "",
  );
  const [editSort, setEditSort] = useState(
    String(activePlaylist?.sortOrder ?? 0),
  );
  const [editVisible, setEditVisible] = useState(
    activePlaylist?.isVisible ?? true,
  );
  const [savingPlaylist, setSavingPlaylist] = useState(false);

  // Create new playlist form state
  const [showNewPlaylist, setShowNewPlaylist] = useState(false);
  const [newPlTitle, setNewPlTitle] = useState("");
  const [newPlSlug, setNewPlSlug] = useState("");
  const [newPlDesc, setNewPlDesc] = useState("");
  const [newPlCover, setNewPlCover] = useState("");
  const [newPlMode, setNewPlMode] = useState<MusicSourceMode>("tracks");
  const [newPlNeteaseId, setNewPlNeteaseId] = useState("");
  const [newPlNeteaseSongs, setNewPlNeteaseSongs] = useState("");
  const [creatingPl, setCreatingPl] = useState(false);

  // Add track to selected playlist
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

  function syncEditFields(pl: MusicPlaylistDto | null) {
    if (!pl) return;
    setEditTitle(pl.title);
    setEditSlug(pl.slug);
    setEditDesc(pl.description);
    setEditCover(pl.cover);
    setEditMode(pl.sourceMode);
    setEditNeteasePl(pl.neteasePlaylistId);
    setEditNeteaseSongs(pl.neteaseSongIds);
    setEditSort(String(pl.sortOrder));
    setEditVisible(pl.isVisible);
  }

  function selectPlaylist(pl: MusicPlaylistDto) {
    setSelectedPlaylistId(pl.id);
    syncEditFields(pl);
  }

  async function refresh(preferredId?: number) {
    const res = await adminApi.get<{
      playlists: MusicPlaylistDto[];
      tracks: MusicTrackDto[];
      netease?: NeteaseAdminSettingsDto;
    }>("/api/admin/music");
    setPlaylists(res.playlists);
    setTracks(res.tracks);
    if (res.netease) {
      setNetease(res.netease);
      setTrialPolicy(res.netease.trialPolicy);
    }
    const targetId = preferredId ?? selectedPlaylistId;
    const found =
      res.playlists.find((p) => p.id === targetId) ?? res.playlists[0] ?? null;
    if (found) {
      setSelectedPlaylistId(found.id);
      syncEditFields(found);
    }
  }

  async function uploadImage(
    file: File,
    onDone: (url: string) => void,
  ) {
    setUploadingCover(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      onDone(uploaded.url);
      setNotice({ type: "ok", text: "封面已上传至自建图床" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "封面上传失败",
      });
    } finally {
      setUploadingCover(false);
    }
  }

  async function onSaveNeteaseSettings(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setSavingNetease(true);
    try {
      const payload: {
        trialPolicy: NeteaseTrialPolicy;
        cookie?: string;
        clearCookie?: boolean;
      } = { trialPolicy };
      if (cookieInput.trim()) {
        payload.cookie = cookieInput.trim();
      }
      const res = await adminApi.put<{ netease: NeteaseAdminSettingsDto }>(
        "/api/admin/music/netease",
        payload,
      );
      setNetease(res.netease);
      setTrialPolicy(res.netease.trialPolicy);
      setCookieInput("");
      setNotice({
        type: "ok",
        text: payload.cookie
          ? "网易云 Cookie 已加密保存，歌单解析缓存已刷新"
          : "网易云试听策略已更新，歌单解析缓存已刷新",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存网易云设置失败",
      });
    } finally {
      setSavingNetease(false);
    }
  }

  async function onClearNeteaseCookie() {
    if (!window.confirm("确认清除已保存的网易云 MUSIC_U Cookie？清除后将回退为匿名拉取。")) {
      return;
    }
    setNotice(null);
    setSavingNetease(true);
    try {
      const res = await adminApi.put<{ netease: NeteaseAdminSettingsDto }>(
        "/api/admin/music/netease",
        { trialPolicy, clearCookie: true },
      );
      setNetease(res.netease);
      setCookieInput("");
      setNotice({ type: "ok", text: "已清除网易云 Cookie，并刷新歌单缓存" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "清除 Cookie 失败",
      });
    } finally {
      setSavingNetease(false);
    }
  }

  async function onCreatePlaylist(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setCreatingPl(true);
    try {
      const created = await adminApi.post<MusicPlaylistDto>(
        "/api/admin/music/playlists",
        {
          title: newPlTitle,
          slug: newPlSlug.trim(),
          description: newPlDesc,
          cover: newPlCover,
          sourceMode: newPlMode,
          neteasePlaylistId: newPlNeteaseId.trim(),
          neteaseSongIds: newPlNeteaseSongs.trim(),
          sortOrder: playlists.length,
          isVisible: true,
        },
      );
      setNewPlTitle("");
      setNewPlSlug("");
      setNewPlDesc("");
      setNewPlCover("");
      setNewPlMode("tracks");
      setNewPlNeteaseId("");
      setNewPlNeteaseSongs("");
      setShowNewPlaylist(false);
      await refresh(created.id);
      setNotice({ type: "ok", text: `已创建歌单「${created.title}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "创建歌单失败",
      });
    } finally {
      setCreatingPl(false);
    }
  }

  async function onSavePlaylist(e: FormEvent) {
    e.preventDefault();
    if (!activePlaylist) return;
    setNotice(null);
    setSavingPlaylist(true);
    try {
      await adminApi.patch(`/api/admin/music/playlists/${activePlaylist.id}`, {
        title: editTitle,
        slug: editSlug.trim(),
        description: editDesc,
        cover: editCover.trim(),
        sourceMode: editMode,
        neteasePlaylistId: editNeteasePl.trim(),
        neteaseSongIds: editNeteaseSongs.trim(),
        sortOrder: Number(editSort) || 0,
        isVisible: editVisible,
      });
      await refresh(activePlaylist.id);
      setNotice({ type: "ok", text: `歌单「${editTitle}」设置已保存` });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存歌单失败",
      });
    } finally {
      setSavingPlaylist(false);
    }
  }

  async function onDeletePlaylist(pl: MusicPlaylistDto) {
    if (playlists.length <= 1) {
      setNotice({ type: "error", text: "至少保留一个歌单" });
      return;
    }
    if (!window.confirm(`确认删除歌单「${pl.title}」？其中的自选曲目将解除关联。`)) {
      return;
    }
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/music/playlists/${pl.id}`);
      await refresh();
      setNotice({ type: "ok", text: `已删除歌单「${pl.title}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "删除歌单失败",
      });
    }
  }

  async function onAddTrack(e: FormEvent) {
    e.preventDefault();
    if (!activePlaylist) return;
    setNotice(null);
    setAddingTrack(true);
    try {
      await adminApi.post("/api/admin/music/tracks", {
        playlistId: activePlaylist.id,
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
      await refresh(activePlaylist.id);
      setNotice({ type: "ok", text: `已添加曲目到歌单「${activePlaylist.title}」` });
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

  const activeTracks = useMemo(() => {
    if (!activePlaylist) return [];
    const isFirst = playlists[0]?.id === activePlaylist.id;
    return tracks.filter(
      (t) =>
        t.playlistId === activePlaylist.id ||
        (isFirst && t.playlistId === null),
    );
  }, [activePlaylist, playlists, tracks]);

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">音乐歌单（多歌单）</h1>
          <p className="admin-subtitle">
            创建多个书房主题歌单，每个歌单独立配置自选音频直链或网易云歌单/单曲 ID
          </p>
        </div>
        <div className="admin-actions">
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => setShowNewPlaylist((v) => !v)}
          >
            <Plus size={14} />
            <span>{showNewPlaylist ? "收起新建" : "新建歌单"}</span>
          </button>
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
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginBottom: 14,
            flexWrap: "wrap",
          }}
        >
          <h2 className="admin-card-title" style={{ margin: 0 }}>
            网易云音源与 VIP 试听策略
          </h2>
          <span
            className={
              netease.hasCookie ? "admin-badge admin-badge-ok" : "admin-badge"
            }
          >
            {netease.hasCookie
              ? `已配置 Cookie (${netease.cookieHint})`
              : "匿名拉取模式"}
          </span>
        </div>

        <form onSubmit={onSaveNeteaseSettings} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">VIP 试听片段（30s / 45s）处理方式</label>
            <select
              className="admin-select"
              value={trialPolicy}
              onChange={(e) =>
                setTrialPolicy(e.target.value as NeteaseTrialPolicy)
              }
            >
              <option value="skip">
                自动跳过试听片段（推荐，歌单仅保留完整曲目）
              </option>
              <option value="mark">
                保留试听片段，并在前台曲目单标注「试听 30s / 45s」
              </option>
            </select>
            <p className="admin-help">
              匿名访问网易云时，VIP 曲目仅返回 30～45 秒试听片段；系统会自动识别并按此策略处理。
            </p>
          </div>

          <div className="admin-field">
            <label className="admin-label">
              个人网易云 MUSIC_U Cookie（可选，服务端加密保存）
            </label>
            <input
              type="password"
              className="admin-input admin-mono"
              autoComplete="new-password"
              placeholder={
                netease.hasCookie
                  ? "已加密保存，留空保持不变；输入新值可覆盖"
                  : "粘贴 MUSIC_U 值或完整 Cookie（仅本人黑胶 VIP 账号）"
              }
              value={cookieInput}
              onChange={(e) => setCookieInput(e.target.value)}
            />
            <p className="admin-help">
              浏览器登录 music.163.com 后，在开发者工具 Application → Cookies 中复制{" "}
              <code>MUSIC_U</code>；密钥经 AES-256-GCM 加密落库，访客浏览器永远无法获取明文。
            </p>
          </div>

          <div
            className="admin-form-span-2"
            style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}
          >
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={savingNetease}
            >
              <Save size={14} />
              <span>{savingNetease ? "保存中…" : "保存网易云设置"}</span>
            </button>
            {netease.hasCookie ? (
              <button
                type="button"
                className="admin-btn admin-btn-danger"
                disabled={savingNetease}
                onClick={() => void onClearNeteaseCookie()}
              >
                <Trash2 size={14} />
                <span>清除已存 Cookie</span>
              </button>
            ) : null}
          </div>
        </form>
      </section>

      {showNewPlaylist ? (
        <section className="admin-card" style={{ marginBottom: 20 }}>
          <h2 className="admin-card-title">新建歌单</h2>
          <form onSubmit={onCreatePlaylist} className="admin-form-grid-2">
            <div className="admin-field">
              <label className="admin-label">歌单名称</label>
              <input
                className="admin-input"
                required
                placeholder="如：深夜写作 / 雨天爵士 / 专注白噪音"
                value={newPlTitle}
                onChange={(e) => setNewPlTitle(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">Slug（可选，留空自动生成）</label>
              <input
                className="admin-input admin-mono"
                placeholder="late-night-coding"
                value={newPlSlug}
                onChange={(e) => setNewPlSlug(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">音源模式</label>
              <select
                className="admin-select"
                value={newPlMode}
                onChange={(e) => setNewPlMode(e.target.value as MusicSourceMode)}
              >
                <option value="tracks">仅自选音频直链</option>
                <option value="netease">仅网易云歌单 / 单曲 ID</option>
                <option value="both">混合（自选 + 网易云）</option>
              </select>
            </div>
            <div className="admin-field">
              <label className="admin-label">歌单封面 URL（可选）</label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="admin-input admin-mono"
                  placeholder="https://..."
                  value={newPlCover}
                  onChange={(e) => setNewPlCover(e.target.value)}
                />
                <button
                  type="button"
                  className="admin-btn"
                  disabled={uploadingCover}
                  onClick={() => newPlCoverRef.current?.click()}
                >
                  <ImagePlus size={14} />
                  <span>上传</span>
                </button>
                <input
                  ref={newPlCoverRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadImage(f, setNewPlCover);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>
            <div className="admin-field admin-form-span-2">
              <label className="admin-label">歌单简介（可选）</label>
              <input
                className="admin-input"
                placeholder="一句话描述适合聆听的场景…"
                value={newPlDesc}
                onChange={(e) => setNewPlDesc(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">网易云歌单 ID（支持多个，英文逗号分隔）</label>
              <input
                className="admin-input admin-mono"
                placeholder="如：3778678, 19723756"
                value={newPlNeteaseId}
                onChange={(e) => setNewPlNeteaseId(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">网易云单曲 ID（逗号分隔，可选）</label>
              <input
                className="admin-input admin-mono"
                placeholder="如：186016, 28949129"
                value={newPlNeteaseSongs}
                onChange={(e) => setNewPlNeteaseSongs(e.target.value)}
              />
            </div>
            <div className="admin-form-span-2">
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={creatingPl}
              >
                <Plus size={14} />
                <span>{creatingPl ? "创建中…" : "确认创建歌单"}</span>
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {/* Playlist selector bar */}
      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">
          <span>全部歌单 ({playlists.length})</span>
          <span className="admin-help">点击切换下方编辑与曲目管理对象</span>
        </h2>
        <div className="admin-playlist-pills">
          {playlists.map((pl) => {
            const selected = activePlaylist?.id === pl.id;
            return (
              <div
                key={pl.id}
                className={`admin-playlist-pill${selected ? " active" : ""}`}
              >
                <button
                  type="button"
                  className="admin-playlist-pill-main"
                  onClick={() => selectPlaylist(pl)}
                >
                  <span style={{ fontWeight: 600 }}>{pl.title}</span>
                  <span className="admin-badge">
                    {pl.isVisible ? "公开" : "隐藏"} · {pl.trackCount} 曲
                  </span>
                </button>
                {playlists.length > 1 ? (
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-danger"
                    onClick={() => void onDeletePlaylist(pl)}
                    aria-label={`删除歌单 ${pl.title}`}
                  >
                    <Trash2 size={12} />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {activePlaylist ? (
        <>
          <section className="admin-card" style={{ marginBottom: 20 }}>
            <h2 className="admin-card-title">
              <span>编辑歌单：{activePlaylist.title}</span>
              <span className="admin-badge admin-mono">/{activePlaylist.slug}</span>
            </h2>
            <form onSubmit={onSavePlaylist} className="admin-form-grid-2">
              <div className="admin-field">
                <label className="admin-label">歌单名称</label>
                <input
                  className="admin-input"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">Slug</label>
                <input
                  className="admin-input admin-mono"
                  required
                  value={editSlug}
                  onChange={(e) => setEditSlug(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">音源模式</label>
                <select
                  className="admin-select"
                  value={editMode}
                  onChange={(e) => setEditMode(e.target.value as MusicSourceMode)}
                >
                  <option value="tracks">仅播放自选音频直链曲目</option>
                  <option value="netease">仅播放网易云歌单 / 单曲 ID</option>
                  <option value="both">混合播放（自选曲目 + 网易云）</option>
                </select>
              </div>
              <div className="admin-field">
                <label className="admin-label">排序值</label>
                <input
                  type="number"
                  className="admin-input admin-mono"
                  value={editSort}
                  onChange={(e) => setEditSort(e.target.value)}
                />
              </div>
              <div className="admin-field admin-form-span-2">
                <label className="admin-label">歌单封面 URL</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    className="admin-input admin-mono"
                    placeholder="https://..."
                    value={editCover}
                    onChange={(e) => setEditCover(e.target.value)}
                  />
                  <button
                    type="button"
                    className="admin-btn"
                    disabled={uploadingCover}
                    onClick={() => plCoverRef.current?.click()}
                  >
                    <ImagePlus size={14} />
                    <span>{uploadingCover ? "上传中…" : "上传"}</span>
                  </button>
                  <input
                    ref={plCoverRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadImage(f, setEditCover);
                      e.target.value = "";
                    }}
                  />
                </div>
              </div>
              <div className="admin-field admin-form-span-2">
                <label className="admin-label">歌单简介</label>
                <input
                  className="admin-input"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">网易云歌单 ID（优先，支持英文逗号分隔多个）</label>
                <input
                  className="admin-input admin-mono"
                  placeholder="例如：3778678, 19723756"
                  value={editNeteasePl}
                  onChange={(e) => setEditNeteasePl(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">或网易云单曲 ID（逗号分隔）</label>
                <input
                  className="admin-input admin-mono"
                  placeholder="例如：186016, 28949129"
                  value={editNeteaseSongs}
                  onChange={(e) => setEditNeteaseSongs(e.target.value)}
                />
              </div>
              <div className="admin-form-span-2">
                <label className="admin-checkbox">
                  <input
                    type="checkbox"
                    checked={editVisible}
                    onChange={(e) => setEditVisible(e.target.checked)}
                  />
                  <span>在前台「书房音乐」公开展示此歌单</span>
                </label>
              </div>
              <div className="admin-form-span-2">
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={savingPlaylist}
                >
                  <Save size={14} />
                  <span>{savingPlaylist ? "保存中…" : "保存歌单配置"}</span>
                </button>
              </div>
            </form>
          </section>

          <section className="admin-card" style={{ marginBottom: 20 }}>
            <h2 className="admin-card-title">
              向「{activePlaylist.title}」添加自选曲目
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
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadImage(f, setCover);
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
              「{activePlaylist.title}」自选曲目 ({activeTracks.length})
            </h2>
            {activeTracks.length === 0 ? (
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
                    {activeTracks.map((item) => (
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
        </>
      ) : null}
    </div>
  );
}
