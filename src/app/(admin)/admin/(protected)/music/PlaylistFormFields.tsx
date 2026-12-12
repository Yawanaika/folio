"use client";

import { useRef } from "react";
import { ImagePlus } from "lucide-react";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type {
  MusicPlaylistDto,
  MusicSourceMode,
} from "@/server/modules/music/contracts";

export interface PlaylistFormValue {
  title: string;
  slug: string;
  description: string;
  cover: string;
  sourceMode: MusicSourceMode;
  neteasePlaylistId: string;
  neteaseSongIds: string;
  sortOrder: string;
  isVisible: boolean;
}

export function createEmptyPlaylistForm(): PlaylistFormValue {
  return {
    title: "",
    slug: "",
    description: "",
    cover: "",
    sourceMode: "tracks",
    neteasePlaylistId: "",
    neteaseSongIds: "",
    sortOrder: "0",
    isVisible: true,
  };
}

export function playlistToFormValue(
  pl: MusicPlaylistDto | null,
): PlaylistFormValue {
  if (!pl) return createEmptyPlaylistForm();
  return {
    title: pl.title,
    slug: pl.slug,
    description: pl.description,
    cover: pl.cover,
    sourceMode: pl.sourceMode,
    neteasePlaylistId: pl.neteasePlaylistId,
    neteaseSongIds: pl.neteaseSongIds,
    sortOrder: String(pl.sortOrder),
    isVisible: pl.isVisible,
  };
}

export interface PlaylistFormFieldsProps {
  mode: "create" | "edit";
  value: PlaylistFormValue;
  onChange: (patch: Partial<PlaylistFormValue>) => void;
  uploadingCover: boolean;
  onUploadCover: (file: File) => void;
}

export function PlaylistFormFields({
  mode,
  value,
  onChange,
  uploadingCover,
  onUploadCover,
}: PlaylistFormFieldsProps) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const isEdit = mode === "edit";

  return (
    <>
      <div className="admin-field">
        <label className="admin-label">歌单名称</label>
        <input
          className="admin-input"
          required
          placeholder={
            isEdit ? undefined : "如：深夜写作 / 雨天爵士 / 专注白噪音"
          }
          value={value.title}
          onChange={(e) => onChange({ title: e.target.value })}
        />
      </div>

      <div className="admin-field">
        <label className="admin-label">
          {isEdit ? "Slug" : "Slug（可选，留空自动生成）"}
        </label>
        <input
          className="admin-input admin-mono"
          required={isEdit}
          placeholder={isEdit ? undefined : "late-night-coding"}
          value={value.slug}
          onChange={(e) => onChange({ slug: e.target.value })}
        />
      </div>

      <div className="admin-field">
        <label className="admin-label">音源模式</label>
        <select
          className="admin-select"
          value={value.sourceMode}
          onChange={(e) =>
            onChange({ sourceMode: e.target.value as MusicSourceMode })
          }
        >
          <option value="tracks">
            {isEdit ? "仅播放自选音频直链曲目" : "仅自选音频直链"}
          </option>
          <option value="netease">
            {isEdit ? "仅播放网易云歌单 / 单曲 ID" : "仅网易云歌单 / 单曲 ID"}
          </option>
          <option value="both">
            {isEdit ? "混合播放（自选曲目 + 网易云）" : "混合（自选 + 网易云）"}
          </option>
        </select>
      </div>

      {isEdit ? (
        <div className="admin-field">
          <label className="admin-label">排序值</label>
          <input
            type="number"
            className="admin-input admin-mono"
            value={value.sortOrder}
            onChange={(e) => onChange({ sortOrder: e.target.value })}
          />
        </div>
      ) : null}

      <div
        className={isEdit ? "admin-field admin-form-span-2" : "admin-field"}
      >
        <label className="admin-label">
          {isEdit ? "歌单封面 URL" : "歌单封面 URL（可选）"}
        </label>
        <div style={{ display: "flex", gap: 6 }}>
          <input
            className="admin-input admin-mono"
            placeholder="https://..."
            value={value.cover}
            onChange={(e) => onChange({ cover: e.target.value })}
          />
          <button
            type="button"
            className="admin-btn"
            disabled={uploadingCover}
            onClick={() => coverInputRef.current?.click()}
          >
            <ImagePlus size={14} />
            <span>{isEdit && uploadingCover ? "上传中…" : "上传"}</span>
          </button>
          <input
            ref={coverInputRef}
            type="file"
            accept={IMAGE_ACCEPT_ATTR}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadCover(f);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <div className="admin-field admin-form-span-2">
        <label className="admin-label">
          {isEdit ? "歌单简介" : "歌单简介（可选）"}
        </label>
        <input
          className="admin-input"
          placeholder={isEdit ? undefined : "一句话描述适合聆听的场景…"}
          value={value.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </div>

      <div className="admin-field">
        <label className="admin-label">
          {isEdit
            ? "网易云歌单 ID（优先，支持英文逗号分隔多个）"
            : "网易云歌单 ID（支持多个，英文逗号分隔）"}
        </label>
        <input
          className="admin-input admin-mono"
          placeholder={isEdit ? "例如：3778678, 19723756" : "如：3778678, 19723756"}
          value={value.neteasePlaylistId}
          onChange={(e) => onChange({ neteasePlaylistId: e.target.value })}
        />
      </div>

      <div className="admin-field">
        <label className="admin-label">
          {isEdit
            ? "或网易云单曲 ID（逗号分隔）"
            : "网易云单曲 ID（逗号分隔，可选）"}
        </label>
        <input
          className="admin-input admin-mono"
          placeholder={
            isEdit ? "例如：186016, 28949129" : "如：186016, 28949129"
          }
          value={value.neteaseSongIds}
          onChange={(e) => onChange({ neteaseSongIds: e.target.value })}
        />
      </div>

      {isEdit ? (
        <div className="admin-form-span-2">
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={value.isVisible}
              onChange={(e) => onChange({ isVisible: e.target.checked })}
            />
            <span>在前台「书房音乐」公开展示此歌单</span>
          </label>
        </div>
      ) : null}
    </>
  );
}
