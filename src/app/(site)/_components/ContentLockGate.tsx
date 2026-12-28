"use client";

import { useRouter } from "next/navigation";
import { useState, type SubmitEvent } from "react";
import { Lock } from "lucide-react";
import type { ContentVisibility } from "@/server/db/schema";
import { useVisitorAuth } from "./VisitorAuthContext";

interface ContentLockGateProps {
  targetType: "post" | "memo" | "album";
  targetId: number;
  visibility: ContentVisibility;
  title?: string;
  hint?: string;
  compact?: boolean;
  onUnlocked?: () => void;
}

export function ContentLockGate({
  targetType,
  targetId,
  visibility,
  title,
  hint,
  compact = false,
  onUnlocked,
}: ContentLockGateProps) {
  const router = useRouter();
  const { openLoginModal } = useVisitorAuth();
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/content/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          targetType,
          targetId,
          password: password.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        unlocked?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setError(data?.error?.message || "暗号不正确，请再试一次");
        return;
      }
      setPassword("");
      if (onUnlocked) {
        onUnlocked();
      } else {
        router.refresh();
      }
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className={`content-lock-gate${compact ? " is-compact" : ""}`}
      aria-label="内容访问验证"
    >
      <div className="content-lock-seal" aria-hidden="true">
        <Lock size={compact ? 16 : 20} strokeWidth={1.75} />
      </div>

      <div className="content-lock-body">
        <div className="content-lock-kicker">
          {visibility === "auth" ? "MEMBERS ONLY" : "SEALED NOTE"}
        </div>
        {title && !compact ? (
          <h2 className="content-lock-title">{title}</h2>
        ) : null}
        <p className="content-lock-desc">
          {targetType === "album"
            ? visibility === "auth"
              ? "此本影集仅对已登录访客开放浏览。"
              : "此本私密影集已加封暗号，输入正确暗号即可启封浏览。"
            : visibility === "auth"
              ? "此篇内容仅对已登录访客开放阅读。"
              : "此篇内容已加封暗号，输入正确暗号即可启封阅读。"}
        </p>
        {hint ? (
          <p className="content-lock-hint">提示：{hint}</p>
        ) : null}

        {visibility === "auth" ? (
          <button
            type="button"
            className="content-lock-btn"
            onClick={() =>
              openLoginModal({
                kicker: "MEMBERS ONLY",
                title: "登录后解锁阅读",
                reason: "此篇内容仅对已登录访客开放，登录后即可自动解锁查看。",
                successText: "登录成功，正在为你解锁内容…",
                onSignedIn: () => {
                  if (onUnlocked) {
                    onUnlocked();
                  } else {
                    router.refresh();
                  }
                },
              })
            }
          >
            登录访客账号解锁阅读
          </button>
        ) : (
          <form onSubmit={onSubmit} className="content-lock-form">
            <input
              type="password"
              className="content-lock-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入访问暗号…"
              autoComplete="off"
              required
            />
            <button
              type="submit"
              className="content-lock-btn"
              disabled={submitting}
            >
              {submitting ? "验证中…" : "启封阅读"}
            </button>
          </form>
        )}

        {error ? <p className="content-lock-error">{error}</p> : null}
      </div>
    </section>
  );
}
