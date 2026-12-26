"use client";

import { useState, type SubmitEvent } from "react";
import { Mail } from "lucide-react";

export function NewsletterSubscribeBox({
  compact = false,
}: {
  compact?: boolean;
}) {
  const [email, setEmail] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email.trim() || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), honeypot }),
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data?.error?.message || "订阅请求失败，请稍后重试",
        });
        return;
      }
      setEmail("");
      setFeedback({
        type: "ok",
        text: data?.message || "确认邮件已发送，请查收收件箱完成订阅。",
      });
    } catch {
      setFeedback({ type: "error", text: "网络请求失败，请稍后重试" });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className={`newsletter-box${compact ? " is-compact" : ""}`}
      aria-label="邮件订阅新文章"
    >
      <div className="newsletter-box-head">
        <div className="newsletter-box-kicker">
          <Mail size={13} aria-hidden="true" />
          <span>DISPATCH · 邮件订阅</span>
        </div>
        <h2 className="newsletter-box-title">新文发布时，寄一封信给你</h2>
        <p className="newsletter-box-desc">
          低频推送、不发广告，需邮箱双确认，每封信底部随时可一键退订；也支持{" "}
          <a href="/rss.xml">RSS</a> 与 <a href="/feed.json">JSON Feed</a>。
        </p>
      </div>

      <form onSubmit={onSubmit} className="newsletter-box-form">
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          className="sr-only"
          aria-hidden="true"
        />
        <input
          type="email"
          className="newsletter-box-input"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="输入你的邮箱地址…"
          required
        />
        <button
          type="submit"
          className="newsletter-box-btn"
          disabled={submitting}
        >
          {submitting ? "发送中…" : "订阅"}
        </button>
      </form>

      {feedback ? (
        <p className={`newsletter-box-feedback is-${feedback.type}`}>
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}
