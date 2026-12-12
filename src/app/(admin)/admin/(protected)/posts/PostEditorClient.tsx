"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from "react";
import {
  ArrowLeft,
  Columns2,
  Eye,
  Film,
  History,
  ImagePlus,
  Link2,
  PenLine,
  RotateCcw,
  Save,
  X,
} from "lucide-react";
import {
  adminApi,
  formatDateTime,
  getApiErrorMessage,
  toSlugCandidate,
} from "@/lib/admin-api";
import {
  buildMediaMarkdown,
  IMAGE_ACCEPT_ATTR,
  isVideoMime,
  VIDEO_ACCEPT_ATTR,
} from "@/lib/media-type";
import type { PostKind, PostMaturity, PostStatus } from "@/server/db/schema";
import type { MediaDto } from "@/server/modules/media";
import type {
  PostDetailDto,
  PostDraftDto,
  PostRevisionDto,
  PostSnapshot,
} from "@/server/modules/posts";
import type { CategoryDto } from "@/server/modules/taxonomy";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

interface PostEditorClientProps {
  mode: "create" | "edit";
  initialPost?: PostDetailDto;
  initialDraft?: PostDraftDto | null;
  categories: CategoryDto[];
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(value: string): string | null {
  if (!value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function PostEditorClient({
  mode,
  initialPost,
  initialDraft,
  categories,
}: PostEditorClientProps) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState(initialPost?.title ?? "");
  const [slug, setSlug] = useState(initialPost?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(mode === "edit");
  const [kind, setKind] = useState<PostKind>(initialPost?.kind ?? "post");
  const [maturity, setMaturity] = useState<PostMaturity | "">(
    initialPost?.maturity ?? "",
  );
  const [status, setStatus] = useState<PostStatus>(
    initialPost?.status ?? "draft",
  );
  const [categoryId, setCategoryId] = useState<string>(
    initialPost?.category ? String(initialPost.category.id) : "",
  );
  const [tagsText, setTagsText] = useState(
    initialPost?.tags.map((t) => t.name).join(", ") ?? "",
  );
  const [summary, setSummary] = useState(initialPost?.summary ?? "");
  const [cover, setCover] = useState(initialPost?.cover ?? "");
  const [content, setContent] = useState(initialPost?.content ?? "");
  const [isPinned, setIsPinned] = useState(initialPost?.isPinned ?? false);
  const [scheduledAt, setScheduledAt] = useState(
    toDatetimeLocalValue(initialPost?.scheduledAt),
  );

  const [viewMode, setViewMode] = useState<"split" | "write" | "preview">(
    "split",
  );
  const [previewHtml, setPreviewHtml] = useState("");
  const [metrics, setMetrics] = useState({
    wordCount: initialPost?.wordCount ?? 0,
    readingTime: initialPost?.readingTime ?? 0,
  });

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [draftState, setDraftState] = useState<string>("");
  const [pendingDraft, setPendingDraft] = useState<PostDraftDto | null>(
    initialDraft ?? null,
  );
  const [notice, setNotice] = useState<AdminNotice>(null);
  const savingRef = useRef(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveSeqRef = useRef(0);
  const lastCleanSnapshotRef = useRef<string | null>(null);

  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisions, setRevisions] = useState<PostRevisionDto[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);

  const parsedTags = useCallback(
    () =>
      tagsText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
    [tagsText],
  );

  const buildSnapshot = useCallback((): PostSnapshot => {
    return {
      kind,
      maturity: maturity === "" ? null : maturity,
      title: title.trim() || "Untitled",
      slug: slug.trim() || "untitled",
      summary,
      content,
      cover,
      categoryId: categoryId ? Number(categoryId) : null,
      tags: parsedTags(),
      status,
      isPinned,
      publishedAt: initialPost?.publishedAt ?? null,
      scheduledAt:
        status === "scheduled" ? fromDatetimeLocalValue(scheduledAt) : null,
    };
  }, [
    categoryId,
    content,
    cover,
    initialPost?.publishedAt,
    isPinned,
    kind,
    maturity,
    parsedTags,
    scheduledAt,
    slug,
    status,
    summary,
    title,
  ]);

  // Debounced server-side safe Markdown preview
  useEffect(() => {
    if (viewMode === "write") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await adminApi.post<{
          html: string;
          wordCount: number;
          readingTime: number;
        }>("/api/admin/markdown/preview", { markdown: content });
        if (!cancelled) {
          setPreviewHtml(res.html);
          setMetrics({ wordCount: res.wordCount, readingTime: res.readingTime });
        }
      } catch {
        // Ignore transient preview errors while typing.
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [content, viewMode]);

  // Debounced silent autosave draft for existing posts
  const postId = initialPost?.id ?? null;
  useEffect(() => {
    if (mode !== "edit" || !postId) return;
    const snapshot = buildSnapshot();
    const serialized = JSON.stringify(snapshot);
    if (lastCleanSnapshotRef.current === null) {
      lastCleanSnapshotRef.current = serialized;
      return;
    }
    if (pendingDraft) return;
    if (serialized === lastCleanSnapshotRef.current) return;
    if (!title.trim() || !slug.trim()) return;

    const seq = ++autosaveSeqRef.current;
    const timer = setTimeout(async () => {
      if (savingRef.current || seq !== autosaveSeqRef.current) return;
      try {
        setDraftState("自动保存草稿中…");
        await adminApi.put(`/api/admin/posts/${postId}/draft`, snapshot);
        if (seq === autosaveSeqRef.current && !savingRef.current) {
          setDraftState(`草稿已暂存 ${formatDateTime(new Date().toISOString())}`);
        }
      } catch {
        if (seq === autosaveSeqRef.current) {
          setDraftState("");
        }
      }
    }, 2500);
    autosaveTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (autosaveTimerRef.current === timer) {
        autosaveTimerRef.current = null;
      }
    };
  }, [buildSnapshot, mode, pendingDraft, postId, slug, title]);

  const handleSave = useCallback(async () => {
    if (savingRef.current) return;
    setNotice(null);
    if (!title.trim()) {
      setNotice({ type: "error", text: "请填写标题" });
      return;
    }
    if (!slug.trim()) {
      setNotice({ type: "error", text: "请填写 Slug" });
      return;
    }
    if (status === "scheduled" && !scheduledAt) {
      setNotice({ type: "error", text: "定时发布状态请先选择发布时间" });
      return;
    }

    savingRef.current = true;
    autosaveSeqRef.current++;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    setSaving(true);
    try {
      const payload = {
        kind,
        maturity: maturity === "" ? null : maturity,
        title: title.trim(),
        slug: slug.trim(),
        summary,
        content,
        cover,
        categoryId: categoryId ? Number(categoryId) : null,
        tags: parsedTags(),
        status,
        isPinned,
        scheduledAt:
          status === "scheduled" ? fromDatetimeLocalValue(scheduledAt) : null,
      };

      if (mode === "create") {
        const created = await adminApi.post<PostDetailDto>(
          "/api/admin/posts",
          payload,
        );
        router.replace(`/admin/posts/${created.id}`);
        router.refresh();
      } else if (initialPost) {
        const updated = await adminApi.patch<PostDetailDto>(
          `/api/admin/posts/${initialPost.id}`,
          payload,
        );
        lastCleanSnapshotRef.current = JSON.stringify({
          ...payload,
          title: payload.title || "Untitled",
          slug: payload.slug || "untitled",
          publishedAt: updated.publishedAt,
        });
        setPendingDraft(null);
        setDraftState("");
        setNotice({ type: "ok", text: "已保存并生成新版本快照" });
        router.refresh();
      }
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存失败"),
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [
    categoryId,
    content,
    cover,
    initialPost,
    isPinned,
    kind,
    maturity,
    mode,
    parsedTags,
    router,
    scheduledAt,
    slug,
    status,
    summary,
    title,
  ]);

  // Cmd/Ctrl + S shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  function insertAtCursor(snippet: string) {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}\n${snippet}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    setContent((prev) => prev.slice(0, start) + snippet + prev.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function uploadMediaToEditor(file: File) {
    setUploading(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      const alt = file.name.replace(/\.[^.]+$/, "");
      const isVideo = isVideoMime(uploaded.mime);
      insertAtCursor(buildMediaMarkdown(uploaded.url, alt, uploaded.mime));
      setNotice({
        type: "ok",
        text: isVideo
          ? "视频已上传至自建图床并插入正文"
          : "图片已上传至自建图床并插入正文",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "媒体上传失败"),
      });
    } finally {
      setUploading(false);
    }
  }

  async function uploadCoverImage(file: File) {
    setUploading(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setCover(uploaded.url);
      setNotice({ type: "ok", text: "封面图已上传至自建图床" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "封面上传失败"),
      });
    } finally {
      setUploading(false);
    }
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/") || item.type.startsWith("video/")) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          void uploadMediaToEditor(file);
          return;
        }
      }
    }
  }

  function onDrop(event: DragEvent<HTMLTextAreaElement>) {
    const file = event.dataTransfer?.files?.[0];
    if (
      file &&
      (file.type.startsWith("image/") || file.type.startsWith("video/"))
    ) {
      event.preventDefault();
      void uploadMediaToEditor(file);
    }
  }

  function applyFormFields(fields: {
    kind: PostKind;
    maturity: PostMaturity | null;
    title: string;
    slug: string;
    summary: string;
    content: string;
    cover: string;
    categoryId: number | null;
    tags: string[];
    status: PostStatus;
    isPinned: boolean;
    scheduledAt: string | null;
  }) {
    setKind(fields.kind);
    setMaturity(fields.maturity ?? "");
    setTitle(fields.title);
    setSlug(fields.slug);
    setSummary(fields.summary);
    setContent(fields.content);
    setCover(fields.cover);
    setCategoryId(fields.categoryId ? String(fields.categoryId) : "");
    setTagsText(fields.tags.join(", "));
    setStatus(fields.status);
    setIsPinned(fields.isPinned);
    setScheduledAt(toDatetimeLocalValue(fields.scheduledAt));
  }

  function applyDraftSnapshot(snapshot: PostSnapshot) {
    applyFormFields(snapshot);
    setPendingDraft(null);
    setNotice({ type: "ok", text: "已恢复未提交的自动草稿，记得点击保存" });
  }

  async function discardDraft() {
    if (!initialPost) return;
    try {
      await adminApi.delete(`/api/admin/posts/${initialPost.id}/draft`);
      lastCleanSnapshotRef.current = JSON.stringify(buildSnapshot());
      setPendingDraft(null);
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "丢弃草稿失败"),
      });
    }
  }

  async function openRevisions() {
    if (!initialPost) return;
    setRevisionsOpen(true);
    setLoadingRevisions(true);
    try {
      const res = await adminApi.get<{ items: PostRevisionDto[] }>(
        `/api/admin/posts/${initialPost.id}/revisions`,
      );
      setRevisions(res.items);
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "读取历史版本失败"),
      });
    } finally {
      setLoadingRevisions(false);
    }
  }

  async function restoreRevision(revisionId: number) {
    if (!initialPost) return;
    if (!window.confirm("确认回滚到此历史版本？当前内容会先存为一条新快照。")) {
      return;
    }
    try {
      const restored = await adminApi.post<PostDetailDto>(
        `/api/admin/posts/${initialPost.id}/revisions/${revisionId}/restore`,
      );
      const restoredTags = restored.tags.map((t) => t.name);
      applyFormFields({
        kind: restored.kind,
        maturity: restored.maturity,
        title: restored.title,
        slug: restored.slug,
        summary: restored.summary,
        content: restored.content,
        cover: restored.cover,
        categoryId: restored.category ? restored.category.id : null,
        tags: restoredTags,
        status: restored.status,
        isPinned: restored.isPinned,
        scheduledAt: restored.scheduledAt,
      });
      lastCleanSnapshotRef.current = JSON.stringify({
        kind: restored.kind,
        maturity: restored.maturity,
        title: restored.title.trim() || "Untitled",
        slug: restored.slug.trim() || "untitled",
        summary: restored.summary,
        content: restored.content,
        cover: restored.cover,
        categoryId: restored.category ? restored.category.id : null,
        tags: restoredTags,
        status: restored.status,
        isPinned: restored.isPinned,
        publishedAt: restored.publishedAt,
        scheduledAt: restored.scheduledAt,
      });
      setRevisionsOpen(false);
      setNotice({ type: "ok", text: "已回滚至所选历史版本" });
      router.refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "回滚失败"),
      });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Link href="/admin/posts" className="admin-btn admin-btn-sm">
              <ArrowLeft size={14} />
              <span>返回列表</span>
            </Link>
            <h1 className="admin-title" style={{ fontSize: 20 }}>
              {mode === "create" ? "新建内容" : "编辑内容"}
            </h1>
          </div>
          {draftState ? (
            <p className="admin-subtitle">{draftState}</p>
          ) : (
            <p className="admin-subtitle">
              支持 Markdown / GFM / 双向链接 <code>[[slug]]</code> / 粘贴或拖拽图片与视频直传图床
            </p>
          )}
        </div>

        <div className="admin-actions">
          {mode === "edit" ? (
            <button
              type="button"
              className="admin-btn"
              onClick={() => void openRevisions()}
            >
              <History size={14} />
              <span>版本历史</span>
            </button>
          ) : null}
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            <Save size={14} />
            <span>{saving ? "保存中…" : "保存 (⌘S)"}</span>
          </button>
        </div>
      </header>

      {pendingDraft ? (
        <div className="admin-banner admin-banner-warn">
          <span>
            检测到 {formatDateTime(pendingDraft.updatedAt)} 自动暂存的草稿，是否恢复？
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-primary"
              onClick={() => applyDraftSnapshot(pendingDraft.snapshot)}
            >
              恢复草稿
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={() => void discardDraft()}
            >
              丢弃
            </button>
          </div>
        </div>
      ) : null}

      <AdminNoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="admin-card" style={{ marginBottom: 14 }}>
        <div className="admin-editor-meta">
          <div className="admin-field" style={{ gridColumn: "span 2" }}>
            <label className="admin-label">标题</label>
            <input
              className="admin-input"
              placeholder="输入文章或笔记标题…"
              value={title}
              onChange={(e) => {
                const next = e.target.value;
                setTitle(next);
                if (!slugTouched) {
                  setSlug(toSlugCandidate(next));
                }
              }}
            />
          </div>

          <div className="admin-field" style={{ gridColumn: "span 2" }}>
            <label className="admin-label">Slug（URL 路径）</label>
            <input
              className="admin-input admin-mono"
              placeholder="e.g. sqlite-wal-notes"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">内容类型</label>
            <select
              className="admin-select"
              value={kind}
              onChange={(e) => setKind(e.target.value as PostKind)}
            >
              <option value="post">博客长文 (post)</option>
              <option value="note">数字花园笔记 (note)</option>
              <option value="page">独立页面 (page)</option>
            </select>
          </div>

          <div className="admin-field">
            <label className="admin-label">花园成熟度</label>
            <select
              className="admin-select"
              value={maturity}
              onChange={(e) =>
                setMaturity(e.target.value as PostMaturity | "")
              }
            >
              <option value="">不设置</option>
              <option value="seedling">萌芽 (seedling)</option>
              <option value="budding">成长 (budding)</option>
              <option value="evergreen">常青 (evergreen)</option>
            </select>
          </div>

          <div className="admin-field">
            <label className="admin-label">发布状态</label>
            <select
              className="admin-select"
              value={status}
              onChange={(e) => setStatus(e.target.value as PostStatus)}
            >
              <option value="draft">草稿 (draft)</option>
              <option value="published">已发布 (published)</option>
              <option value="scheduled">定时发布 (scheduled)</option>
              <option value="archived">归档 (archived)</option>
            </select>
          </div>

          <div className="admin-field">
            <label className="admin-label">分类</label>
            <select
              className="admin-select"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">未分类</option>
              {categories.map((cat) => (
                <option key={cat.id} value={String(cat.id)}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="admin-field" style={{ gridColumn: "span 2" }}>
            <label className="admin-label">标签（逗号分隔，自动创建新标签）</label>
            <input
              className="admin-input"
              placeholder="TypeScript, SQLite, Architecture"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
            />
          </div>

          <div className="admin-field" style={{ gridColumn: "span 2" }}>
            <label className="admin-label">封面图 URL</label>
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
                disabled={uploading}
                onClick={() => coverInputRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>上传</span>
              </button>
              <input
                ref={coverInputRef}
                type="file"
                accept={IMAGE_ACCEPT_ATTR}
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadCoverImage(file);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          <div className="admin-field" style={{ gridColumn: "span 2" }}>
            <label className="admin-label">摘要</label>
            <input
              className="admin-input"
              placeholder="简短概括文章核心内容，用于列表、搜索和 RSS…"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>

          {status === "scheduled" ? (
            <div className="admin-field">
              <label className="admin-label">定时发布时间</label>
              <input
                type="datetime-local"
                className="admin-input admin-mono"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
              />
            </div>
          ) : null}

          <div
            className="admin-field"
            style={{ justifyContent: "flex-end", paddingBottom: 6 }}
          >
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
              />
              <span>列表置顶</span>
            </label>
          </div>
        </div>
      </div>

      {/* Markdown Split Studio */}
      <div className="admin-toolbar" style={{ marginBottom: 10 }}>
        <div style={{ display: "inline-flex", gap: 4 }}>
          <button
            type="button"
            className={`admin-btn admin-btn-sm ${viewMode === "write" ? "admin-btn-primary" : ""}`}
            onClick={() => setViewMode("write")}
          >
            <PenLine size={13} />
            <span>纯写作</span>
          </button>
          <button
            type="button"
            className={`admin-btn admin-btn-sm ${viewMode === "split" ? "admin-btn-primary" : ""}`}
            onClick={() => setViewMode("split")}
          >
            <Columns2 size={13} />
            <span>分屏</span>
          </button>
          <button
            type="button"
            className={`admin-btn admin-btn-sm ${viewMode === "preview" ? "admin-btn-primary" : ""}`}
            onClick={() => setViewMode("preview")}
          >
            <Eye size={13} />
            <span>纯预览</span>
          </button>
        </div>

        <button
          type="button"
          className="admin-btn admin-btn-sm"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus size={13} />
          <span>{uploading ? "上传图床中…" : "插入图片"}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept={IMAGE_ACCEPT_ATTR}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void uploadMediaToEditor(file);
            e.target.value = "";
          }}
        />

        <button
          type="button"
          className="admin-btn admin-btn-sm"
          disabled={uploading}
          onClick={() => videoInputRef.current?.click()}
        >
          <Film size={13} />
          <span>{uploading ? "上传图床中…" : "插入视频"}</span>
        </button>
        <input
          ref={videoInputRef}
          type="file"
          accept={VIDEO_ACCEPT_ATTR}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void uploadMediaToEditor(file);
            e.target.value = "";
          }}
        />

        <span className="admin-help admin-num" style={{ marginLeft: "auto" }}>
          {metrics.wordCount.toLocaleString()} 字 · 约 {metrics.readingTime} 分钟
        </span>
      </div>

      <div className={`admin-editor-split mode-${viewMode}`}>
        {viewMode !== "preview" ? (
          <div className="admin-editor-pane">
            <div className="admin-editor-bar">
              <span>Markdown 正文</span>
              <span className="admin-help">支持直接粘贴 / 拖拽图片或视频</span>
            </div>
            <textarea
              ref={textareaRef}
              className="admin-md-textarea"
              placeholder="在此撰写 Markdown，使用 [[target-slug]] 建立数字花园双链…"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onPaste={onPaste}
              onDrop={onDrop}
            />
          </div>
        ) : null}

        {viewMode !== "write" ? (
          <div className="admin-editor-pane">
            <div className="admin-editor-bar">
              <span>服务端安全预览</span>
              <span className="admin-help">与线上渲染管线一致</span>
            </div>
            <div
              className="admin-md-preview"
              dangerouslySetInnerHTML={{
                __html:
                  previewHtml ||
                  '<p style="color:#78716c">开始输入后此处将展示安全渲染预览…</p>',
              }}
            />
          </div>
        ) : null}
      </div>

      {mode === "edit" && initialPost ? (
        <div
          className="admin-two-col"
          style={{ marginTop: 16 }}
        >
          <section className="admin-card">
            <h3 className="admin-card-title">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Link2 size={14} />
                本文引用（出链 {initialPost.outboundLinks.length}）
              </span>
            </h3>
            {initialPost.outboundLinks.length === 0 ? (
              <p className="admin-help">
                暂无出链。可在正文中使用 <code>[[slug]]</code> 引用其他文章或笔记。
              </p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {initialPost.outboundLinks.map((ref) => (
                  <li key={ref.id} style={{ marginBottom: 4 }}>
                    <Link href={`/admin/posts/${ref.id}`}>
                      {ref.title}{" "}
                      <span className="admin-mono admin-help">({ref.slug})</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="admin-card">
            <h3 className="admin-card-title">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Link2 size={14} />
                反向链接（Backlinks {initialPost.backlinks.length}）
              </span>
            </h3>
            {initialPost.backlinks.length === 0 ? (
              <p className="admin-help">暂无其他内容引用本文。</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {initialPost.backlinks.map((ref) => (
                  <li key={ref.id} style={{ marginBottom: 4 }}>
                    <Link href={`/admin/posts/${ref.id}`}>
                      {ref.title}{" "}
                      <span className="admin-mono admin-help">({ref.slug})</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      {/* Revisions Drawer */}
      {revisionsOpen ? (
        <div
          className="admin-drawer-backdrop"
          onClick={() => setRevisionsOpen(false)}
        >
          <div className="admin-drawer" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <h2 className="admin-title" style={{ fontSize: 17 }}>
                版本历史
              </h2>
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-ghost"
                onClick={() => setRevisionsOpen(false)}
              >
                <X size={15} />
              </button>
            </div>

            {loadingRevisions ? (
              <div className="admin-empty">加载中…</div>
            ) : revisions.length === 0 ? (
              <div className="admin-empty">暂无历史快照。</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {revisions.map((rev, idx) => (
                  <div
                    key={rev.id}
                    className="admin-card"
                    style={{ padding: 14 }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 6,
                      }}
                    >
                      <span className="admin-num">
                        #{rev.id} · {formatDateTime(rev.createdAt)}
                      </span>
                      {idx === 0 ? (
                        <span className="admin-badge admin-badge-ok">当前</span>
                      ) : (
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => void restoreRevision(rev.id)}
                        >
                          <RotateCcw size={12} />
                          <span>回滚</span>
                        </button>
                      )}
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>
                      {rev.snapshot.title}
                    </div>
                    <div className="admin-help" style={{ marginTop: 4 }}>
                      状态：{rev.snapshot.status} · 长度：
                      {rev.snapshot.content.length} 字符
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
