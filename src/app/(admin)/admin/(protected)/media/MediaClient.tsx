"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { Check, Copy, Film, Trash2, UploadCloud } from "lucide-react";
import {
  adminApi,
  formatBytes,
  formatDateTime,
  getApiErrorMessage,
} from "@/lib/admin-api";
import { copyTextToClipboard } from "@/lib/clipboard";
import {
  buildMediaMarkdown,
  isVideoMedia,
  MEDIA_ACCEPT_ATTR,
} from "@/lib/media-type";
import type { ImagebedSettingsView } from "@/server/modules/imagebed";
import type { MediaDto, PaginatedMediaDto } from "@/server/modules/media";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

interface MediaClientProps {
  initialData: PaginatedMediaDto;
  imagebed: ImagebedSettingsView;
}

export function MediaClient({ initialData, imagebed }: MediaClientProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [data, setData] = useState<PaginatedMediaDto>(initialData);
  const [page, setPage] = useState(1);
  const [filterType, setFilterType] = useState<"all" | "image" | "video">("all");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [deleteRemote, setDeleteRemote] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminNotice>(null);
  const pageReqIdRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function loadPage(
    targetPage: number,
    nextType: "all" | "image" | "video" = filterType,
  ) {
    const reqId = ++pageReqIdRef.current;
    try {
      const res = await adminApi.get<PaginatedMediaDto>(
        `/api/admin/media?page=${targetPage}&size=24&type=${nextType}`,
      );
      if (reqId === pageReqIdRef.current) {
        setData(res);
        setPage(targetPage);
        setFilterType(nextType);
      }
    } catch (err) {
      if (reqId === pageReqIdRef.current) {
        setNotice({
          type: "error",
          text: getApiErrorMessage(err, "加载媒体列表失败"),
        });
      }
    }
  }

  async function uploadFiles(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => f.size > 0);
    if (list.length === 0) return;

    setUploading(true);
    setNotice(null);
    let successCount = 0;
    try {
      for (const file of list) {
        await adminApi.upload<MediaDto>("/api/admin/media/upload", file);
        successCount++;
      }
      await loadPage(1);
      setNotice({
        type: "ok",
        text: `成功上传 ${successCount} 个媒体文件至自建图床`,
      });
    } catch (err) {
      if (successCount > 0) {
        await loadPage(1);
      }
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "上传失败，请检查图床配置"),
      });
    } finally {
      setUploading(false);
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void uploadFiles(e.dataTransfer.files);
    }
  }

  async function copyText(key: string, text: string) {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 1500);
    } else {
      setNotice({ type: "error", text: "复制失败，请手动选中复制" });
    }
  }

  async function onDelete(item: MediaDto) {
    const msg = deleteRemote
      ? `确认删除此媒体记录，并尝试同步删除图床远端文件（${item.remotePath}）？`
      : "确认仅删除本地媒体库台账记录（保留图床远端文件）？";
    if (!window.confirm(msg)) return;

    setNotice(null);
    try {
      const suffix = deleteRemote ? "?deleteRemote=1" : "";
      const res = await adminApi.delete<{ id: number; remoteDeleted: boolean }>(
        `/api/admin/media/${item.id}${suffix}`,
      );
      await loadPage(page);
      setNotice({
        type: "ok",
        text: res.remoteDeleted
          ? "已删除本地记录与图床远端文件"
          : "已删除本地媒体记录",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除失败"),
      });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">媒体库 / 资源库</h1>
          <p className="admin-subtitle">
            通过服务端代理上传图片与视频至自建 CloudFlare-ImgBed，图片自动剥离 EXIF 并记录媒体台账
          </p>
        </div>
        <div className="admin-actions">
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={deleteRemote}
              onChange={(e) => setDeleteRemote(e.target.checked)}
            />
            <span>删除时同步清理图床远端文件</span>
          </label>
        </div>
      </header>

      {!imagebed.enabled || !imagebed.secretConfigured ? (
        <div className="admin-banner admin-banner-warn">
          <span>请先完成自建 CloudFlare-ImgBed 图床配置，再执行图片或视频上传。</span>
          <Link href="/admin/settings" className="admin-btn admin-btn-sm">
            去配置图床
          </Link>
        </div>
      ) : null}

      <AdminNoticeBanner notice={notice} />

      <div
        className={`admin-dropzone${dragging ? " dragging" : ""}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <UploadCloud size={26} style={{ marginBottom: 6, color: "var(--ink-secondary)" }} />
        <div style={{ fontWeight: 600 }}>
          {uploading
            ? "正在上传并校验媒体文件…"
            : "点击选择或拖拽图片 / 视频到此处上传"}
        </div>
        <div className="admin-help" style={{ marginTop: 4 }}>
          支持图片（PNG / JPEG / WebP / GIF / AVIF，≤ 10MB）及视频（MP4 / WebM / MOV / OGG，≤ 50MB），禁传 SVG
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={MEDIA_ACCEPT_ATTR}
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div className="admin-toolbar" style={{ marginBottom: 14 }}>
        <div style={{ display: "inline-flex", gap: 6 }}>
          {(
            [
              { key: "all", label: "全部资源" },
              { key: "image", label: "仅图片" },
              { key: "video", label: "仅视频" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`admin-btn admin-btn-sm${filterType === tab.key ? " admin-btn-primary" : ""}`}
              onClick={() => void loadPage(1, tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="admin-help admin-num" style={{ marginLeft: "auto" }}>
          当前筛选共 {data.total} 项
        </span>
      </div>

      {data.items.length === 0 ? (
        <div className="admin-card">
          <div className="admin-empty">媒体库暂无记录。</div>
        </div>
      ) : (
        <>
          <div className="admin-media-grid">
            {data.items.map((item) => {
              const urlCopied = copiedKey === `url:${item.id}`;
              const mdCopied = copiedKey === `md:${item.id}`;
              const isVideo = isVideoMedia(item);
              return (
                <article key={item.id} className="admin-media-card">
                  <div className="admin-media-thumb">
                    {isVideo ? (
                      <>
                        <video
                          src={item.url}
                          muted
                          playsInline
                          preload="metadata"
                          controls
                        />
                        <span className="admin-media-type-badge">
                          <Film size={11} />
                          <span>视频</span>
                        </span>
                      </>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.url}
                        alt={item.remotePath}
                        loading="lazy"
                      />
                    )}
                  </div>
                  <div className="admin-media-body">
                    <div
                      className="admin-mono"
                      title={item.remotePath}
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        fontWeight: 500,
                      }}
                    >
                      {item.remotePath}
                    </div>
                    <div className="admin-help admin-num">
                      {isVideo
                        ? `${item.mime || "video"} · ${formatBytes(item.sizeBytes)}`
                        : `${item.width}×${item.height} · ${formatBytes(item.sizeBytes)}`}
                    </div>
                    <div className="admin-help admin-num">
                      {item.uploadChannel} · {formatDateTime(item.createdAt)}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        gap: 6,
                        marginTop: 4,
                        alignItems: "center",
                      }}
                    >
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        style={{ flex: 1 }}
                        onClick={() => void copyText(`url:${item.id}`, item.url)}
                      >
                        {urlCopied ? <Check size={12} /> : <Copy size={12} />}
                        <span>{urlCopied ? "已复制" : "直链"}</span>
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        style={{ flex: 1 }}
                        onClick={() =>
                          void copyText(
                            `md:${item.id}`,
                            buildMediaMarkdown(item.url, "", item.mime),
                          )
                        }
                      >
                        {mdCopied ? <Check size={12} /> : <Copy size={12} />}
                        <span>{mdCopied ? "已复制" : "MD"}</span>
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        onClick={() => void onDelete(item)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {data.totalPages > 1 ? (
            <div className="admin-pagination">
              <span>
                共 {data.total} 项 · 第 {data.page} / {data.totalPages} 页
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  disabled={page <= 1}
                  onClick={() => void loadPage(page - 1)}
                >
                  上一页
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  disabled={page >= data.totalPages}
                  onClick={() => void loadPage(page + 1)}
                >
                  下一页
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
