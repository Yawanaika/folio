"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { OAuthLoginIntent } from "@/server/modules/oauth/contracts";
import { OAuthProviderIcon } from "./OAuthProviderIcons";

interface TelegramWidgetUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

declare global {
  interface Window {
    [key: `__folioTelegramAuth_${string}`]:
      | ((user: TelegramWidgetUser) => void)
      | undefined;
  }
}

export function TelegramLoginButton({
  botUsername,
  intent,
  returnTo,
  label = "Telegram",
  className = "",
  onSuccess,
  onError,
}: {
  botUsername: string;
  intent: OAuthLoginIntent;
  returnTo: string;
  label?: string;
  className?: string;
  onSuccess?: () => void;
  onError?: (message: string) => void;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !botUsername || !containerRef.current) return;
    const callbackName = `__folioTelegramAuth_${uid}` as const;

    window[callbackName] = async (user: TelegramWidgetUser) => {
      setBusy(true);
      try {
        const res = await fetch("/api/auth/oauth/telegram/callback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            payload: user,
            intent,
            returnTo,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          returnTo?: string;
          error?: { message?: string };
        } | null;
        if (!res.ok) {
          onError?.(data?.error?.message || "Telegram 登录失败，请稍后重试");
          return;
        }
        setOpen(false);
        if (onSuccess) {
          onSuccess();
        } else {
          window.location.assign(data?.returnTo || returnTo || "/");
        }
      } catch {
        onError?.("网络异常，无法完成 Telegram 登录");
      } finally {
        setBusy(false);
      }
    };

    const host = containerRef.current;
    host.innerHTML = "";
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.setAttribute("data-telegram-login", botUsername.replace(/^@/, ""));
    script.setAttribute("data-size", "medium");
    script.setAttribute("data-userpic", "false");
    script.setAttribute("data-onauth", `${callbackName}(user)`);
    script.setAttribute("data-request-access", "write");
    host.appendChild(script);

    return () => {
      delete window[callbackName];
      host.innerHTML = "";
    };
  }, [botUsername, intent, onError, onSuccess, open, returnTo, uid]);

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
      >
        <OAuthProviderIcon provider="telegram" size={14} />
        <span>{busy ? "验证中…" : label}</span>
      </button>
      {open ? (
        <span
          ref={containerRef}
          style={{ display: "inline-flex", alignItems: "center", minHeight: 28 }}
        />
      ) : null}
    </span>
  );
}
