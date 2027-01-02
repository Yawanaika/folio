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
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  Columns2,
  Eye,
  Film,
  FolderOpen,
  History,
  ImagePlus,
  Link2,
  MessageSquareQuote,
  PenLine,
  Save,
  StickyNote,
  Table2,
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
import type {
  ContentVisibility,
  PostKind,
  PostMaturity,
  PostStatus,
} from "@/server/db/schema";
import type { SeriesDto } from "@/server/modules/series/contracts";
import type { MediaDto } from "@/server/modules/media";
import type {
  PaginatedPostsDto,
  PostDetailDto,
  PostDraftDto,
  PostSnapshot,
  PostSummaryDto,
} from "@/server/modules/posts";
import type { CategoryDto } from "@/server/modules/taxonomy";
import { AdminMediaPickerDialog } from "../../_components/AdminMediaPickerDialog";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { PostMetaCard } from "./PostMetaCard";
import { PostRevisionsDrawer } from "./PostRevisionsDrawer";

interface PostEditorClientProps {
  mode: "create" | "edit";
  initialPost?: PostDetailDto;
  initialDraft?: PostDraftDto | null;
  categories: CategoryDto[];
  seriesList?: SeriesDto[];
  initialDefaults?: {
    kind?: PostKind;
    slug?: string;
    title?: string;
  };
}

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const shanghai = new Date(d.getTime() + SHANGHAI_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${shanghai.getUTCFullYear()}-${pad(shanghai.getUTCMonth() + 1)}-${pad(shanghai.getUTCDate())}T${pad(shanghai.getUTCHours())}:${pad(shanghai.getUTCMinutes())}`;
}

function fromDatetimeLocalValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hasExplicitOffset = /(?:[zZ]|[+-]\d{2}:\d{2})$/.test(trimmed);
  const d = new Date(hasExplicitOffset ? trimmed : `${trimmed}+08:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function PostEditorClient({
  mode,
  initialPost,
  initialDraft,
  categories,
  seriesList = [],
  initialDefaults,
}: PostEditorClientProps) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState(
    initialPost?.title ?? initialDefaults?.title ?? "",
  );
  const [slug, setSlug] = useState(
    initialPost?.slug ?? initialDefaults?.slug ?? "",
  );
  const [slugTouched, setSlugTouched] = useState(
    mode === "edit" || Boolean(initialDefaults?.slug),
  );
  const [kind, setKind] = useState<PostKind>(
    initialPost?.kind ?? initialDefaults?.kind ?? "post",
  );
  const [maturity, setMaturity] = useState<PostMaturity | "">(
    initialPost?.maturity ??
      (initialDefaults?.kind === "note" ? "seedling" : ""),
  );
  const [status, setStatus] = useState<PostStatus>(
    initialPost?.status ?? "draft",
  );
  const [categoryId, setCategoryId] = useState<string>(
    initialPost?.category ? String(initialPost.category.id) : "",
  );
  const [seriesId, setSeriesId] = useState<string>(
    initialPost?.series ? String(initialPost.series.id) : "",
  );
  const [seriesOrder, setSeriesOrder] = useState<string>(
    String(initialPost?.seriesOrder ?? 0),
  );
  const [visibility, setVisibility] = useState<ContentVisibility>(
    initialPost?.visibility ?? "public",
  );
  const [accessPassword, setAccessPassword] = useState("");
  const [hasExistingPassword, setHasExistingPassword] = useState(
    Boolean(initialPost?.hasPassword),
  );
  const [accessHint, setAccessHint] = useState(initialPost?.accessHint ?? "");
  const [tagsText, setTagsText] = useState(
    initialPost?.tags.map((t) => t.name).join(", ") ?? "",
  );
  const [summary, setSummary] = useState(initialPost?.summary ?? "");
  const [cover, setCover] = useState(initialPost?.cover ?? "");
  const [content, setContent] = useState(initialPost?.content ?? "");
  const [isPinned, setIsPinned] = useState(initialPost?.isPinned ?? false);
  const [publishedAt, setPublishedAt] = useState<string | null>(
    initialPost?.publishedAt ?? null,
  );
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
  const [discardingDraft, setDiscardingDraft] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [draftState, setDraftState] = useState<string>("");
  const [pendingDraft, setPendingDraft] = useState<PostDraftDto | null>(
    initialDraft ?? null,
  );
  const [notice, setNotice] = useState<AdminNotice>(null);
  const savingRef = useRef(false);
  const discardingDraftRef = useRef(false);
  const uploadingRef = useRef(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveSeqRef = useRef(0);
  const lastCleanSnapshotRef = useRef<string | null>(null);

  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);

  // [[ Wikilink autocomplete state
  const [wikiSuggest, setWikiSuggest] = useState<{
    startOffset: number;
    endOffset: number;
    query: string;
    items: PostSummaryDto[];
    activeIndex: number;
    loading: boolean;
  } | null>(null);
  const wikiReqIdRef = useRef(0);
  const wikiDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wikiAbortRef = useRef<AbortController | null>(null);
  const autosaveAbortRef = useRef<AbortController | null>(null);

  const closeWikiSuggest = useCallback(() => {
    if (wikiDebounceRef.current) {
      clearTimeout(wikiDebounceRef.current);
      wikiDebounceRef.current = null;
    }
    wikiAbortRef.current?.abort();
    wikiAbortRef.current = null;
    wikiReqIdRef.current += 1;
    setWikiSuggest(null);
  }, []);

  useEffect(() => {
    return () => {
      if (wikiDebounceRef.current) clearTimeout(wikiDebounceRef.current);
      wikiAbortRef.current?.abort();
      autosaveAbortRef.current?.abort();
    };
  }, []);

  function detectWikilinkTrigger(text: string, cursor: number) {
    const before = text.slice(0, cursor);
    const openIdx = before.lastIndexOf("[[");
    if (openIdx < 0) {
      closeWikiSuggest();
      return;
    }
    const fragment = before.slice(openIdx + 2);
    if (
      fragment.includes("]") ||
      fragment.includes("\n") ||
      fragment.includes("|") ||
      fragment.length > 60
    ) {
      closeWikiSuggest();
      return;
    }
    if (wikiDebounceRef.current) {
      clearTimeout(wikiDebounceRef.current);
      wikiDebounceRef.current = null;
    }
    wikiAbortRef.current?.abort();
    const reqId = ++wikiReqIdRef.current;
    setWikiSuggest((prev) => ({
      startOffset: openIdx,
      endOffset: cursor,
      query: fragment,
      items: prev?.items ?? [],
      activeIndex: 0,
      loading: true,
    }));

    const params = new URLSearchParams({ size: "8", page: "1" });
    if (fragment.trim()) params.set("q", fragment.trim());
    wikiDebounceRef.current = setTimeout(() => {
      wikiDebounceRef.current = null;
      const ac = new AbortController();
      wikiAbortRef.current = ac;
      void adminApi
        .get<PaginatedPostsDto>(`/api/admin/posts?${params.toString()}`, {
          signal: ac.signal,
        })
        .then((res) => {
          if (reqId !== wikiReqIdRef.current) return;
          const filtered = res.items.filter(
            (item) => item.id !== initialPost?.id,
          );
          setWikiSuggest((prev) =>
            prev
              ? {
                  ...prev,
                  items: filtered,
                  activeIndex: 0,
                  loading: false,
                }
              : null,
          );
        })
        .catch(() => {
          if (reqId !== wikiReqIdRef.current || ac.signal.aborted) return;
          setWikiSuggest((prev) => (prev ? { ...prev, loading: false } : null));
        });
    }, 150);
  }

  function applyWikilinkSuggestion(item: PostSummaryDto) {
    if (!wikiSuggest) return;
    const { startOffset, endOffset } = wikiSuggest;
    const inserted = `[[${item.slug}|${item.title}]]`;
    const next =
      content.slice(0, startOffset) + inserted + content.slice(endOffset);
    setContent(next);
    setWikiSuggest(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const pos = startOffset + inserted.length;
        el.setSelectionRange(pos, pos);
      }
    });
  }

  function onTextareaKeyDown(e: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (!wikiSuggest) return;
    if (e.key === "Escape") {
      e.preventDefault();
      setWikiSuggest(null);
      return;
    }
    if (wikiSuggest.items.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setWikiSuggest((prev) =>
        prev
          ? {
              ...prev,
              activeIndex: (prev.activeIndex + 1) % prev.items.length,
            }
          : null,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setWikiSuggest((prev) =>
        prev
          ? {
              ...prev,
              activeIndex:
                (prev.activeIndex - 1 + prev.items.length) % prev.items.length,
            }
          : null,
      );
    } else if (e.key === "Enter" || e.key === "Tab") {
      const picked = wikiSuggest.items[wikiSuggest.activeIndex];
      if (picked) {
        e.preventDefault();
        applyWikilinkSuggestion(picked);
      }
    }
  }

  function insertCallout() {
    insertAtCursor("\n> [!NOTE] 提示标题\n> 在此输入提示框正文内容。\n");
  }

  function insertTufteSidenote() {
    const existingNums = [...content.matchAll(/\[\^n(\d+)\]/g)].map((m) =>
      Number.parseInt(m[1]!, 10),
    );
    const nextNum =
      existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
    const tag = `[^n${nextNum}]`;
    const el = textareaRef.current;
    const start = el ? el.selectionStart : content.length;
    const end = el ? el.selectionEnd : content.length;
    const next = `${content.slice(0, start)}${tag}${content.slice(end).trimEnd()}\n\n${tag}: 在此补充 Tufte 边注说明。`;
    setContent(next);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        const pos = start + tag.length;
        el.setSelectionRange(pos, pos);
      }
    });
  }

  function insertMarkdownTable() {
    insertAtCursor(
      "\n| 列一 | 列二 | 列三 |\n| :--- | :---: | ---: |\n| 内容 A | 内容 B | 100 |\n| 内容 C | 内容 D | 200 |\n",
    );
  }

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
      seriesId: seriesId ? Number(seriesId) : null,
      seriesOrder: Number.parseInt(seriesOrder, 10) || 0,
      tags: parsedTags(),
      status,
      visibility,
      accessHint,
      isPinned,
      publishedAt,
      scheduledAt:
        status === "scheduled" ? fromDatetimeLocalValue(scheduledAt) : null,
    };
  }, [
    accessHint,
    categoryId,
    content,
    cover,
    isPinned,
    kind,
    maturity,
    parsedTags,
    publishedAt,
    scheduledAt,
    seriesId,
    seriesOrder,
    visibility,
    slug,
    status,
    summary,
    title,
  ]);

  // Debounced server-side safe Markdown preview
  useEffect(() => {
    if (viewMode === "write") return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await adminApi.post<{
          html: string;
          wordCount: number;
          readingTime: number;
        }>(
          "/api/admin/markdown/preview",
          { markdown: content },
          { signal: controller.signal },
        );
        if (!cancelled) {
          setPreviewHtml(res.html);
          setMetrics({ wordCount: res.wordCount, readingTime: res.readingTime });
        }
      } catch {
        // Ignore transient or aborted preview errors while typing.
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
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
      autosaveAbortRef.current?.abort();
      const ac = new AbortController();
      autosaveAbortRef.current = ac;
      try {
        setDraftState("自动保存草稿中…");
        await adminApi.put(`/api/admin/posts/${postId}/draft`, snapshot, {
          signal: ac.signal,
        });
        if (seq === autosaveSeqRef.current && !savingRef.current) {
          setDraftState(`草稿已暂存 ${formatDateTime(new Date().toISOString())}`);
        }
      } catch {
        if (seq === autosaveSeqRef.current && !ac.signal.aborted) {
          setDraftState("");
        }
      } finally {
        if (autosaveAbortRef.current === ac) {
          autosaveAbortRef.current = null;
        }
      }
    }, 2500);
    autosaveTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (autosaveTimerRef.current === timer) {
        autosaveTimerRef.current = null;
      }
      autosaveAbortRef.current?.abort();
    };
  }, [buildSnapshot, mode, pendingDraft, postId, slug, title]);

  const beforeUnloadCheckRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    beforeUnloadCheckRef.current = () => {
      const serialized = JSON.stringify(buildSnapshot());
      return mode === "create"
        ? Boolean(title.trim() || content.trim() || summary.trim())
        : lastCleanSnapshotRef.current !== null &&
            serialized !== lastCleanSnapshotRef.current;
    };
  }, [buildSnapshot, content, mode, summary, title]);

  // Warn before accidentally closing/reloading tab with unsaved changes
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (savingRef.current) return;
      if (beforeUnloadCheckRef.current()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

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
    if (
      visibility === "password" &&
      !accessPassword.trim() &&
      !hasExistingPassword
    ) {
      setNotice({ type: "error", text: "暗号保护模式请填写访问暗号" });
      return;
    }

    savingRef.current = true;
    autosaveSeqRef.current++;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    autosaveAbortRef.current?.abort();
    autosaveAbortRef.current = null;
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
        seriesId: seriesId ? Number(seriesId) : null,
        seriesOrder: Number.parseInt(seriesOrder, 10) || 0,
        tags: parsedTags(),
        status,
        visibility,
        ...(visibility === "password" && accessPassword.trim()
          ? { accessPassword: accessPassword.trim() }
          : {}),
        accessHint: accessHint.trim(),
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
        setPublishedAt(updated.publishedAt);
        setHasExistingPassword(Boolean(updated.hasPassword));
        setAccessPassword("");
        lastCleanSnapshotRef.current = JSON.stringify({
          kind: updated.kind,
          maturity: updated.maturity,
          title: updated.title.trim() || "Untitled",
          slug: updated.slug.trim() || "untitled",
          summary: updated.summary,
          content: updated.content,
          cover: updated.cover,
          categoryId: updated.category ? updated.category.id : null,
          seriesId: updated.series ? updated.series.id : null,
          seriesOrder: updated.seriesOrder ?? 0,
          tags: updated.tags.map((t) => t.name),
          status: updated.status,
          visibility: updated.visibility ?? "public",
          accessHint: updated.accessHint ?? "",
          isPinned: updated.isPinned,
          publishedAt: updated.publishedAt,
          scheduledAt: updated.scheduledAt,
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
    accessHint,
    accessPassword,
    categoryId,
    content,
    cover,
    hasExistingPassword,
    initialPost,
    isPinned,
    kind,
    maturity,
    mode,
    parsedTags,
    router,
    scheduledAt,
    seriesId,
    seriesOrder,
    slug,
    status,
    summary,
    title,
    visibility,
  ]);

  const handleSaveRef = useRef(handleSave);
  useEffect(() => {
    handleSaveRef.current = handleSave;
  }, [handleSave]);

  // Cmd/Ctrl + S shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleSaveRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
    if (uploadingRef.current) return;
    uploadingRef.current = true;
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
      uploadingRef.current = false;
      setUploading(false);
    }
  }

  async function uploadCoverImage(file: File) {
    if (uploadingRef.current) return;
    uploadingRef.current = true;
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
      uploadingRef.current = false;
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
    seriesId?: number | null;
    seriesOrder?: number;
    tags: string[];
    status: PostStatus;
    visibility?: ContentVisibility;
    accessHint?: string;
    isPinned: boolean;
    publishedAt?: string | null;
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
    if (fields.seriesId !== undefined) {
      setSeriesId(fields.seriesId ? String(fields.seriesId) : "");
    }
    if (fields.seriesOrder !== undefined) {
      setSeriesOrder(String(fields.seriesOrder));
    }
    setTagsText(fields.tags.join(", "));
    setStatus(fields.status);
    if (fields.visibility !== undefined) {
      setVisibility(fields.visibility);
    }
    if (fields.accessHint !== undefined) {
      setAccessHint(fields.accessHint);
    }
    setIsPinned(fields.isPinned);
    if (fields.publishedAt !== undefined) {
      setPublishedAt(fields.publishedAt);
    }
    setScheduledAt(toDatetimeLocalValue(fields.scheduledAt));
  }

  function applyDraftSnapshot(snapshot: PostSnapshot) {
    applyFormFields(snapshot);
    setPendingDraft(null);
    setNotice({ type: "ok", text: "已恢复未提交的自动草稿，记得点击保存" });
  }

  async function discardDraft() {
    if (!initialPost || discardingDraftRef.current) return;
    discardingDraftRef.current = true;
    setDiscardingDraft(true);
    try {
      await adminApi.delete(`/api/admin/posts/${initialPost.id}/draft`);
      // Keep lastCleanSnapshotRef pointing to the server-loaded saved state so
      // edits typed before or during draft deletion still trigger beforeunload
      // warnings and schedule a fresh autosave once pendingDraft clears.
      setPendingDraft(null);
      setDraftState("");
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "丢弃草稿失败"),
      });
    } finally {
      discardingDraftRef.current = false;
      setDiscardingDraft(false);
    }
  }

  const handleRevisionError = useCallback((message: string) => {
    setNotice({ type: "error", text: message });
  }, []);

  function handleRevisionRestored(restored: PostDetailDto) {
    const restoredTags = restored.tags.map((t) => t.name);
    const restoredSeriesId = restored.series ? restored.series.id : null;
    applyFormFields({
      kind: restored.kind,
      maturity: restored.maturity,
      title: restored.title,
      slug: restored.slug,
      summary: restored.summary,
      content: restored.content,
      cover: restored.cover,
      categoryId: restored.category ? restored.category.id : null,
      seriesId: restoredSeriesId,
      seriesOrder: restored.seriesOrder,
      tags: restoredTags,
      status: restored.status,
      visibility: restored.visibility,
      accessHint: restored.accessHint,
      isPinned: restored.isPinned,
      publishedAt: restored.publishedAt,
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
      seriesId: restoredSeriesId,
      seriesOrder: restored.seriesOrder,
      tags: restoredTags,
      status: restored.status,
      visibility: restored.visibility,
      accessHint: restored.accessHint,
      isPinned: restored.isPinned,
      publishedAt: restored.publishedAt,
      scheduledAt:
        restored.status === "scheduled" ? restored.scheduledAt : null,
    });
    setRevisionsOpen(false);
    setNotice({ type: "ok", text: "已回滚至所选历史版本" });
    router.refresh();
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
              onClick={() => setRevisionsOpen(true)}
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
              disabled={discardingDraft}
              onClick={() => void discardDraft()}
            >
              {discardingDraft ? "丢弃中…" : "丢弃"}
            </button>
          </div>
        </div>
      ) : null}

      <AdminNoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <PostMetaCard
        title={title}
        slug={slug}
        kind={kind}
        maturity={maturity}
        status={status}
        categoryId={categoryId}
        seriesId={seriesId}
        seriesOrder={seriesOrder}
        visibility={visibility}
        accessPassword={accessPassword}
        accessHint={accessHint}
        hasExistingPassword={hasExistingPassword}
        tagsText={tagsText}
        cover={cover}
        summary={summary}
        scheduledAt={scheduledAt}
        isPinned={isPinned}
        categories={categories}
        seriesList={seriesList}
        uploading={uploading}
        onTitleChange={(next) => {
          setTitle(next);
          if (!slugTouched) {
            setSlug(toSlugCandidate(next));
          }
        }}
        onSlugChange={(next) => {
          setSlugTouched(true);
          setSlug(next);
        }}
        onKindChange={setKind}
        onMaturityChange={setMaturity}
        onStatusChange={setStatus}
        onCategoryIdChange={setCategoryId}
        onSeriesIdChange={setSeriesId}
        onSeriesOrderChange={setSeriesOrder}
        onVisibilityChange={setVisibility}
        onAccessPasswordChange={setAccessPassword}
        onAccessHintChange={setAccessHint}
        onTagsTextChange={setTagsText}
        onCoverChange={setCover}
        onSummaryChange={setSummary}
        onScheduledAtChange={setScheduledAt}
        onIsPinnedChange={setIsPinned}
        onUploadCover={(file) => void uploadCoverImage(file)}
      />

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

        <button
          type="button"
          className="admin-btn admin-btn-sm"
          onClick={() => setMediaPickerOpen(true)}
          title="从媒体库插入图片或视频"
        >
          <FolderOpen size={13} />
          <span>媒体库</span>
        </button>

        <button
          type="button"
          className="admin-btn admin-btn-sm"
          onClick={insertCallout}
          title="插入 Callout 提示框"
        >
          <MessageSquareQuote size={13} />
          <span>提示框</span>
        </button>

        <button
          type="button"
          className="admin-btn admin-btn-sm"
          onClick={insertTufteSidenote}
          title="插入 Tufte 边注（GFM 脚注）"
        >
          <StickyNote size={13} />
          <span>边注</span>
        </button>

        <button
          type="button"
          className="admin-btn admin-btn-sm"
          onClick={insertMarkdownTable}
          title="插入 Markdown 表格"
        >
          <Table2 size={13} />
          <span>表格</span>
        </button>

        <span className="admin-help admin-num" style={{ marginLeft: "auto" }}>
          {metrics.wordCount.toLocaleString("zh-CN")} 字 · 约 {metrics.readingTime} 分钟
        </span>
      </div>

      <div className={`admin-editor-split mode-${viewMode}`}>
        {viewMode !== "preview" ? (
          <div className="admin-editor-pane">
            <div className="admin-editor-bar">
              <span>Markdown 正文</span>
              <span className="admin-help">输入 <code>[[</code> 触发双链补全 · 支持拖拽媒体</span>
            </div>
            {wikiSuggest ? (
              <div
                className="admin-wikilink-popover"
                role="listbox"
                aria-label="双链候选文章"
              >
                <div className="admin-wikilink-head">
                  <span>
                    插入双链 <code>[[{wikiSuggest.query}…]]</code>
                  </span>
                  <span className="admin-help">↑↓ 选择 · Enter 插入 · Esc 关闭</span>
                </div>
                {wikiSuggest.loading && wikiSuggest.items.length === 0 ? (
                  <div className="admin-help" style={{ padding: "8px 10px" }}>
                    检索中…
                  </div>
                ) : wikiSuggest.items.length === 0 ? (
                  <div className="admin-help" style={{ padding: "8px 10px" }}>
                    无匹配内容，继续输入自定义 slug 可创建待写双链。
                  </div>
                ) : (
                  wikiSuggest.items.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={idx === wikiSuggest.activeIndex}
                      className={`admin-wikilink-option${idx === wikiSuggest.activeIndex ? " is-active" : ""}`}
                      onMouseDown={(ev) => {
                        ev.preventDefault();
                        applyWikilinkSuggestion(item);
                      }}
                    >
                      <span className="admin-wikilink-title">{item.title}</span>
                      <span className="admin-mono admin-wikilink-slug">
                        {item.kind === "note" ? "笔记" : item.kind === "page" ? "页面" : "文章"} · {item.slug}
                      </span>
                    </button>
                  ))
                )}
              </div>
            ) : null}
            <textarea
              ref={textareaRef}
              className="admin-md-textarea"
              placeholder="在此撰写 Markdown，输入 [[ 触发数字花园双链补全…"
              value={content}
              onChange={(e) => {
                const nextVal = e.target.value;
                setContent(nextVal);
                detectWikilinkTrigger(nextVal, e.target.selectionStart);
              }}
              onBlur={closeWikiSuggest}
              onClick={(e) => {
                if (wikiSuggest) {
                  detectWikilinkTrigger(content, e.currentTarget.selectionStart);
                }
              }}
              onKeyDown={onTextareaKeyDown}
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
        <div className="admin-two-col" style={{ marginTop: 16 }}>
          <PostLinkListCard
            title={`本文引用（出链 ${initialPost.outboundLinks.length}）`}
            items={initialPost.outboundLinks}
            empty={
              <>
                暂无出链。可在正文中使用 <code>[[slug]]</code> 引用其他文章或笔记。
              </>
            }
          />
          <PostLinkListCard
            title={`反向链接（Backlinks ${initialPost.backlinks.length}）`}
            items={initialPost.backlinks}
            empty="暂无其他内容引用本文。"
          />
        </div>
      ) : null}

      {mode === "edit" && initialPost ? (
        <PostRevisionsDrawer
          postId={initialPost.id}
          currentTitle={title}
          currentContent={content}
          open={revisionsOpen}
          onClose={() => setRevisionsOpen(false)}
          onRestored={handleRevisionRestored}
          onError={handleRevisionError}
        />
      ) : null}

      <AdminMediaPickerDialog
        open={mediaPickerOpen}
        onClose={() => setMediaPickerOpen(false)}
        mediaType="all"
        title="从媒体库插入正文"
        onSelect={(item, resolvedUrl) => {
          const alt =
            item.remotePath.split("/").pop()?.replace(/\.[^.]+$/, "") || "media";
          insertAtCursor(buildMediaMarkdown(resolvedUrl, alt, item.mime));
        }}
      />
    </div>
  );
}

function PostLinkListCard({
  title,
  items,
  empty,
}: {
  title: string;
  items: PostDetailDto["outboundLinks"];
  empty: ReactNode;
}) {
  return (
    <section className="admin-card">
      <h3 className="admin-card-title">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Link2 size={14} />
          {title}
        </span>
      </h3>
      {items.length === 0 ? (
        <p className="admin-help">{empty}</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {items.map((ref) => (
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
  );
}
