"use client";

import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type SubmitEvent,
} from "react";
import {
  ImagePlus,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type {
  BookmarkDto,
  BookmarkMetadataDto,
} from "@/server/modules/bookmarks/contracts";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

function parseValidHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function AdminBookmarkIcon({
  icon,
  title,
  size = 28,
}: {
  icon: string;
  title: string;
  size?: number;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(icon) && failedSrc !== icon;

  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        border: "1px solid var(--border)",
        background: "var(--surface-muted)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        flexShrink: 0,
        fontSize: Math.max(11, Math.round(size * 0.45)),
        fontWeight: 600,
        color: "var(--ink-secondary)",
      }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={icon}
          alt=""
          loading="lazy"
          onError={() => setFailedSrc(icon)}
          style={{
            width: Math.round(size * 0.65),
            height: Math.round(size * 0.65),
            objectFit: "contain",
          }}
        />
      ) : (
        (title.trim().slice(0, 1) || "书").toUpperCase()
      )}
    </span>
  );
}

export function BookmarksAdminClient({
  initialItems,
}: {
  initialItems: BookmarkDto[];
}) {
  const iconRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);
  const lastAutoFetchedUrlRef = useRef("");
  const titleRef = useRef("");
  const iconValueRef = useRef("");
  const autoFilledTitleRef = useRef("");
  const autoFilledIconRef = useRef("");

  const [items, setItems] = useState<BookmarkDto[]>(initialItems);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState("开发工具");
  const [tags, setTags] = useState("");
  const [icon, setIcon] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isFeatured, setIsFeatured] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  function updateTitle(next: string, fromAuto = false) {
    titleRef.current = next;
    autoFilledTitleRef.current = fromAuto ? next : "";
    setTitle(next);
  }

  function updateIcon(next: string, fromAuto = false) {
    iconValueRef.current = next;
    autoFilledIconRef.current = fromAuto ? next : "";
    setIcon(next);
  }

  function resetForm() {
    fetchSeqRef.current += 1;
    setFetchingMeta(false);
    lastAutoFetchedUrlRef.current = "";
    setEditingId(null);
    updateTitle("", false);
    setUrl("");
    setCategory("开发工具");
    setTags("");
    updateIcon("", false);
    setDescription("");
    setSortOrder("0");
    setIsFeatured(false);
    setIsVisible(true);
  }

  function startEdit(item: BookmarkDto) {
    fetchSeqRef.current += 1;
    setFetchingMeta(false);
    setNotice(null);
    setEditingId(item.id);
    setUrl(item.url);
    lastAutoFetchedUrlRef.current = parseValidHttpUrl(item.url) ?? "";
    updateTitle(item.title, false);
    updateIcon(item.icon, false);
    setCategory(item.category);
    setTags(item.tags);
    setDescription(item.description);
    setSortOrder(String(item.sortOrder));
    setIsFeatured(item.isFeatured);
    setIsVisible(item.isVisible);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
    };
  }, []);

  async function refresh() {
    const res = await adminApi.get<{ items: BookmarkDto[] }>(
      "/api/admin/bookmarks",
    );
    if (mountedRef.current) {
      setItems(res.items);
    }
  }

  async function fetchMetadataForUrl(
    targetUrl: string,
    { manual }: { manual: boolean },
  ) {
    const normalized = parseValidHttpUrl(targetUrl);
    if (!normalized) {
      if (manual) {
        setNotice({
          type: "error",
          text: "请先输入有效的 http(s):// 链接地址",
        });
      }
      return;
    }

    const canFillTitleNow =
      !titleRef.current.trim() ||
      titleRef.current === autoFilledTitleRef.current;
    const canFillIconNow =
      !iconValueRef.current.trim() ||
      iconValueRef.current === autoFilledIconRef.current;

    if (!manual && !canFillTitleNow && !canFillIconNow) {
      return;
    }
    if (!manual && lastAutoFetchedUrlRef.current === normalized) {
      return;
    }

    const seq = ++fetchSeqRef.current;
    lastAutoFetchedUrlRef.current = normalized;
    setFetchingMeta(true);
    if (manual) {
      setNotice(null);
    }

    try {
      const meta = await adminApi.post<BookmarkMetadataDto>(
        "/api/admin/bookmarks/metadata",
        { url: normalized },
      );
      if (!mountedRef.current || fetchSeqRef.current !== seq) return;

      const titleIsAutoOrEmpty =
        !titleRef.current.trim() ||
        titleRef.current === autoFilledTitleRef.current;
      const iconIsAutoOrEmpty =
        !iconValueRef.current.trim() ||
        iconValueRef.current === autoFilledIconRef.current;

      let filledTitle = false;
      let filledIcon = false;

      if (titleIsAutoOrEmpty) {
        if (meta.title) {
          updateTitle(meta.title, true);
          filledTitle = true;
        } else if (autoFilledTitleRef.current) {
          updateTitle("", false);
        }
      }

      if (iconIsAutoOrEmpty) {
        if (meta.icon) {
          updateIcon(meta.icon, true);
          filledIcon = true;
        } else if (autoFilledIconRef.current) {
          updateIcon("", false);
        }
      }

      if (manual) {
        if (filledTitle && filledIcon) {
          setNotice({ type: "ok", text: "已自动获取书签名称与图标" });
        } else if (filledTitle) {
          setNotice({ type: "ok", text: "已自动获取书签名称" });
        } else if (filledIcon) {
          setNotice({ type: "ok", text: "已自动获取书签图标" });
        } else if (meta.fetched) {
          setNotice({
            type: "ok",
            text: "名称和图标均为手动填写，未覆盖；清空后可重新自动获取",
          });
        } else {
          setNotice({
            type: "error",
            text: "未能从目标页面自动获取名称或图标，留空提交将默认使用域名作为名称",
          });
        }
      }
    } catch (err) {
      if (!mountedRef.current || fetchSeqRef.current !== seq) return;
      lastAutoFetchedUrlRef.current = "";
      if (manual) {
        setNotice({
          type: "error",
          text: getApiErrorMessage(err, "自动获取站点信息失败"),
        });
      }
    } finally {
      if (mountedRef.current && fetchSeqRef.current === seq) {
        setFetchingMeta(false);
      }
    }
  }

  function onUrlPaste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text");
    const el = e.currentTarget;
    const replacesAll =
      el.value.trim() === "" ||
      (el.selectionStart === 0 && el.selectionEnd === el.value.length);
    if (!replacesAll) return;

    const normalized = parseValidHttpUrl(pasted);
    if (normalized) {
      void fetchMetadataForUrl(normalized, { manual: false });
    }
  }

  async function onUploadIcon(file: File) {
    setUploading(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      if (!mountedRef.current) return;
      updateIcon(uploaded.url, false);
      setNotice({ type: "ok", text: "图标已上传至自建图床" });
    } catch (err) {
      if (!mountedRef.current) return;
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "上传失败"),
      });
    } finally {
      if (mountedRef.current) {
        setUploading(false);
      }
    }
  }

  async function onSubmit(e: SubmitEvent) {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    fetchSeqRef.current += 1;
    setFetchingMeta(false);

    const payload = {
      title,
      url,
      category: category.trim() || "常用",
      tags,
      icon,
      description,
      sortOrder: Number(sortOrder) || 0,
      isFeatured,
      isVisible,
    };

    try {
      if (editingId !== null) {
        const updated = await adminApi.patch<BookmarkDto>(
          `/api/admin/bookmarks/${editingId}`,
          payload,
        );
        if (!mountedRef.current) return;
        resetForm();
        await refresh();
        if (!mountedRef.current) return;
        setNotice({
          type: "ok",
          text: `已更新书签「${updated.title}」并同步至全局搜索索引`,
        });
      } else {
        const created = await adminApi.post<BookmarkDto>(
          "/api/admin/bookmarks",
          payload,
        );
        if (!mountedRef.current) return;
        resetForm();
        await refresh();
        if (!mountedRef.current) return;
        setNotice({
          type: "ok",
          text: `已添加书签「${created.title}」并同步至全局搜索索引`,
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setNotice({
        type: "error",
        text: getApiErrorMessage(
          err,
          editingId !== null ? "更新书签失败" : "添加书签失败",
        ),
      });
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  }

  async function onToggleFeatured(item: BookmarkDto) {
    setNotice(null);
    try {
      const next = !item.isFeatured;
      await adminApi.patch(`/api/admin/bookmarks/${item.id}`, {
        isFeatured: next,
      });
      if (mountedRef.current && editingId === item.id) {
        setIsFeatured(next);
      }
      await refresh();
    } catch (err) {
      if (!mountedRef.current) return;
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新失败"),
      });
    }
  }

  async function onToggleVisible(item: BookmarkDto) {
    setNotice(null);
    try {
      const next = !item.isVisible;
      await adminApi.patch(`/api/admin/bookmarks/${item.id}`, {
        isVisible: next,
      });
      if (mountedRef.current && editingId === item.id) {
        setIsVisible(next);
      }
      await refresh();
    } catch (err) {
      if (!mountedRef.current) return;
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新失败"),
      });
    }
  }

  async function onDelete(item: BookmarkDto) {
    if (!window.confirm(`确认删除书签「${item.title}」？`)) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/bookmarks/${item.id}`);
      if (!mountedRef.current) return;
      if (editingId === item.id) {
        resetForm();
      }
      await refresh();
      if (!mountedRef.current) return;
      setNotice({ type: "ok", text: `已删除书签「${item.title}」` });
    } catch (err) {
      if (!mountedRef.current) return;
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除失败"),
      });
    }
  }

  const hasValidUrl = parseValidHttpUrl(url) !== null;

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">书签收藏</h1>
          <p className="admin-subtitle">
            维护前台「书签」页面的分类链接收藏，公开书签会自动加入全局搜索索引
          </p>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">
          <span>
            {editingId !== null ? `编辑书签 #${editingId}` : "新增书签"}
          </span>
          {editingId !== null ? (
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={resetForm}
            >
              <X size={12} />
              <span>取消编辑</span>
            </button>
          ) : null}
        </h2>
        <form onSubmit={onSubmit} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">链接地址</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="admin-input admin-mono"
                required
                placeholder="https://..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onBlur={() => void fetchMetadataForUrl(url, { manual: false })}
                onPaste={onUrlPaste}
              />
              <button
                type="button"
                className="admin-btn admin-nowrap"
                disabled={fetchingMeta || !hasValidUrl}
                onClick={() => void fetchMetadataForUrl(url, { manual: true })}
                title="自动获取未手动填写的名称与图标"
              >
                <Sparkles size={14} />
                <span>{fetchingMeta ? "获取中…" : "自动获取"}</span>
              </button>
            </div>
          </div>
          <div className="admin-field">
            <label className="admin-label">书签名称（留空自动获取）</label>
            <input
              className="admin-input"
              placeholder="留空将自动获取网页标题"
              value={title}
              onChange={(e) => updateTitle(e.target.value, false)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">分类</label>
            <input
              className="admin-input"
              placeholder="如：开发工具 / 设计灵感 / 常用文档"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">标签（逗号分隔，可选）</label>
            <input
              className="admin-input"
              placeholder="如：SQLite, 性能, 工具"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">图标 URL（留空自动获取）</label>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {icon.trim() ? (
                <AdminBookmarkIcon
                  icon={icon.trim()}
                  title={title || url}
                  size={34}
                />
              ) : null}
              <input
                className="admin-input admin-mono"
                placeholder="留空将自动获取网站图标"
                value={icon}
                onChange={(e) => updateIcon(e.target.value, false)}
              />
              <button
                type="button"
                className="admin-btn admin-nowrap"
                disabled={uploading}
                onClick={() => iconRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploading ? "上传中…" : "上传"}</span>
              </button>
              <input
                ref={iconRef}
                type="file"
                accept={IMAGE_ACCEPT_ATTR}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadIcon(f);
                  e.target.value = "";
                }}
              />
            </div>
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
            <label className="admin-label">简介 / 推荐理由</label>
            <input
              className="admin-input"
              placeholder="一句话说明这个网站值得收藏的原因…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div
            className="admin-form-span-2"
            style={{ display: "flex", flexWrap: "wrap", gap: 18 }}
          >
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
              />
              <span>设为精选书签（优先置顶展示）</span>
            </label>
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={isVisible}
                onChange={(e) => setIsVisible(e.target.checked)}
              />
              <span>在前台公开显示</span>
            </label>
          </div>
          <div
            className="admin-form-span-2"
            style={{ display: "flex", gap: 8, alignItems: "center" }}
          >
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={busy}
            >
              {editingId !== null ? <Save size={14} /> : <Plus size={14} />}
              <span>
                {busy
                  ? editingId !== null
                    ? "保存中…"
                    : "添加中…"
                  : editingId !== null
                    ? "保存修改"
                    : "添加书签"}
              </span>
            </button>
            {editingId !== null ? (
              <button
                type="button"
                className="admin-btn"
                disabled={busy}
                onClick={resetForm}
              >
                <X size={14} />
                <span>取消编辑</span>
              </button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">书签列表 ({items.length})</h2>
        {items.length === 0 ? (
          <div className="admin-empty">暂无书签。</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>标题 / 网址</th>
                  <th>分类</th>
                  <th>精选</th>
                  <th>状态</th>
                  <th>排序</th>
                  <th style={{ textAlign: "right" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 10,
                        }}
                      >
                        <AdminBookmarkIcon
                          icon={item.icon}
                          title={item.title}
                          size={28}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <span>{item.title}</span>
                            {editingId === item.id ? (
                              <span className="admin-badge admin-badge-ok">
                                编辑中
                              </span>
                            ) : null}
                          </div>
                          <div
                            className="admin-mono"
                            style={{ fontSize: 11, color: "var(--ink-muted)" }}
                          >
                            {item.url}
                          </div>
                          {item.description ? (
                            <div className="admin-help">{item.description}</div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="admin-nowrap">{item.category}</td>
                    <td>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        onClick={() => void onToggleFeatured(item)}
                        aria-label="切换精选"
                      >
                        <Star
                          size={14}
                          fill={item.isFeatured ? "currentColor" : "none"}
                        />
                      </button>
                    </td>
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
                          {item.isVisible ? "公开" : "隐藏"}
                        </span>
                      </button>
                    </td>
                    <td className="admin-num">{item.sortOrder}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => startEdit(item)}
                        >
                          <Pencil size={12} />
                          <span>编辑</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          onClick={() => void onDelete(item)}
                          aria-label={`删除书签 ${item.title}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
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
