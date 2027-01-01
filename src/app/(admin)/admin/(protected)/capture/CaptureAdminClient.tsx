"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import {
  Bookmark,
  Copy,
  ImagePlus,
  Share2,
  Smartphone,
  Sparkles,
  Wand2,
} from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { isVideoMime, isVideoUrl, MEDIA_ACCEPT_ATTR } from "@/lib/media-type";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

interface CaptureAdminClientProps {
  siteUrl: string;
  initialMode: "bookmark" | "memo";
  initialUrl: string;
  initialTitle: string;
  initialText: string;
}

function extractUrlFromText(text: string): string {
  const m = /https?:\/\/[^\s"'<>]+/i.exec(text);
  return m?.[0] ?? "";
}

export function CaptureAdminClient({
  siteUrl,
  initialMode,
  initialUrl,
  initialTitle,
  initialText,
}: CaptureAdminClientProps) {
  const inferredUrl = initialUrl || extractUrlFromText(initialText);
  const [mode, setMode] = useState<"bookmark" | "memo">(
    initialMode === "memo" || (!inferredUrl && Boolean(initialText))
      ? "memo"
      : "bookmark",
  );

  // Bookmark quick form
  const [bmUrl, setBmUrl] = useState(inferredUrl);
  const [bmTitle, setBmTitle] = useState(initialTitle);
  const [bmDesc, setBmDesc] = useState(
    initialText && initialText !== inferredUrl ? initialText : "",
  );
  const [bmCategory, setBmCategory] = useState("剪藏");
  const [bmIcon, setBmIcon] = useState("");
  const [bmTags, setBmTags] = useState("");
  const [fetchingMeta, setFetchingMeta] = useState(false);

  // Memo quick form
  const [memoContent, setMemoContent] = useState(
    [initialText, initialTitle && inferredUrl ? `> ${initialTitle}\n${inferredUrl}` : inferredUrl]
      .filter(Boolean)
      .join("\n\n"),
  );
  const [memoTags, setMemoTags] = useState("");
  const [memoMood, setMemoMood] = useState("");
  const [memoImages, setMemoImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);
  const bookmarkletBookmarkRef = useRef<HTMLAnchorElement | null>(null);
  const bookmarkletMemoRef = useRef<HTMLAnchorElement | null>(null);

  const origin = siteUrl.replace(/\/+$/, "");
  const originLiteral = JSON.stringify(origin);

  const bookmarkletBookmark = `javascript:void(function(){var s=window.getSelection?String(window.getSelection()).trim():'';var u=${originLiteral}+'/admin/capture?mode=bookmark&url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title)+(s?'&text='+encodeURIComponent(s.slice(0,500)):'');window.open(u,'_blank','noopener');})();`;

  const bookmarkletMemo = `javascript:void(function(){var s=window.getSelection?String(window.getSelection()).trim():'';var u=${originLiteral}+'/admin/capture?mode=memo&url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title)+(s?'&text='+encodeURIComponent(s.slice(0,1200)):'');window.open(u,'_blank','noopener');})();`;

  useEffect(() => {
    // React 19 blocks javascript: href props during reconciliation; assign
    // imperatively so dragging the bookmarklet to the bookmarks bar still works.
    bookmarkletBookmarkRef.current?.setAttribute("href", bookmarkletBookmark);
    bookmarkletMemoRef.current?.setAttribute("href", bookmarkletMemo);
  }, [bookmarkletBookmark, bookmarkletMemo]);

  const iosBookmarkPayload = JSON.stringify(
    {
      title: "快捷指令变量：网页标题",
      url: "快捷指令变量：共享 URL",
      category: "随手收藏",
    },
    null,
    2,
  );

  const iosMemoPayload = JSON.stringify(
    {
      content: "快捷指令变量：输入的文本或剪贴板",
      tags: "随手记",
      isPublic: true,
    },
    null,
    2,
  );

  async function onFetchMeta() {
    if (!bmUrl.trim() || fetchingMeta) return;
    setFetchingMeta(true);
    setNotice(null);
    try {
      const meta = await adminApi.post<{
        title?: string;
        description?: string;
        icon?: string;
      }>("/api/admin/bookmarks/metadata", { url: bmUrl.trim() });
      if (meta.title) setBmTitle(meta.title);
      if (meta.description) setBmDesc(meta.description);
      if (meta.icon) setBmIcon(meta.icon);
      setNotice({ type: "ok", text: "已抓取网页标题与图标" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "抓取网页元数据失败"),
      });
    } finally {
      setFetchingMeta(false);
    }
  }

  async function onSaveBookmark(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!bmUrl.trim() || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      await adminApi.post("/api/admin/bookmarks", {
        title: bmTitle.trim() || bmUrl.trim(),
        url: bmUrl.trim(),
        description: bmDesc.trim(),
        category: bmCategory.trim() || "剪藏",
        icon: bmIcon.trim(),
        tags: bmTags.trim(),
        isVisible: true,
      });
      setBmUrl("");
      setBmTitle("");
      setBmDesc("");
      setBmIcon("");
      setBmTags("");
      setNotice({ type: "ok", text: "已快速收藏至 /bookmarks 书签夹" });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "保存书签失败") });
    } finally {
      setSaving(false);
    }
  }

  async function onUploadMemoMedia(file: File) {
    if (memoImages.length >= 9) return;
    setUploading(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      const isVid = isVideoMime(uploaded.mime);
      const url =
        isVid && !isVideoUrl(uploaded.url)
          ? `${uploaded.url}#video`
          : uploaded.url;
      setMemoImages((prev) => [...prev, url]);
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "上传附件失败") });
    } finally {
      setUploading(false);
    }
  }

  async function onSaveMemo(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!memoContent.trim() || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      await adminApi.post("/api/admin/memos", {
        content: memoContent.trim(),
        tags: memoTags.trim(),
        mood: memoMood.trim(),
        images: memoImages,
        isPublic: true,
      });
      setMemoContent("");
      setMemoTags("");
      setMemoMood("");
      setMemoImages([]);
      setNotice({ type: "ok", text: "已快速发布至 /memos 动态流" });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "发布动态失败") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">快捷收集台</h1>
          <p className="admin-subtitle">
            支持浏览器 Bookmarklet、iOS 快捷指令与 PWA 系统分享菜单（Share Target）一键入库书签与碎碎念
          </p>
        </div>
        <div className="admin-actions">
          <button
            type="button"
            className={`admin-btn admin-btn-sm${mode === "bookmark" ? " admin-btn-primary" : ""}`}
            onClick={() => setMode("bookmark")}
          >
            <Bookmark size={13} />
            <span>存为书签</span>
          </button>
          <button
            type="button"
            className={`admin-btn admin-btn-sm${mode === "memo" ? " admin-btn-primary" : ""}`}
            onClick={() => setMode("memo")}
          >
            <Sparkles size={13} />
            <span>发碎碎念</span>
          </button>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="admin-two-col" style={{ marginBottom: 20 }}>
        <section className="admin-card">
          <h2 className="admin-card-title">
            {mode === "bookmark" ? "一键收藏书签" : "一键发布碎碎念"}
          </h2>

          {mode === "bookmark" ? (
            <form onSubmit={onSaveBookmark} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="admin-field">
                <label className="admin-label">目标网址 *</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    className="admin-input admin-mono"
                    value={bmUrl}
                    onChange={(e) => setBmUrl(e.target.value)}
                    placeholder="https://..."
                    required
                  />
                  <button
                    type="button"
                    className="admin-btn"
                    disabled={fetchingMeta || !bmUrl.trim()}
                    onClick={() => void onFetchMeta()}
                  >
                    <Wand2 size={13} />
                    <span>{fetchingMeta ? "抓取中…" : "抓取"}</span>
                  </button>
                </div>
              </div>
              <div className="admin-field">
                <label className="admin-label">标题</label>
                <input
                  className="admin-input"
                  value={bmTitle}
                  onChange={(e) => setBmTitle(e.target.value)}
                  placeholder="留空默认使用网址"
                />
              </div>
              <div className="admin-grid-2">
                <div className="admin-field">
                  <label className="admin-label">分类</label>
                  <input
                    className="admin-input"
                    value={bmCategory}
                    onChange={(e) => setBmCategory(e.target.value)}
                  />
                </div>
                <div className="admin-field">
                  <label className="admin-label">标签（逗号分隔）</label>
                  <input
                    className="admin-input"
                    value={bmTags}
                    onChange={(e) => setBmTags(e.target.value)}
                  />
                </div>
              </div>
              <div className="admin-field">
                <label className="admin-label">摘录 / 简介</label>
                <textarea
                  className="admin-textarea"
                  rows={3}
                  value={bmDesc}
                  onChange={(e) => setBmDesc(e.target.value)}
                />
              </div>
              <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                <Bookmark size={14} />
                <span>{saving ? "保存中…" : "保存到书签夹"}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={onSaveMemo} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="admin-field">
                <label className="admin-label">动态正文（支持内联 #标签）*</label>
                <textarea
                  className="admin-textarea"
                  rows={5}
                  value={memoContent}
                  onChange={(e) => setMemoContent(e.target.value)}
                  placeholder="写下此刻的灵感、书摘或随笔…"
                  required
                />
              </div>
              <div className="admin-grid-2">
                <div className="admin-field">
                  <label className="admin-label">补充标签</label>
                  <input
                    className="admin-input"
                    value={memoTags}
                    onChange={(e) => setMemoTags(e.target.value)}
                    placeholder="灵感, 摘录"
                  />
                </div>
                <div className="admin-field">
                  <label className="admin-label">心情 / 场景</label>
                  <input
                    className="admin-input"
                    value={memoMood}
                    onChange={(e) => setMemoMood(e.target.value)}
                    placeholder="地铁随记"
                  />
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  disabled={uploading || memoImages.length >= 9}
                  onClick={() => fileRef.current?.click()}
                >
                  <ImagePlus size={13} />
                  <span>
                    {uploading
                      ? "上传中…"
                      : `附带图片/视频 (${memoImages.length}/9)`}
                  </span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept={MEDIA_ACCEPT_ATTR}
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onUploadMemoMedia(f);
                    e.target.value = "";
                  }}
                />
              </div>
              <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                <Sparkles size={14} />
                <span>{saving ? "发布中…" : "立即发布碎碎念"}</span>
              </button>
            </form>
          )}
        </section>

        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>浏览器剪藏小工具 (Bookmarklet)</span>
            <Share2 size={14} />
          </h2>
          <p className="admin-help" style={{ marginBottom: 12 }}>
            将下方按钮直接拖到浏览器书签栏，或点击右侧复制脚本手工新建书签。浏览任何网页时点击即可携带当前网址、标题与选中文本打开本页（复用管理员 Cookie 会话，无需在脚本里写密钥）。
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 6 }}>
              <a
                ref={bookmarkletBookmarkRef}
                href="#"
                draggable
                className="admin-btn admin-btn-sm admin-btn-primary"
                onClick={(e) => e.preventDefault()}
                title="拖动到浏览器书签栏"
              >
                + 收藏至 Folio 书签
              </a>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => {
                  void copyTextToClipboard(bookmarkletBookmark).then(() =>
                    setNotice({ type: "ok", text: "已复制「收藏书签」Bookmarklet 代码" }),
                  );
                }}
              >
                <Copy size={12} />
                <span>复制代码</span>
              </button>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 6 }}>
              <a
                ref={bookmarkletMemoRef}
                href="#"
                draggable
                className="admin-btn admin-btn-sm"
                onClick={(e) => e.preventDefault()}
                title="拖动到浏览器书签栏"
              >
                + 摘录至 Folio 碎碎念
              </a>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => {
                  void copyTextToClipboard(bookmarkletMemo).then(() =>
                    setNotice({ type: "ok", text: "已复制「摘录碎碎念」Bookmarklet 代码" }),
                  );
                }}
              >
                <Copy size={12} />
                <span>复制代码</span>
              </button>
            </div>
          </div>

          <h3 className="admin-label" style={{ marginBottom: 6 }}>
            PWA 系统分享接收（Share Target）
          </h3>
          <p className="admin-help">
            已在 <code>/manifest.webmanifest</code> 注册 <code>share_target → /admin/capture</code>。在手机 Chrome / Edge 将本站「添加到主屏幕」后，系统分享菜单中可直接选择 Folio 发送网址或文字。
          </p>
        </section>
      </div>

      <section className="admin-card">
        <h2 className="admin-card-title">
          <span>iOS 快捷指令（Apple Shortcuts）无感收集配方</span>
          <Smartphone size={14} />
        </h2>
        <p className="admin-help" style={{ marginBottom: 14 }}>
          在 iPhone「快捷指令」中新建指令，勾选「在共享表单中显示」，添加「获取 URL 内容」动作（方法 <code>POST</code>），请求头填{" "}
          <code>Authorization: Bearer &lt;你的 Bot Token&gt;</code>（可在{" "}
          <Link href="/admin/settings" style={{ textDecoration: "underline" }}>
            站点与图床 → Bot 联动
          </Link>{" "}
          中配置或查看 Token）。
        </p>

        <div className="admin-grid-2">
          <div style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <strong style={{ fontSize: 13 }}>配方 1：一键存书签</strong>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => {
                  void copyTextToClipboard(`${origin}/api/admin/bookmarks`).then(() =>
                    setNotice({ type: "ok", text: "已复制书签接口地址" }),
                  );
                }}
              >
                <Copy size={12} />
                <span>复制 URL</span>
              </button>
            </div>
            <div className="admin-mono" style={{ fontSize: 11, color: "var(--ink-muted)", marginBottom: 8 }}>
              POST {origin}/api/admin/bookmarks
            </div>
            <pre className="admin-mono" style={{ fontSize: 11, margin: 0, overflowX: "auto" }}>
              {iosBookmarkPayload}
            </pre>
          </div>

          <div style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <strong style={{ fontSize: 13 }}>配方 2：一键发碎碎念</strong>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => {
                  void copyTextToClipboard(`${origin}/api/admin/memos`).then(() =>
                    setNotice({ type: "ok", text: "已复制动态接口地址" }),
                  );
                }}
              >
                <Copy size={12} />
                <span>复制 URL</span>
              </button>
            </div>
            <div className="admin-mono" style={{ fontSize: 11, color: "var(--ink-muted)", marginBottom: 8 }}>
              POST {origin}/api/admin/memos
            </div>
            <pre className="admin-mono" style={{ fontSize: 11, margin: 0, overflowX: "auto" }}>
              {iosMemoPayload}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
