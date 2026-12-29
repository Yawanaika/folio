"use client";

import { useEffect, useRef, useState, type SubmitEvent } from "react";

export function FriendApplyForm({
  turnstileSiteKey = "",
}: {
  turnstileSiteKey?: string;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [avatar, setAvatar] = useState("");
  const [description, setDescription] = useState("");
  const [rssUrl, setRssUrl] = useState("");
  const [applicantEmail, setApplicantEmail] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !turnstileSiteKey) return;
    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !turnstileRef.current) return;
      const win = window as unknown as {
        turnstile?: {
          render: (
            el: HTMLElement,
            opts: {
              sitekey: string;
              theme?: "light" | "dark";
              callback: (token: string) => void;
              "expired-callback": () => void;
              "error-callback"?: () => void;
            },
          ) => string;
          reset?: (id: string) => void;
          remove?: (id: string) => void;
        };
      };
      if (!win.turnstile) return;
      if (widgetIdRef.current) {
        win.turnstile.remove?.(widgetIdRef.current);
        widgetIdRef.current = null;
      }
      const theme =
        document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      widgetIdRef.current = win.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        theme,
        callback: (tok) => setTurnstileToken(tok),
        "expired-callback": () => setTurnstileToken(""),
        "error-callback": () => setTurnstileToken(""),
      });
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="challenges.cloudflare.com/turnstile"]',
    );
    if (existing) {
      if ((window as unknown as { turnstile?: unknown }).turnstile) {
        renderWidget();
      } else {
        existing.addEventListener("load", renderWidget, { once: true });
      }
    } else {
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.addEventListener("load", renderWidget, { once: true });
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      const win = window as unknown as {
        turnstile?: { remove?: (id: string) => void };
      };
      if (widgetIdRef.current) {
        win.turnstile?.remove?.(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [open, turnstileSiteKey]);

  function resetTurnstile() {
    setTurnstileToken("");
    const win = window as unknown as {
      turnstile?: { reset?: (id: string) => void };
    };
    if (widgetIdRef.current) {
      win.turnstile?.reset?.(widgetIdRef.current);
    }
  }

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    if (turnstileSiteKey && !turnstileToken) {
      setFeedback({ type: "error", text: "请先完成下方人机验证。" });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/friends/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          url: url.trim(),
          avatar: avatar.trim(),
          description: description.trim(),
          rssUrl: rssUrl.trim(),
          applicantEmail: applicantEmail.trim(),
          honeypot,
          turnstileToken,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        if (turnstileSiteKey) resetTurnstile();
        setFeedback({
          type: "error",
          text: data?.error?.message || "提交申请失败，请稍后重试。",
        });
        return;
      }
      setName("");
      setUrl("");
      setAvatar("");
      setDescription("");
      setRssUrl("");
      setApplicantEmail("");
      if (turnstileSiteKey) resetTurnstile();
      setFeedback({
        type: "ok",
        text: data?.message || "友链申请已提交，审核通过后将展示在本页。",
      });
    } catch {
      if (turnstileSiteKey) resetTurnstile();
      setFeedback({ type: "error", text: "网络请求失败，请稍后重试。" });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="friend-apply-section" aria-label="自助申请友链">
      <div className="friend-apply-head">
        <div>
          <h2 className="friend-apply-title">自助申请交换友链</h2>
          <p className="friend-apply-desc">
            若你的站点已添加本站链接，可在此直接提交信息，进入后台待审队列。
          </p>
        </div>
        <button
          type="button"
          className="newsletter-box-btn"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          {open ? "收起申请表单" : "填写友链申请"}
        </button>
      </div>

      {open ? (
        <form onSubmit={onSubmit} className="friend-apply-form">
          <div className="friend-apply-grid">
            <label className="friend-apply-field">
              <span>站点名称 *</span>
              <input
                className="friend-apply-input"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：山海书房"
              />
            </label>
            <label className="friend-apply-field">
              <span>站点链接 *</span>
              <input
                type="url"
                className="friend-apply-input"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com"
              />
            </label>
            <label className="friend-apply-field">
              <span>头像 / 图标 URL（选填）</span>
              <input
                type="url"
                className="friend-apply-input"
                value={avatar}
                onChange={(e) => setAvatar(e.target.value)}
                placeholder="https://example.com/avatar.png"
              />
            </label>
            <label className="friend-apply-field">
              <span>RSS / Atom 地址（选填，用于邻里朋友圈）</span>
              <input
                type="url"
                className="friend-apply-input"
                value={rssUrl}
                onChange={(e) => setRssUrl(e.target.value)}
                placeholder="https://example.com/rss.xml"
              />
            </label>
            <label className="friend-apply-field friend-apply-span-2">
              <span>一句话简介 *</span>
              <input
                className="friend-apply-input"
                required
                maxLength={300}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="简短介绍你的站点主题与风格…"
              />
            </label>
            <label className="friend-apply-field friend-apply-span-2">
              <span>联系邮箱（选填，仅站长可见）</span>
              <input
                type="email"
                className="friend-apply-input"
                value={applicantEmail}
                onChange={(e) => setApplicantEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </label>
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              style={{ display: "none" }}
            />
          </div>

          {turnstileSiteKey ? (
            <div ref={turnstileRef} style={{ marginTop: 12 }} />
          ) : null}

          <div style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 12 }}>
            <button
              type="submit"
              className="newsletter-box-btn"
              disabled={submitting}
            >
              {submitting ? "提交中…" : "提交友链申请"}
            </button>
          </div>
        </form>
      ) : null}

      {feedback ? (
        <p
          className={`newsletter-box-feedback ${feedback.type === "ok" ? "is-ok" : "is-error"}`}
        >
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}
