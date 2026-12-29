"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type DragEvent, type SubmitEvent } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Film,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  ZoomIn,
} from "lucide-react";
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
import type {
  MediaBatchResult,
  MediaDto,
  MediaSyncResult,
  PaginatedMediaDto,
} from "@/server/modules/media";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { MediaLightboxDialog } from "./MediaLightboxDialog";

interface MediaClientProps {
  initialData: PaginatedMediaDto;
  imagebed: ImagebedSettingsView;
}

type MediaFilterKey = "all" | "image" | "video" | "blurred" | "orphans";

export function MediaClient({ initialData, imagebed }: MediaClientProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [data, setData] = useState<PaginatedMediaDto>(initialData);
  const [page, setPage] = useState(1);
  const [filterKey, setFilterKey] = useState<MediaFilterKey>("all");
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");

  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadAsBlurred, setUploadAsBlurred] = useState(imagebed.defaultBlur);
  const [deleteRemote, setDeleteRemote] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminNotice>(null);

  // Sync panel state
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [syncFolder, setSyncFolder] = useState("");
  const [syncPruneMissing, setSyncPruneMissing] = useState(false);
  const [syncDefaultBlur, setSyncDefaultBlur] = useState(imagebed.defaultBlur);
  const [syncing, setSyncing] = useState(false);

  // Per-item & batch state
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);

  const imageItems = data.items.filter((item) => !isVideoMedia(item));
  const previewIndex =
    previewId === null
      ? -1
      : imageItems.findIndex((item) => item.id === previewId);
  const previewItem = previewIndex >= 0 ? imageItems[previewIndex] ?? null : null;

  const pageReqIdRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canSyncRemote =
    imagebed.enabled &&
    imagebed.secretConfigured &&
    imagebed.authMode === "token";

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function loadPage(
    targetPage: number,
    nextFilter: MediaFilterKey = filterKey,
    nextQuery: string = activeQuery,
  ) {
    const reqId = ++pageReqIdRef.current;
    if (nextFilter === "orphans") {
      try {
        const res = await adminApi.get<{ total: number; items: MediaDto[] }>(
          "/api/admin/media/orphans",
        );
        if (reqId === pageReqIdRef.current) {
          const keyword = nextQuery.trim().toLowerCase();
          const filtered = keyword
            ? res.items.filter(
                (item) =>
                  item.remotePath.toLowerCase().includes(keyword) ||
                  item.uploadFolder.toLowerCase().includes(keyword),
              )
            : res.items;
          setData({
            items: filtered,
            total: filtered.length,
            page: 1,
            size: Math.max(24, filtered.length),
            totalPages: 1,
          });
          setPage(1);
          setFilterKey("orphans");
          setActiveQuery(nextQuery);
          setSelectedIds(new Set());
          setPreviewId(null);
        }
      } catch (err) {
        if (reqId === pageReqIdRef.current) {
          setNotice({
            type: "error",
            text: getApiErrorMessage(err, "检测未引用媒体失败"),
          });
        }
      }
      return;
    }

    const qs = new URLSearchParams({
      page: String(targetPage),
      size: "24",
    });
    if (nextFilter === "image" || nextFilter === "video") {
      qs.set("type", nextFilter);
    } else if (nextFilter === "blurred") {
      qs.set("type", "image");
      qs.set("blurred", "blurred");
    }
    if (nextQuery.trim()) {
      qs.set("q", nextQuery.trim());
    }

    try {
      const res = await adminApi.get<PaginatedMediaDto>(
        `/api/admin/media?${qs.toString()}`,
      );
      if (reqId === pageReqIdRef.current) {
        setData(res);
        setPage(targetPage);
        setFilterKey(nextFilter);
        setActiveQuery(nextQuery);
        setSelectedIds(new Set());
        setPreviewId(null);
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
    if (uploading) return;
    const list = Array.from(files).filter((f) => f.size > 0);
    if (list.length === 0) return;

    setUploading(true);
    setNotice(null);
    let successCount = 0;
    try {
      for (const file of list) {
        await adminApi.upload<MediaDto>("/api/admin/media/upload", file, {
          isBlurred: uploadAsBlurred ? "1" : "0",
        });
        successCount++;
      }
      await loadPage(1);
      setNotice({
        type: "ok",
        text: uploadAsBlurred
          ? `成功上传 ${successCount} 个媒体文件（图片已开启隐私模糊保护）`
          : `成功上传 ${successCount} 个媒体文件至自建图床`,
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

  async function onSyncRemote() {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await adminApi.post<MediaSyncResult>("/api/admin/media/sync", {
        folder: syncFolder.trim(),
        pruneMissing: syncPruneMissing,
        defaultBlur: syncDefaultBlur,
      });
      await loadPage(1);
      const extras: string[] = [];
      if (res.skipped > 0) extras.push(`跳过非媒体 ${res.skipped} 项`);
      if (res.pruned > 0) extras.push(`清理已删除台账 ${res.pruned} 项`);
      setNotice({
        type: "ok",
        text: `图床同步完成：扫描 ${res.scanned} 项，新增 ${res.inserted} 项，更新 ${res.updated} 项${extras.length ? `（${extras.join("，")}）` : ""}`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(
          err,
          "同步图床资源失败，请检查图床 Token 是否具备 list 权限",
        ),
      });
    } finally {
      setSyncing(false);
    }
  }

  async function onToggleBlur(item: MediaDto) {
    if (togglingId === item.id) return;
    setTogglingId(item.id);
    setNotice(null);
    const nextBlur = !item.isBlurred;
    try {
      const updated = await adminApi.patch<MediaDto>(
        `/api/admin/media/${item.id}`,
        { isBlurred: nextBlur },
      );
      setData((prev) => ({
        ...prev,
        items: prev.items.map((row) => (row.id === updated.id ? updated : row)),
      }));
      setNotice({
        type: "ok",
        text: nextBlur
          ? "已开启模糊保护：未登录访客无法查看原图，已登录用户需手动点击去除模糊"
          : "已关闭模糊保护，恢复公开直显",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "切换模糊保护状态失败"),
      });
    } finally {
      setTogglingId(null);
    }
  }

  async function onBatchAction(action: "blur" | "unblur" | "delete") {
    const ids = Array.from(selectedIds).slice(0, 200);
    if (ids.length === 0 || batchBusy) return;

    if (action === "delete") {
      const msg = deleteRemote
        ? `确认批量删除选中的 ${ids.length} 项媒体记录，并同步删除图床远端文件？`
        : `确认仅批量删除选中的 ${ids.length} 项本地台账记录（保留图床远端文件）？`;
      if (!window.confirm(msg)) return;
    }

    setBatchBusy(true);
    setNotice(null);
    try {
      const res = await adminApi.post<MediaBatchResult>(
        "/api/admin/media/batch",
        {
          ids,
          action,
          deleteRemote: action === "delete" ? deleteRemote : false,
        },
      );
      const nextPage =
        action === "delete" && res.affected >= data.items.length && page > 1
          ? page - 1
          : page;
      setPage(nextPage);
      await loadPage(nextPage);
      if (action === "blur") {
        setNotice({
          type: "ok",
          text: `已为 ${res.affected} 张图片开启模糊保护${res.skipped > 0 ? `（跳过 ${res.skipped} 项非图片）` : ""}`,
        });
      } else if (action === "unblur") {
        setNotice({
          type: "ok",
          text: `已为 ${res.affected} 项取消模糊保护`,
        });
      } else {
        setNotice({
          type: "ok",
          text: `已删除 ${res.affected} 项本地记录${res.remoteDeleted > 0 ? `，同步清理远端 ${res.remoteDeleted} 项` : ""}`,
        });
      }
    } catch (err) {
      const msg = getApiErrorMessage(err, "批量操作失败");
      if (
        action === "delete" &&
        msg.includes("引用") &&
        window.confirm(`${msg}\n\n是否忽略引用警告并强制删除？`)
      ) {
        try {
          const res = await adminApi.post<MediaBatchResult>(
            "/api/admin/media/batch",
            {
              ids,
              action: "delete",
              deleteRemote,
              force: true,
            },
          );
          const nextPage =
            res.affected >= data.items.length && page > 1 ? page - 1 : page;
          setPage(nextPage);
          await loadPage(nextPage);
          setNotice({
            type: "ok",
            text: `已强制删除 ${res.affected} 项记录${res.remoteDeleted > 0 ? `，同步清理远端 ${res.remoteDeleted} 项` : ""}`,
          });
          return;
        } catch (forceErr) {
          setNotice({
            type: "error",
            text: getApiErrorMessage(forceErr, "强制批量删除失败"),
          });
          return;
        }
      }
      setNotice({
        type: "error",
        text: msg,
      });
    } finally {
      setBatchBusy(false);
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
      const nextPage = data.items.length <= 1 && page > 1 ? page - 1 : page;
      setPage(nextPage);
      await loadPage(nextPage);
      setNotice({
        type: "ok",
        text: res.remoteDeleted
          ? "已删除本地记录与图床远端文件"
          : "已删除本地媒体记录",
      });
    } catch (err) {
      const msg = getApiErrorMessage(err, "删除失败");
      if (
        msg.includes("引用") &&
        window.confirm(`${msg}\n\n确认忽略引用并强制删除？`)
      ) {
        try {
          const suffix = deleteRemote ? "?deleteRemote=1&force=1" : "?force=1";
          const res = await adminApi.delete<{ id: number; remoteDeleted: boolean }>(
            `/api/admin/media/${item.id}${suffix}`,
          );
          const nextPage = data.items.length <= 1 && page > 1 ? page - 1 : page;
          setPage(nextPage);
          await loadPage(nextPage);
          setNotice({
            type: "ok",
            text: res.remoteDeleted
              ? "已强制删除本地记录与图床远端文件"
              : "已强制删除本地媒体记录",
          });
          return;
        } catch (forceErr) {
          setNotice({
            type: "error",
            text: getApiErrorMessage(forceErr, "强制删除失败"),
          });
          return;
        }
      }
      setNotice({
        type: "error",
        text: msg,
      });
    }
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllOnPage() {
    const batchable = data.items.slice(0, 200);
    if (
      batchable.length > 0 &&
      batchable.every((item) => selectedIds.has(item.id))
    ) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(batchable.map((item) => item.id)));
    }
  }

  function onSearchSubmit(e: SubmitEvent) {
    e.preventDefault();
    void loadPage(1, filterKey, searchInput.trim());
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">媒体库 / 资源库</h1>
          <p className="admin-subtitle">
            上传或同步自建 CloudFlare-ImgBed 资源，支持按单张图片开启隐私模糊保护（未登录不可看，已登录需手动点击查看）
          </p>
        </div>
        <div className="admin-actions" style={{ gap: 10 }}>
          <button
            type="button"
            className={`admin-btn admin-btn-sm${syncPanelOpen ? " admin-btn-primary" : ""}`}
            onClick={() => setSyncPanelOpen((v) => !v)}
            disabled={!canSyncRemote}
            title={
              canSyncRemote
                ? "使用图床 API Token 同步远端已有文件到本地资源库"
                : "需要启用图床并使用 API Token 模式"
            }
          >
            <RefreshCw size={13} />
            <span>同步图床资源</span>
          </button>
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
          <span>请先完成自建 CloudFlare-ImgBed 图床配置，再执行图片上传或远端资源同步。</span>
          <Link href="/admin/settings" className="admin-btn admin-btn-sm">
            去配置图床
          </Link>
        </div>
      ) : imagebed.authMode !== "token" ? (
        <div className="admin-banner admin-banner-warn">
          <span>
            当前图床鉴权模式为 <code>authCode</code>，仅支持上传。如需同步远端已有资源或远端删除，请切换为具备 list / delete 权限的 API Token。
          </span>
          <Link href="/admin/settings" className="admin-btn admin-btn-sm">
            去切换 Token
          </Link>
        </div>
      ) : null}

      <AdminNoticeBanner notice={notice} />

      {syncPanelOpen && canSyncRemote ? (
        <section className="admin-media-sync-panel">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div>
              <strong style={{ fontSize: 14 }}>从 CloudFlare-ImgBed 同步已有资源</strong>
              <div className="admin-help" style={{ marginTop: 2 }}>
                通过服务端解密后的 API Token 调用图床 <code>/api/manage/list</code>，拉取已有图片与视频入库；本地已设置的模糊标记会自动保留。
              </div>
            </div>
          </div>

          <div className="admin-media-sync-row">
            <div className="admin-field" style={{ flex: "1 1 220px", margin: 0 }}>
              <label className="admin-label">目录前缀（可选，留空同步全部目录）</label>
              <input
                className="admin-input admin-mono"
                placeholder={imagebed.uploadFolder ? `例如：${imagebed.uploadFolder}（留空=全部）` : "留空同步图床全部目录"}
                value={syncFolder}
                onChange={(e) => setSyncFolder(e.target.value)}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingBottom: 4 }}>
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={syncDefaultBlur}
                  onChange={(e) => setSyncDefaultBlur(e.target.checked)}
                />
                <span>新同步的图片默认开启模糊保护</span>
              </label>
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={syncPruneMissing}
                  onChange={(e) => setSyncPruneMissing(e.target.checked)}
                />
                <span>清理远端已不存在的本地台账记录</span>
              </label>
            </div>

            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={syncing}
              onClick={() => void onSyncRemote()}
            >
              <RefreshCw size={14} />
              <span>{syncing ? "正在同步…" : "立即开始同步"}</span>
            </button>
          </div>
        </section>
      ) : null}

      <div
        role="button"
        tabIndex={0}
        aria-label="点击或拖拽上传图片或视频至图床"
        className={`admin-dropzone${dragging ? " dragging" : ""}`}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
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
        <div
          style={{ marginTop: 10, display: "inline-flex" }}
          onClick={(e) => e.stopPropagation()}
        >
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={uploadAsBlurred}
              onChange={(e) => setUploadAsBlurred(e.target.checked)}
            />
            <span>本次上传的图片默认开启隐私模糊保护</span>
          </label>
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

      <div className="admin-toolbar" style={{ marginBottom: 14, gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {(
            [
              { key: "all", label: "全部资源" },
              { key: "image", label: "仅图片" },
              { key: "video", label: "仅视频" },
              { key: "blurred", label: "已模糊保护" },
              { key: "orphans", label: "未引用孤儿" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`admin-btn admin-btn-sm${filterKey === tab.key ? " admin-btn-primary" : ""}`}
              onClick={() => {
                void loadPage(1, tab.key, activeQuery);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={onSearchSubmit}
          style={{ display: "inline-flex", gap: 6, alignItems: "center" }}
        >
          <input
            className="admin-input"
            aria-label="搜索媒体路径或目录"
            style={{ width: 200, padding: "5px 10px", fontSize: 12 }}
            placeholder="搜索路径或目录…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <button type="submit" className="admin-btn admin-btn-sm">
            <Search size={12} />
            <span>搜索</span>
          </button>
          {activeQuery ? (
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={() => {
                setSearchInput("");
                void loadPage(1, filterKey, "");
              }}
            >
              清除
            </button>
          ) : null}
        </form>

        <div style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 10 }}>
          {data.items.length > 0 ? (
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={toggleSelectAllOnPage}
            >
              {data.items.slice(0, 200).every((item) => selectedIds.has(item.id))
                ? "取消全选"
                : data.items.length > 200
                  ? "全选前 200 项"
                  : "全选本页"}
            </button>
          ) : null}
          <span className="admin-help admin-num">
            当前筛选共 {data.total} 项
          </span>
        </div>
      </div>

      {selectedIds.size > 0 ? (
        <div className="admin-media-batch-bar">
          <span>
            已选中 <strong>{selectedIds.size}</strong> 项
          </span>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={batchBusy}
            onClick={() => void onBatchAction("blur")}
          >
            <EyeOff size={12} />
            <span>批量开启模糊</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={batchBusy}
            onClick={() => void onBatchAction("unblur")}
          >
            <Eye size={12} />
            <span>批量取消模糊</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-danger"
            disabled={batchBusy}
            onClick={() => void onBatchAction("delete")}
          >
            <Trash2 size={12} />
            <span>批量删除</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            style={{ marginLeft: "auto" }}
            onClick={() => setSelectedIds(new Set())}
          >
            取消选择
          </button>
        </div>
      ) : null}

      {data.items.length === 0 ? (
        <div className="admin-card">
          <div className="admin-empty">
            {activeQuery || filterKey !== "all"
              ? "当前筛选条件下暂无媒体记录。"
              : "媒体库暂无记录，可上传文件或点击上方「同步图床资源」导入已有文件。"}
          </div>
        </div>
      ) : (
        <>
          <div className="admin-media-grid">
            {data.items.map((item) => {
              const urlCopied = copiedKey === `url:${item.id}`;
              const mdCopied = copiedKey === `md:${item.id}`;
              const isVideo = isVideoMedia(item);
              const isSelected = selectedIds.has(item.id);
              const dimensionText =
                item.width > 0 && item.height > 0
                  ? `${item.width}×${item.height}`
                  : item.mime || (isVideo ? "video" : "image");

              return (
                <article
                  key={item.id}
                  className={`admin-media-card${isSelected ? " is-selected" : ""}`}
                >
                  <div className="admin-media-thumb">
                    <label
                      className="admin-media-select-box"
                      title="选中用于批量操作"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(item.id)}
                      />
                    </label>

                    {item.isBlurred ? (
                      <span className="admin-media-blur-badge">
                        <EyeOff size={11} />
                        <span>模糊保护</span>
                      </span>
                    ) : null}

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
                      <button
                        type="button"
                        className="admin-media-thumb-btn"
                        onClick={() => setPreviewId(item.id)}
                        aria-label={`放大查看图片 ${item.remotePath}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.url}
                          alt={item.remotePath}
                          loading="lazy"
                          className={item.isBlurred ? "is-blurred-preview" : undefined}
                        />
                        <span className="admin-media-zoom-hint" aria-hidden="true">
                          <ZoomIn size={12} />
                          <span>放大</span>
                        </span>
                      </button>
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
                      {`${dimensionText} · ${formatBytes(item.sizeBytes)}`}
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
                        flexWrap: "wrap",
                      }}
                    >
                      {!isVideo ? (
                        <button
                          type="button"
                          className={`admin-btn admin-btn-sm${item.isBlurred ? " admin-media-btn-blur-active" : ""}`}
                          disabled={togglingId === item.id}
                          onClick={() => void onToggleBlur(item)}
                          title={
                            item.isBlurred
                              ? "点击关闭隐私模糊保护"
                              : "点击开启隐私模糊保护（未登录不可看，已登录需点击查看）"
                          }
                        >
                          {item.isBlurred ? <EyeOff size={12} /> : <Eye size={12} />}
                          <span>{item.isBlurred ? "已模糊" : "模糊"}</span>
                        </button>
                      ) : null}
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
                        aria-label={`删除媒体 ${item.remotePath}`}
                        title="删除媒体"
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

      <MediaLightboxDialog
        item={previewItem}
        index={previewIndex >= 0 ? previewIndex : 0}
        total={imageItems.length}
        togglingId={togglingId}
        copiedKey={copiedKey}
        onClose={() => setPreviewId(null)}
        onPrev={() => {
          if (imageItems.length <= 1 || previewIndex < 0) return;
          const prevItem =
            imageItems[(previewIndex - 1 + imageItems.length) % imageItems.length];
          if (prevItem) setPreviewId(prevItem.id);
        }}
        onNext={() => {
          if (imageItems.length <= 1 || previewIndex < 0) return;
          const nextItem = imageItems[(previewIndex + 1) % imageItems.length];
          if (nextItem) setPreviewId(nextItem.id);
        }}
        onToggleBlur={(item) => {
          void onToggleBlur(item);
        }}
        onCopyUrl={(item) => {
          void copyText(`url:${item.id}`, item.url);
        }}
        onCopyMarkdown={(item) => {
          void copyText(
            `md:${item.id}`,
            buildMediaMarkdown(item.url, "", item.mime),
          );
        }}
      />
    </div>
  );
}
