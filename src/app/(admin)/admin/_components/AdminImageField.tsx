"use client";

import { useId, useRef, useState } from "react";
import { FolderOpen, ImagePlus, X } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import {
  isVideoMime,
  isVideoUrl,
  MEDIA_ACCEPT_ATTR,
} from "@/lib/media-type";
import type { MediaDto } from "@/server/modules/media/contracts";
import { AdminMediaPickerDialog } from "./AdminMediaPickerDialog";

export interface AdminImageFieldProps {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  placeholder?: string;
  allowVideo?: boolean;
  helpText?: string;
  onError?: (message: string) => void;
}

export function AdminImageField({
  label,
  value,
  onChange,
  placeholder = "https://... 或 /m/...",
  allowVideo = false,
  helpText,
  onError,
}: AdminImageFieldProps) {
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function onUpload(file: File) {
    if (uploading) return;
    setUploading(true);
    setLocalError(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      const isVideo = isVideoMime(uploaded.mime);
      const resolvedUrl =
        isVideo && !isVideoUrl(uploaded.url)
          ? `${uploaded.url}#video`
          : uploaded.url;
      onChange(resolvedUrl);
    } catch (err) {
      const msg = getApiErrorMessage(err, "上传图片至图床失败");
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="admin-field" style={{ margin: 0 }}>
      <label className="admin-label" htmlFor={fieldId}>
        {label}
      </label>
      <div className="admin-image-field-row">
        <input
          id={fieldId}
          className="admin-input admin-mono"
          style={{ flex: 1, minWidth: 160 }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
        <button
          type="button"
          className="admin-btn admin-btn-sm"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          title="上传本地图片至图床"
        >
          <ImagePlus size={13} />
          <span>{uploading ? "上传中…" : "直传"}</span>
        </button>
        <button
          type="button"
          className="admin-btn admin-btn-sm"
          onClick={() => setPickerOpen(true)}
          title="从已上传的媒体库中挑选"
        >
          <FolderOpen size={13} />
          <span>媒体库</span>
        </button>
        {value.trim() ? (
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-ghost"
            onClick={() => onChange("")}
            aria-label="清空图片地址"
            title="清空"
          >
            <X size={13} />
          </button>
        ) : null}
        <input
          ref={inputRef}
          type="file"
          accept={allowVideo ? MEDIA_ACCEPT_ATTR : "image/*"}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onUpload(f);
            e.target.value = "";
          }}
        />
      </div>

      {localError ? (
        <span className="admin-help" style={{ color: "var(--vermilion)" }}>
          {localError}
        </span>
      ) : helpText ? (
        <span className="admin-help">{helpText}</span>
      ) : null}

      {value.trim() ? (
        <div className="admin-image-field-preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="封面预览" loading="lazy" />
        </div>
      ) : null}

      <AdminMediaPickerDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        mediaType={allowVideo ? "all" : "image"}
        onSelect={(_item, resolvedUrl) => onChange(resolvedUrl)}
      />
    </div>
  );
}
