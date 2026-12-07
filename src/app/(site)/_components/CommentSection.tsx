"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { CommentTargetType } from "@/server/db/schema";
import type {
  CommentListResult,
  PublicCommentDto,
} from "@/server/modules/comments/contracts";
import type {
  GithubAuthStatusResponse,
  GithubPublicUser,
} from "@/server/modules/github-auth/contracts";
import { formatEditorialDate } from "./format";

const AUTHOR_STORAGE_KEY = "folio-comment-author";
const GITHUB_USER_CACHE_KEY = "folio_github_user";
const GITHUB_REDIRECT_KEY = "folio_github_redirect";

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

function GithubMarkIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
    </svg>
  );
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
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [items, setItems] = useState<PublicCommentDto[]>(
    initialData?.items ?? [],
  );
  const [total, setTotal] = useState<number>(initialData?.total ?? 0);
  const [loading, setLoading] = useState(!initialData);

  // Auth status (GitHub OAuth & Admin session)
  const [authLoaded, setAuthLoaded] = useState(false);
  const [githubConfigured, setGithubConfigured] = useState(false);
  const [githubUser, setGithubUser] = useState<GithubPublicUser | null>(null);
  const [adminUser, setAdminUser] = useState<{
    displayName: string;
    username: string;
  } | null>(null);

  // Fallback guest fields (only shown when GitHub OAuth is not configured)
  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [authorUrl, setAuthorUrl] = useState("");

  const [content, setContent] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Hydrate GitHub/Admin auth status + guest fallback author
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/auth/github/me", { credentials: "same-origin" })
      .then((res) => (res.ok ? (res.json() as Promise<GithubAuthStatusResponse>) : null))
      .then((data) => {
        if (cancelled) return;
        if (data) {
          setGithubConfigured(Boolean(data.configured));
          setGithubUser(data.user ?? null);
          setAdminUser(data.adminUser ?? null);
          try {
            if (data.user) {
              window.localStorage.setItem(
                GITHUB_USER_CACHE_KEY,
                JSON.stringify(data.user),
              );
            } else {
              window.localStorage.removeItem(GITHUB_USER_CACHE_KEY);
            }
          } catch {
            // Ignore storage errors
          }
        }
        const saved = readSavedAuthor();
        if (saved.name) setAuthorName(saved.name);
        if (saved.email) setAuthorEmail(saved.email);
        if (saved.url) setAuthorUrl(saved.url);
        setAuthLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setAuthLoaded(true);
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

  function rememberGithubRedirect() {
    try {
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      window.sessionStorage.setItem(GITHUB_REDIRECT_KEY, current);
    } catch {
      // Ignore storage errors
    }
  }

  async function handleGithubLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/github/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      try {
        window.localStorage.removeItem(GITHUB_USER_CACHE_KEY);
      } catch {
        // Ignore storage errors
      }
      setGithubUser(null);
    } finally {
      setLoggingOut(false);
    }
  }

  const isSignedIn = Boolean(githubUser || adminUser);
  const needsGithubLogin = authLoaded && githubConfigured && !isSignedIn;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!content.trim()) {
      setFeedback({ type: "error", text: "请先输入评论内容" });
      return;
    }
    if (!isSignedIn && !githubConfigured && !authorName.trim()) {
      setFeedback({ type: "error", text: "请填写昵称" });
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
          ...(isSignedIn
            ? {}
            : {
                authorName: authorName.trim(),
                authorEmail: authorEmail.trim(),
                authorUrl: authorUrl.trim(),
              }),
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

      if (!isSignedIn && !githubConfigured) {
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
          text:
            targetType === "guestbook"
              ? "留言已发布，感谢来访！"
              : "评论已发布。",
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
          {item.authorAvatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.authorAvatar} alt="" loading="lazy" />
          ) : (
            initial
          )}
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
              onClick={() => {
                setReplyTo({ id: item.id, name: item.authorName });
                window.setTimeout(() => textareaRef.current?.focus(), 60);
              }}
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

      {needsGithubLogin ? (
        <div className="comment-login-gate">
          <div className="comment-login-copy">
            <p className="comment-login-title">
              使用 GitHub 登录即可直接{targetType === "guestbook" ? "留言" : "评论"}
            </p>
            <p className="comment-login-desc">
              一次登录全站通用（留言板、文章、碎碎念与照片墙），自动带入头像与主页，无需每次填写资料。
            </p>
          </div>
          <a
            href="/api/auth/github/login"
            className="comment-github-btn"
            onClick={rememberGithubRedirect}
          >
            <GithubMarkIcon />
            <span>使用 GitHub 登录</span>
          </a>
        </div>
      ) : (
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

          {githubUser ? (
            <div className="comment-identity-bar">
              <div className="comment-identity-user">
                <span className="comment-identity-avatar">
                  {githubUser.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={githubUser.avatar} alt={githubUser.login} />
                  ) : (
                    githubUser.login.slice(0, 1).toUpperCase()
                  )}
                </span>
                <span className="comment-identity-name">
                  {githubUser.name || githubUser.login}
                </span>
                <span className="comment-identity-handle">
                  @{githubUser.login}
                </span>
                {adminUser ? (
                  <span className="comment-admin-badge">博主</span>
                ) : null}
              </div>
              <button
                type="button"
                className="comment-logout-btn"
                disabled={loggingOut}
                onClick={() => void handleGithubLogout()}
              >
                {loggingOut ? "退出中…" : "退出登录"}
              </button>
            </div>
          ) : adminUser ? (
            <div className="comment-identity-bar">
              <div className="comment-identity-user">
                <span className="comment-admin-badge">博主</span>
                <span className="comment-identity-name">
                  {adminUser.displayName}
                </span>
                <span className="comment-identity-handle">
                  @{adminUser.username}
                </span>
              </div>
              {githubConfigured ? (
                <a
                  href="/api/auth/github/login"
                  className="comment-logout-btn"
                  onClick={rememberGithubRedirect}
                >
                  绑定 GitHub 账号
                </a>
              ) : null}
            </div>
          ) : (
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
          )}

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
            ref={textareaRef}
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
              ) : githubUser ? (
                "已通过 GitHub 登录，一次授权全站直接发表评论。"
              ) : adminUser ? (
                "当前以博主身份发言。"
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
      )}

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
