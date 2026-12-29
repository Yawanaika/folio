"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Search,
  UploadCloud,
} from "lucide-react";
import { adminApi, formatBytes, getApiErrorMessage } from "@/lib/admin-api";
import {
  isVideoMedia,
  isVideoMime,
  isVideoUrl,
  MEDIA_ACCEPT_ATTR,
} from "@/lib/media-type";
import type {
  MediaDto,
  PaginatedMediaDto,
} from "@/server/modules/media/contracts";
import { AdminModalDialog } from "./AdminModalDialog";

export interface AdminMediaPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelect: (item: MediaDto, resolvedUrl: string) => void;
  mediaType?: "image" | "all";
  title?: string;
}

function AdminMediaPickerBody({
  onClose,
  onSelect,
  mediaType,
}: {
  onClose: () => void;
  onSelect: (item: MediaDto, resolvedUrl: string) => void;
  mediaType: "image" | "all";
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const [data, setData] = useState<PaginatedMediaDto | null>(null);
  const [page, setPage] = useState(1);
  const [queryInput, setQueryInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPage = useCallback(
    async (targetPage: number, q: string) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      const reqId = ++reqIdRef.current;

      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          size: "18",
          type: mediaType,
        });
        if (q.trim()) params.set("q", q.trim());
        const res = await adminApi.get<PaginatedMediaDto>(
          `/api/admin/media?${params.toString()}`,
          { signal: ac.signal },
        );
        if (reqId !== reqIdRef.current) return;
        setData(res);
        setPage(res.page);
        setActiveQuery(q);
      } catch (err) {
        if (reqId !== reqIdRef.current || ac.signal.aborted) return;
        setError(getApiErrorMessage(err, "加载媒体库失败"));
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [mediaType],
  );

  useEffect(() => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const reqId = ++reqIdRef.current;

    const params = new URLSearchParams({
      page: "1",
      size: "18",
      type: mediaType,
    });
    void adminApi
      .get<PaginatedMediaDto>(`/api/admin/media?${params.toString()}`, {
        signal: ac.signal,
      })
      .then((res) => {
        if (reqId !== reqIdRef.current) return;
        setData(res);
        setPage(res.page);
        setActiveQuery("");
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (reqId !== reqIdRef.current || ac.signal.aborted) return;
        setError(getApiErrorMessage(err, "加载媒体库失败"));
        setLoading(false);
      });

    return () => {
      ac.abort();
      if (abortRef.current === ac) {
        abortRef.current = null;
      }
    };
  }, [mediaType]);

  async function onUploadDirect(file: File) {
    if (uploading) return;
    setUploading(true);
    setError(null);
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
      onSelect(uploaded, resolvedUrl);
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, "上传至图床失败"));
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <div className="admin-picker-toolbar">
        <form
          className="admin-picker-search"
          onSubmit={(e) => {
            e.preventDefault();
            void loadPage(1, queryInput);
          }}
        >
          <input
            type="search"
            className="admin-input"
            aria-label="搜索媒体资源"
            placeholder="按路径、目录或文件名搜索…"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
          />
          <button
            type="submit"
            className="admin-btn admin-btn-sm"
            disabled={loading}
          >
            <Search size={13} />
            <span>搜索</span>
          </button>
        </form>
        <button
          type="button"
          className="admin-btn admin-btn-sm admin-btn-primary"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
        >
          <UploadCloud size={13} />
          <span>{uploading ? "上传中…" : "上传新文件并选用"}</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={mediaType === "image" ? "image/*" : MEDIA_ACCEPT_ATTR}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onUploadDirect(f);
            e.target.value = "";
          }}
        />
      </div>

      {error ? (
        <div role="alert" className="admin-banner admin-banner-error" style={{ marginBottom: 12 }}>
          <span>{error}</span>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="admin-empty">正在加载媒体资源…</div>
      ) : !data || data.items.length === 0 ? (
        <div className="admin-empty">
          {activeQuery ? `未找到匹配「${activeQuery}」的媒体资源。` : "媒体库暂无可用资源。"}
        </div>
      ) : (
        <>
          <div className="admin-picker-grid">
            {data.items.map((item) => {
              const isVideo = isVideoMedia(item);
              const resolvedUrl =
                isVideo && !isVideoUrl(item.url)
                  ? `${item.url}#video`
                  : item.url;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="admin-picker-card"
                  onClick={() => {
                    onSelect(item, resolvedUrl);
                    onClose();
                  }}
                >
                  <div className="admin-picker-thumb">
                    {isVideo ? (
                      <>
                        <video src={item.url} muted playsInline preload="metadata" />
                        <span className="admin-media-type-badge">
                          <Film size={10} />
                          <span>视频</span>
                        </span>
                      </>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.url}
                        alt={item.remotePath}
                        loading="lazy"
                        className={item.isBlurred ? "is-blurred-preview" : undefined}
                      />
                    )}
                    {item.isBlurred ? (
                      <span
                        className="admin-media-blur-badge"
                        title="此资源已开启隐私模糊保护，前台游客将看到模糊图"
                      >
                        模糊保护
                      </span>
                    ) : null}
                    <span className="admin-picker-choose-badge">
                      <Check size={12} />
                      <span>选用</span>
                    </span>
                  </div>
                  <div className="admin-picker-meta">
                    <div className="admin-mono admin-picker-path" title={item.remotePath}>
                      {item.remotePath.split("/").pop() || item.remotePath}
                    </div>
                    <div className="admin-help admin-num">
                      {item.width > 0 && item.height > 0
                        ? `${item.width}×${item.height} · `
                        : ""}
                      {formatBytes(item.sizeBytes)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {data.totalPages > 1 ? (
            <div className="admin-pagination">
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={loading || page <= 1}
                onClick={() => void loadPage(page - 1, activeQuery)}
              >
                <ChevronLeft size={13} />
                <span>上一页</span>
              </button>
              <span className="admin-help admin-num">
                第 {page} / {data.totalPages} 页 · 共 {data.total} 项
              </span>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={loading || page >= data.totalPages}
                onClick={() => void loadPage(page + 1, activeQuery)}
              >
                <span>下一页</span>
                <ChevronRight size={13} />
              </button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}

export function AdminMediaPickerDialog({
  open,
  onClose,
  onSelect,
  mediaType = "image",
  title = "从媒体库选择",
}: AdminMediaPickerDialogProps) {
  return (
    <AdminModalDialog
      open={open}
      title={title}
      subtitle="挑选已上传的图床资源，或直接本地上传并选用"
      size="xl"
      onClose={onClose}
    >
      {open ? (
        <AdminMediaPickerBody
          onClose={onClose}
          onSelect={onSelect}
          mediaType={mediaType}
        />
      ) : null}
    </AdminModalDialog>
  );
}
