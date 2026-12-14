"use client";

import { useMemo, useState, type SubmitEvent } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import type { MediaDto } from "@/server/modules/media/contracts";
import type {
  MusicPlaylistDto,
  MusicTrackDto,
  NeteaseAdminSettingsDto,
} from "@/server/modules/music/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { NeteaseSettingsCard } from "./NeteaseSettingsCard";
import {
  createEmptyPlaylistForm,
  PlaylistFormFields,
  playlistToFormValue,
  type PlaylistFormValue,
} from "./PlaylistFormFields";
import { PlaylistTracksPanel } from "./PlaylistTracksPanel";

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
  const [playlists, setPlaylists] = useState<MusicPlaylistDto[]>(initialPlaylists);
  const [tracks, setTracks] = useState<MusicTrackDto[]>(initialTracks);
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

  const [editForm, setEditForm] = useState<PlaylistFormValue>(() =>
    playlistToFormValue(initialPlaylists[0] ?? null),
  );
  const [savingPlaylist, setSavingPlaylist] = useState(false);

  const [showNewPlaylist, setShowNewPlaylist] = useState(false);
  const [newForm, setNewForm] = useState<PlaylistFormValue>(
    createEmptyPlaylistForm,
  );
  const [creatingPl, setCreatingPl] = useState(false);

  const [uploadingCover, setUploadingCover] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  function selectPlaylist(pl: MusicPlaylistDto) {
    setSelectedPlaylistId(pl.id);
    setEditForm(playlistToFormValue(pl));
  }

  async function refresh(options?: {
    preferredId?: number;
    syncEditForm?: boolean;
  }) {
    const res = await adminApi.get<{
      playlists: MusicPlaylistDto[];
      tracks: MusicTrackDto[];
    }>("/api/admin/music");
    setPlaylists(res.playlists);
    setTracks(res.tracks);
    const targetId = options?.preferredId ?? selectedPlaylistId;
    const found =
      res.playlists.find((p) => p.id === targetId) ?? res.playlists[0] ?? null;
    if (found) {
      setSelectedPlaylistId(found.id);
      if (options?.syncEditForm || found.id !== selectedPlaylistId) {
        setEditForm(playlistToFormValue(found));
      }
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
        text: getApiErrorMessage(err, "封面上传失败"),
      });
    } finally {
      setUploadingCover(false);
    }
  }

  async function onCreatePlaylist(e: SubmitEvent) {
    e.preventDefault();
    setNotice(null);
    setCreatingPl(true);
    try {
      const created = await adminApi.post<MusicPlaylistDto>(
        "/api/admin/music/playlists",
        {
          title: newForm.title,
          slug: newForm.slug.trim(),
          description: newForm.description,
          cover: newForm.cover,
          sourceMode: newForm.sourceMode,
          neteasePlaylistId: newForm.neteasePlaylistId.trim(),
          neteaseSongIds: newForm.neteaseSongIds.trim(),
          sortOrder: playlists.length,
          isVisible: true,
        },
      );
      setNewForm(createEmptyPlaylistForm());
      setShowNewPlaylist(false);
      await refresh({ preferredId: created.id, syncEditForm: true });
      setNotice({ type: "ok", text: `已创建歌单「${created.title}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "创建歌单失败"),
      });
    } finally {
      setCreatingPl(false);
    }
  }

  async function onSavePlaylist(e: SubmitEvent) {
    e.preventDefault();
    if (!activePlaylist) return;
    setNotice(null);
    setSavingPlaylist(true);
    try {
      await adminApi.patch(`/api/admin/music/playlists/${activePlaylist.id}`, {
        title: editForm.title,
        slug: editForm.slug.trim(),
        description: editForm.description,
        cover: editForm.cover.trim(),
        sourceMode: editForm.sourceMode,
        neteasePlaylistId: editForm.neteasePlaylistId.trim(),
        neteaseSongIds: editForm.neteaseSongIds.trim(),
        sortOrder: Number(editForm.sortOrder) || 0,
        isVisible: editForm.isVisible,
      });
      await refresh({ preferredId: activePlaylist.id, syncEditForm: true });
      setNotice({ type: "ok", text: `歌单「${editForm.title}」设置已保存` });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存歌单失败"),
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
    if (
      !window.confirm(`确认删除歌单「${pl.title}」？其中的自选曲目将解除关联。`)
    ) {
      return;
    }
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/music/playlists/${pl.id}`);
      await refresh({ syncEditForm: pl.id === activePlaylist?.id });
      setNotice({ type: "ok", text: `已删除歌单「${pl.title}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除歌单失败"),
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

      <AdminNoticeBanner notice={notice} />

      <NeteaseSettingsCard
        initialNetease={initialNetease}
        onNotice={setNotice}
      />

      {showNewPlaylist ? (
        <section className="admin-card" style={{ marginBottom: 20 }}>
          <h2 className="admin-card-title">新建歌单</h2>
          <form onSubmit={onCreatePlaylist} className="admin-form-grid-2">
            <PlaylistFormFields
              mode="create"
              value={newForm}
              onChange={(patch) =>
                setNewForm((prev) => ({ ...prev, ...patch }))
              }
              uploadingCover={uploadingCover}
              onUploadCover={(file) =>
                void uploadImage(file, (url) =>
                  setNewForm((prev) => ({ ...prev, cover: url })),
                )
              }
            />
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
              <span className="admin-badge admin-mono">
                /{activePlaylist.slug}
              </span>
            </h2>
            <form onSubmit={onSavePlaylist} className="admin-form-grid-2">
              <PlaylistFormFields
                mode="edit"
                value={editForm}
                onChange={(patch) =>
                  setEditForm((prev) => ({ ...prev, ...patch }))
                }
                uploadingCover={uploadingCover}
                onUploadCover={(file) =>
                  void uploadImage(file, (url) =>
                    setEditForm((prev) => ({ ...prev, cover: url })),
                  )
                }
              />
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

          <PlaylistTracksPanel
            playlist={activePlaylist}
            tracks={activeTracks}
            uploadingCover={uploadingCover}
            onUploadCover={uploadImage}
            onTracksChanged={() => refresh({ syncEditForm: false })}
            onNotice={setNotice}
          />
        </>
      ) : null}
    </div>
  );
}
