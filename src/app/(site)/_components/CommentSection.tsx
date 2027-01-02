"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type SubmitEvent,
} from "react";
import {
  getProviderDisplayName,
  OAuthProviderIcon,
} from "@/components/OAuthProviderIcons";
import { TelegramLoginButton } from "@/components/TelegramLoginButton";
import type { CommentTargetType } from "@/server/db/schema";
import type {
  CommentListResult,
  PublicCommentDto,
} from "@/server/modules/comments/contracts";
import { formatEditorialDate, formatEditorialDateTime } from "./format";
import { useVisitorAuth } from "./VisitorAuthContext";

const AUTHOR_STORAGE_KEY = "folio-comment-author";

interface SavedAuthor {
  name: string;
  email: string;
  url: string;
}

const EMPTY_SAVED_AUTHOR: SavedAuthor = { name: "", email: "", url: "" };
let cachedAuthorRaw: string | null = null;
let cachedAuthorValue: SavedAuthor = EMPTY_SAVED_AUTHOR;

function subscribeSavedAuthor() {
  return () => {};
}

function getServerSavedAuthor(): SavedAuthor {
  return EMPTY_SAVED_AUTHOR;
}

function getClientSavedAuthor(): SavedAuthor {
  if (typeof window === "undefined") {
    return EMPTY_SAVED_AUTHOR;
  }
  try {
    const raw = window.localStorage.getItem(AUTHOR_STORAGE_KEY);
    if (!raw) return EMPTY_SAVED_AUTHOR;
    if (raw === cachedAuthorRaw) return cachedAuthorValue;
    const parsed = JSON.parse(raw) as Partial<SavedAuthor>;
    cachedAuthorRaw = raw;
    cachedAuthorValue = {
      name: typeof parsed.name === "string" ? parsed.name : "",
      email: typeof parsed.email === "string" ? parsed.email : "",
      url: typeof parsed.url === "string" ? parsed.url : "",
    };
    return cachedAuthorValue;
  } catch {
    return EMPTY_SAVED_AUTHOR;
  }
}

function currentReturnTo(): string {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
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
  const onCountChangeRef = useRef(onCountChange);
  useEffect(() => {
    onCountChangeRef.current = onCountChange;
  }, [onCountChange]);

  const [items, setItems] = useState<PublicCommentDto[]>(
    initialData?.items ?? [],
  );
  const [total, setTotal] = useState<number>(initialData?.total ?? 0);
  const [page, setPage] = useState<number>(initialData?.page ?? 1);
  const pageSize = initialData?.size ?? 50;
  const [totalPages, setTotalPages] = useState<number>(
    initialData?.totalPages ?? 0,
  );
  const [loading, setLoading] = useState(!initialData);
  const [loadError, setLoadError] = useState(false);

  // Shared unified OAuth & Admin auth status across all comment instances
  const {
    authLoaded,
    providers,
    allowGuestComments,
    oauthUser,
    adminUser,
    loggingOut,
    ensureLoaded: ensureAuthLoaded,
    refresh: refreshAuthStatus,
    logout: logoutOAuth,
    openLoginModal,
  } = useVisitorAuth();

  // Guest form fields (hydrated from localStorage without setState in effect)
  const savedAuthor = useSyncExternalStore(
    subscribeSavedAuthor,
    getClientSavedAuthor,
    getServerSavedAuthor,
  );
  const [authorNameInput, setAuthorNameInput] = useState<string | null>(null);
  const [authorEmailInput, setAuthorEmailInput] = useState<string | null>(null);
  const [authorUrlInput, setAuthorUrlInput] = useState<string | null>(null);
  const authorName = authorNameInput ?? savedAuthor.name;
  const authorEmail = authorEmailInput ?? savedAuthor.email;
  const authorUrl = authorUrlInput ?? savedAuthor.url;

  const [content, setContent] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string>(
    initialData?.turnstileSiteKey ?? "",
  );
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileBoxRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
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
    let oauthError: string | null = null;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      oauthError = params.get("oauth_error");
      if (oauthError) {
        params.delete("oauth_error");
        const next = params.toString();
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${next ? `?${next}` : ""}${window.location.hash}`,
        );
      }
    }

    void ensureAuthLoaded().then(() => {
      if (!cancelled && oauthError) {
        setFeedback({ type: "error", text: oauthError });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ensureAuthLoaded]);

  const fetchComments = useCallback(
    async (targetPage = page) => {
      try {
        const qs = new URLSearchParams({
          targetType,
          targetId: String(targetId),
          page: String(targetPage),
          size: String(pageSize),
        });
        const res = await fetch(`/api/comments?${qs.toString()}`, {
          credentials: "same-origin",
        });
        if (!res.ok) {
          setLoadError(true);
          return;
        }
        const data = (await res.json()) as CommentListResult;
        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
        setPage(data.page ?? targetPage);
        setTotalPages(data.totalPages ?? 0);
        setLoadError(false);
        if (data.turnstileSiteKey !== undefined) {
          setTurnstileSiteKey(data.turnstileSiteKey);
        }
        onCountChangeRef.current?.(data.total ?? 0);
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    },
    [page, pageSize, targetId, targetType],
  );

  useEffect(() => {
    if (initialData) return;
    let cancelled = false;
    const qs = new URLSearchParams({
      targetType,
      targetId: String(targetId),
      page: "1",
      size: String(pageSize),
    });
    void fetch(`/api/comments?${qs.toString()}`, {
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("load failed"))))
      .then((data: CommentListResult) => {
        if (cancelled) return;
        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
        setPage(data.page ?? 1);
        setTotalPages(data.totalPages ?? 0);
        setLoadError(false);
        if (data.turnstileSiteKey !== undefined) {
          setTurnstileSiteKey(data.turnstileSiteKey);
        }
        onCountChangeRef.current?.(data.total ?? 0);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialData, pageSize, targetId, targetType]);

  async function handleOAuthLogout() {
    const ok = await logoutOAuth();
    if (!ok) {
      setFeedback({ type: "error", text: "退出登录失败，请稍后重试" });
    }
  }

  const isSignedIn = Boolean(oauthUser || adminUser);
  const hasEnabledOAuth = providers.length > 0;
  const mustLoginToComment =
    authLoaded && hasEnabledOAuth && !allowGuestComments && !isSignedIn;

  async function onSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);
    if (!content.trim()) {
      setFeedback({ type: "error", text: "请先输入评论内容" });
      return;
    }
    if (!isSignedIn && !authorName.trim()) {
      setFeedback({ type: "error", text: "请填写昵称" });
      return;
    }

    const resetTurnstile = () => {
      if (!turnstileWidgetIdRef.current) return;
      const win = window as unknown as {
        turnstile?: { reset?: (id: string) => void };
      };
      win.turnstile?.reset?.(turnstileWidgetIdRef.current);
      setTurnstileToken("");
    };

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
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        status?: "approved" | "pending" | "spam";
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        resetTurnstile();
        setFeedback({
          type: "error",
          text: data?.error?.message || "提交失败，请稍后重试",
        });
        return;
      }

      resetTurnstile();

      if (!isSignedIn) {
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

      const wasReply = Boolean(replyTo);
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
        await fetchComments(wasReply ? page : 1);
      }
    } catch {
      resetTurnstile();
      setFeedback({ type: "error", text: "网络异常，请稍后再试" });
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (
      !turnstileSiteKey ||
      adminUser ||
      mustLoginToComment ||
      !turnstileBoxRef.current
    ) {
      return;
    }
    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !turnstileBoxRef.current) return;
      const win = window as unknown as {
        turnstile?: {
          render: (
            el: HTMLElement,
            opts: {
              sitekey: string;
              theme?: "light" | "dark" | "auto";
              callback: (token: string) => void;
              "expired-callback": () => void;
            },
          ) => string;
          remove?: (id: string) => void;
        };
      };
      if (!win.turnstile) return;
      if (turnstileWidgetIdRef.current) {
        win.turnstile.remove?.(turnstileWidgetIdRef.current);
        turnstileWidgetIdRef.current = null;
      }
      const currentTheme =
        document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      turnstileWidgetIdRef.current = win.turnstile.render(
        turnstileBoxRef.current,
        {
          sitekey: turnstileSiteKey,
          theme: currentTheme,
          callback: (token: string) => setTurnstileToken(token),
          "expired-callback": () => setTurnstileToken(""),
        },
      );
    };

    const existingScript = document.getElementById("folio-turnstile-script");
    let attachedScript: HTMLElement | null = null;
    if (existingScript) {
      const win = window as unknown as { turnstile?: unknown };
      if (win.turnstile) {
        renderWidget();
      } else {
        existingScript.addEventListener("load", renderWidget);
        attachedScript = existingScript;
      }
    } else {
      const script = document.createElement("script");
      script.id = "folio-turnstile-script";
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.addEventListener("load", renderWidget);
      attachedScript = script;
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      attachedScript?.removeEventListener("load", renderWidget);
      const win = window as unknown as {
        turnstile?: { remove?: (id: string) => void };
      };
      if (turnstileWidgetIdRef.current) {
        win.turnstile?.remove?.(turnstileWidgetIdRef.current);
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [turnstileSiteKey, adminUser, mustLoginToComment]);

  function renderProviderLoginButtons(compactStyle = false) {
    const returnTo = currentReturnTo();
    return (
      <div className={`comment-oauth-buttons${compactStyle ? " is-compact" : ""}`}>
        {providers.map((item) =>
          item.provider === "telegram" ? (
            <TelegramLoginButton
              key={item.provider}
              botId={item.telegramBotId}
              intent="visitor"
              returnTo={returnTo}
              label={item.label}
              className="comment-oauth-btn"
              onSuccess={() => {
                setFeedback({ type: "ok", text: "已通过 Telegram 登录" });
                void refreshAuthStatus();
              }}
              onError={(msg) => setFeedback({ type: "error", text: msg })}
            />
          ) : (
            <a
              key={item.provider}
              href={`/api/auth/oauth/${item.provider}/login?intent=visitor&returnTo=${encodeURIComponent(returnTo)}`}
              className="comment-oauth-btn"
            >
              <OAuthProviderIcon provider={item.provider} size={14} />
              <span>{item.label}</span>
            </a>
          ),
        )}
      </div>
    );
  }

  function renderItem(item: PublicCommentDto, isReply = false) {
    const initial = item.authorName.trim().slice(0, 1).toUpperCase() || "访";
    const providerLabel = item.authorProvider
      ? getProviderDisplayName(item.authorProvider)
      : "";
    const profileHref = item.authorProfileUrl || "";
    const nameHref =
      item.authorUrl && item.authorUrl !== profileHref
        ? item.authorUrl
        : profileHref;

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
              {nameHref ? (
                <a
                  href={nameHref}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  {item.authorName}
                </a>
              ) : (
                item.authorName
              )}
            </span>

            {item.authorProvider ? (
              profileHref ? (
                <a
                  href={profileHref}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="comment-provider-badge is-link"
                  title={`打开 ${item.authorName} 的 ${providerLabel} 主页`}
                >
                  <OAuthProviderIcon provider={item.authorProvider} size={11} />
                  <span>{providerLabel}</span>
                  <span aria-hidden="true">↗</span>
                </a>
              ) : (
                <span
                  className="comment-provider-badge"
                  title={`通过 ${providerLabel} 登录`}
                >
                  <OAuthProviderIcon provider={item.authorProvider} size={11} />
                  <span>{providerLabel}</span>
                </span>
              )
            ) : null}

            {item.isAdmin ? (
              <span className="comment-admin-badge">博主</span>
            ) : null}

            <time className="comment-time" dateTime={item.createdAt}>
              {formatEditorialDateTime(item.createdAt, formatEditorialDate(item.createdAt))}
            </time>

            <button
              type="button"
              className="comment-reply-trigger"
              onClick={() => {
                setReplyTo({ id: item.id, name: item.authorName });
                if (mustLoginToComment) {
                  openLoginModal({
                    kicker: "COMMENTS",
                    title: "登录后回复评论",
                    reason: `请先登录访客账号，再回复 @${item.authorName}。`,
                    successText: "登录成功，现在可以发表回复",
                  });
                } else {
                  window.setTimeout(() => textareaRef.current?.focus(), 60);
                }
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

      {mustLoginToComment ? (
        <div className="comment-login-gate">
          <div className="comment-login-copy">
            <p className="comment-login-title">
              登录后即可{targetType === "guestbook" ? "留言" : "发表评论"}
            </p>
            <p className="comment-login-desc">
              选择任一平台快捷授权，自动带入头像、昵称与个人主页。
            </p>
            {feedback?.type === "error" ? (
              <p className="comment-feedback-err" style={{ marginTop: 6 }}>
                {feedback.text}
              </p>
            ) : null}
          </div>
          {renderProviderLoginButtons()}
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

          {oauthUser ? (
            <div className="comment-identity-bar">
              <div className="comment-identity-user">
                <span className="comment-identity-avatar">
                  {oauthUser.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={oauthUser.avatar} alt={oauthUser.displayName} />
                  ) : (
                    oauthUser.displayName.slice(0, 1).toUpperCase()
                  )}
                </span>
                <span className="comment-identity-name">
                  {oauthUser.displayName}
                </span>
                <span className="comment-provider-badge">
                  <OAuthProviderIcon provider={oauthUser.provider} size={11} />
                  <span>{getProviderDisplayName(oauthUser.provider)}</span>
                </span>
                {oauthUser.username ? (
                  <span className="comment-identity-handle">
                    @{oauthUser.username}
                  </span>
                ) : null}
                {adminUser ? (
                  <span className="comment-admin-badge">博主</span>
                ) : null}
              </div>
              <button
                type="button"
                className="comment-logout-btn"
                disabled={loggingOut}
                onClick={() => void handleOAuthLogout()}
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
            </div>
          ) : (
            <>
              {hasEnabledOAuth ? (
                <div className="comment-quick-login-bar">
                  <span className="comment-quick-login-label">
                    第三方快捷登录：
                  </span>
                  {renderProviderLoginButtons(true)}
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
                  onChange={(e) => setAuthorNameInput(e.target.value)}
                  aria-label="昵称"
                />
                <input
                  type="email"
                  className="comment-input"
                  placeholder="邮箱（选填，不公开）"
                  maxLength={160}
                  value={authorEmail}
                  onChange={(e) => setAuthorEmailInput(e.target.value)}
                  aria-label="邮箱"
                />
                <input
                  type="url"
                  className="comment-input"
                  placeholder="个人主页（选填 https://）"
                  maxLength={500}
                  value={authorUrl}
                  onChange={(e) => setAuthorUrlInput(e.target.value)}
                  aria-label="个人主页"
                />
              </div>
            </>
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

          {turnstileSiteKey && !adminUser ? (
            <div
              ref={turnstileBoxRef}
              style={{ marginTop: 8, marginBottom: 4 }}
              aria-label="人机验证"
            />
          ) : null}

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
              ) : oauthUser ? (
                `已通过 ${getProviderDisplayName(oauthUser.provider)} 登录，一次授权全站通用。`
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
      ) : loadError && items.length === 0 ? (
        <div className="comment-empty">
          <span>评论加载失败，请稍后重试。</span>{" "}
          <button
            type="button"
            className="comment-reply-trigger"
            onClick={() => {
              setLoading(true);
              setLoadError(false);
              void fetchComments();
            }}
          >
            重新加载
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="comment-empty">
          {targetType === "guestbook"
            ? "留言簿刚刚翻开第一页，欢迎打个招呼。"
            : "暂无评论，来留下第一条回应吧。"}
        </div>
      ) : (
        <>
          <ul className="comment-list">
            {items.map((item) => renderItem(item))}
          </ul>
          {totalPages > 1 ? (
            <nav className="pagination-bar" aria-label="评论分页">
              <span>
                第 {page} / {totalPages} 页
              </span>
              <div className="pagination-links">
                {page > 1 ? (
                  <button
                    type="button"
                    className="comment-reply-trigger"
                    disabled={loading}
                    onClick={() => {
                      setLoading(true);
                      void fetchComments(page - 1);
                    }}
                  >
                    ← 上一页
                  </button>
                ) : null}
                {page < totalPages ? (
                  <button
                    type="button"
                    className="comment-reply-trigger"
                    disabled={loading}
                    onClick={() => {
                      setLoading(true);
                      void fetchComments(page + 1);
                    }}
                  >
                    下一页 →
                  </button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </>
      )}
    </section>
  );
}
