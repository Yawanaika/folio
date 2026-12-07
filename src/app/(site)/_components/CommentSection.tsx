"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { CommentTargetType } from "@/server/db/schema";
import type {
  CommentListResult,
  PublicCommentDto,
} from "@/server/modules/comments/contracts";
import { formatEditorialDate } from "./format";

const AUTHOR_STORAGE_KEY = "folio-comment-author";

interface SavedAuthor {
  name: string;
  email: string;
  url: string;
}

function readSavedAuthor(): SavedAuthor {
  if (typeof window === "undefined") {
    return { name: "", email: "", url: "" };
  }
  try {
    const raw = window.localStorage.getItem(AUTHOR_STORAGE_KEY);
    if (!raw) return { name: "", email: "", url: "" };
    const parsed = JSON.parse(raw) as Partial<SavedAuthor>;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      email: typeof parsed.email === "string" ? parsed.email : "",
      url: typeof parsed.url === "string" ? parsed.url : "",
    };
  } catch {
    return { name: "", email: "", url: "" };
  }
}

function formatCommentTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatEditorialDate(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${y}.${m}.${day} ${hh}:${mm}`;
}

export interface CommentSectionProps {
  targetType: CommentTargetType;
  targetId?: number;
  title?: string;
  placeholder?: string;
  compact?: boolean;
  initialData?: CommentListResult;
  onCountChange?: (total: number) => void;
}

export function CommentSection({
  targetType,
  targetId = 0,
  title,
  placeholder,
  compact = false,
  initialData,
  onCountChange,
}: CommentSectionProps) {
  const [items, setItems] = useState<PublicCommentDto[]>(
    initialData?.items ?? [],
  );
  const [total, setTotal] = useState<number>(initialData?.total ?? 0);
  const [loading, setLoading] = useState(!initialData);

  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [authorUrl, setAuthorUrl] = useState("");
  const [content, setContent] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const saved = readSavedAuthor();
      if (saved.name) setAuthorName(saved.name);
      if (saved.email) setAuthorEmail(saved.email);
      if (saved.url) setAuthorUrl(saved.url);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchComments = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        targetType,
        targetId: String(targetId),
      });
      const res = await fetch(`/api/comments?${qs.toString()}`, {
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const data = (await res.json()) as CommentListResult;
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      onCountChange?.(data.total ?? 0);
    } finally {
      setLoading(false);
    }
  }, [onCountChange, targetId, targetType]);

  useEffect(() => {
    if (initialData) return;
    let cancelled = false;
    const qs = new URLSearchParams({
      targetType,
      targetId: String(targetId),
    });
    void fetch(`/api/comments?${qs.toString()}`, {
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CommentListResult | null) => {
        if (cancelled) return;
        if (data) {
          setItems(data.items ?? []);
          setTotal(data.total ?? 0);
          onCountChange?.(data.total ?? 0);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialData, onCountChange, targetId, targetType]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!authorName.trim() || !content.trim()) {
      setFeedback({ type: "error", text: "请填写昵称和评论内容" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          targetType,
          targetId,
          parentId: replyTo?.id ?? null,
          authorName: authorName.trim(),
          authorEmail: authorEmail.trim(),
          authorUrl: authorUrl.trim(),
          content: content.trim(),
          honeypot,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        status?: "approved" | "pending" | "spam";
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data?.error?.message || "提交失败，请稍后重试",
        });
        return;
      }

      try {
        window.localStorage.setItem(
          AUTHOR_STORAGE_KEY,
          JSON.stringify({
            name: authorName.trim(),
            email: authorEmail.trim(),
            url: authorUrl.trim(),
          }),
        );
      } catch {
        // Ignore storage errors
      }

      setContent("");
      setReplyTo(null);
      if (data?.status === "pending") {
        setFeedback({
          type: "ok",
          text: "已收到你的留言，经博主审核后展示。",
        });
      } else {
        setFeedback({
          type: "ok",
          text: targetType === "guestbook" ? "留言已发布，感谢来访！" : "评论已发布。",
        });
        await fetchComments();
      }
    } catch {
      setFeedback({ type: "error", text: "网络异常，请稍后再试" });
    } finally {
      setSubmitting(false);
    }
  }

  function renderItem(item: PublicCommentDto, isReply = false) {
    const initial = item.authorName.trim().slice(0, 1).toUpperCase() || "访";
    return (
      <li
        key={item.id}
        className={`comment-item${isReply ? " is-reply" : ""}`}
      >
        <div className="comment-avatar" aria-hidden="true">
          {initial}
        </div>
        <div className="comment-body">
          <div className="comment-meta">
            <span className="comment-author">
              {item.authorUrl ? (
                <a
                  href={item.authorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {item.authorName} ↗
                </a>
              ) : (
                item.authorName
              )}
            </span>
            {item.isAdmin ? (
              <span className="comment-admin-badge">博主</span>
            ) : null}
            <time className="comment-time" dateTime={item.createdAt}>
              {formatCommentTime(item.createdAt)}
            </time>
            <button
              type="button"
              className="comment-reply-trigger"
              onClick={() =>
                setReplyTo({ id: item.id, name: item.authorName })
              }
            >
              回复
            </button>
          </div>
          <p className="comment-text">{item.content}</p>
          {item.replies.length > 0 ? (
            <ul className="comment-replies">
              {item.replies.map((rep) => renderItem(rep, true))}
            </ul>
          ) : null}
        </div>
      </li>
    );
  }

  return (
    <section
      className={`comments-block${compact ? " compact" : ""}`}
      aria-label={title || "评论区"}
    >
      {!compact ? (
        <h2 className="section-heading">
          <span>{title || "评论与交流"}</span>
          <span className="section-more">共 {total} 条</span>
        </h2>
      ) : (
        <div className="comments-compact-head">
          <span>{title || "评论"}</span>
          <span>{total} 条</span>
        </div>
      )}

      <form className="comment-form" onSubmit={onSubmit}>
        {replyTo ? (
          <div className="comment-replying-bar">
            <span>正在回复 @{replyTo.name}</span>
            <button
              type="button"
              className="comment-reply-cancel"
              onClick={() => setReplyTo(null)}
            >
              取消回复
            </button>
          </div>
        ) : null}

        <div className="comment-author-grid">
          <input
            type="text"
            className="comment-input"
            placeholder="昵称 *"
            required
            maxLength={40}
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            aria-label="昵称"
          />
          <input
            type="email"
            className="comment-input"
            placeholder="邮箱（选填，不公开）"
            maxLength={160}
            value={authorEmail}
            onChange={(e) => setAuthorEmail(e.target.value)}
            aria-label="邮箱"
          />
          <input
            type="url"
            className="comment-input"
            placeholder="个人主页（选填 https://）"
            maxLength={500}
            value={authorUrl}
            onChange={(e) => setAuthorUrl(e.target.value)}
            aria-label="个人主页"
          />
        </div>

        {/* Honeypot anti-spam trap */}
        <input
          type="text"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          style={{
            position: "absolute",
            left: "-9999px",
            width: 1,
            height: 1,
            opacity: 0,
            pointerEvents: "none",
          }}
        />

        <textarea
          className="comment-textarea"
          rows={compact ? 2 : 3}
          maxLength={2000}
          required
          placeholder={
            placeholder ||
            (replyTo
              ? `回复 @${replyTo.name}…`
              : targetType === "guestbook"
                ? "留下你的足迹、问候或想法…"
                : "写下你的想法与讨论…")
          }
          value={content}
          onChange={(e) => setContent(e.target.value)}
          aria-label="评论内容"
        />

        <div className="comment-form-footer">
          <span className="comment-form-hint">
            {feedback ? (
              <span
                className={
                  feedback.type === "error"
                    ? "comment-feedback-err"
                    : "comment-feedback-ok"
                }
              >
                {feedback.text}
              </span>
            ) : (
              "友善交流，邮箱仅用于博主辨识与联系，不会对外展示。"
            )}
          </span>
          <button
            type="submit"
            className="comment-submit-btn"
            disabled={submitting}
          >
            {submitting
              ? "提交中…"
              : targetType === "guestbook"
                ? "留下一句"
                : "发表评论"}
          </button>
        </div>
      </form>

      {loading ? (
        <div className="comment-empty">正在加载评论…</div>
      ) : items.length === 0 ? (
        <div className="comment-empty">
          {targetType === "guestbook"
            ? "留言簿刚刚翻开第一页，欢迎打个招呼。"
            : "暂无评论，来留下第一条回应吧。"}
        </div>
      ) : (
        <ul className="comment-list">{items.map((item) => renderItem(item))}</ul>
      )}
    </section>
  );
}
