"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OAuthLoginIntent } from "@/server/modules/oauth/contracts";
import { OAuthProviderIcon } from "./OAuthProviderIcons";

interface TelegramWidgetUser {
  id: number | string;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number | string;
  hash: string;
}

const TELEGRAM_OAUTH_ORIGIN = "https://oauth.telegram.org";

function parseTelegramMessage(raw: unknown): {
  kind: "result" | "cancelled" | "ignore";
  user?: TelegramWidgetUser;
} {
  let payload: unknown = raw;
  if (typeof raw === "string") {
    try {
      payload = JSON.parse(raw);
    } catch {
      return { kind: "ignore" };
    }
  }
  if (!payload || typeof payload !== "object") {
    return { kind: "ignore" };
  }
  const msg = payload as Record<string, unknown>;
  if (msg.event === "auth_result") {
    const result = msg.result;
    if (!result || typeof result !== "object") {
      return { kind: "cancelled" };
    }
    const candidate = result as Partial<TelegramWidgetUser>;
    if (candidate.id && candidate.hash && candidate.auth_date) {
      return { kind: "result", user: candidate as TelegramWidgetUser };
    }
    return { kind: "cancelled" };
  }
  if (msg.event === "auth_user" && msg.auth_data && typeof msg.auth_data === "object") {
    const candidate = msg.auth_data as Partial<TelegramWidgetUser>;
    if (candidate.id && candidate.hash && candidate.auth_date) {
      return { kind: "result", user: candidate as TelegramWidgetUser };
    }
  }
  return { kind: "ignore" };
}

export function TelegramLoginButton({
  botId,
  intent,
  returnTo,
  label = "Telegram",
  className = "",
  iconSize = 14,
  onSuccess,
  onError,
}: {
  botId?: string;
  botUsername?: string;
  intent: OAuthLoginIntent;
  returnTo: string;
  label?: string;
  className?: string;
  iconSize?: number;
  onSuccess?: () => void;
  onError?: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  const cleanupPopup = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cleanupPopup();
    };
  }, [cleanupPopup]);

  const submitTelegramUser = useCallback(
    async (user: TelegramWidgetUser) => {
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
    },
    [intent, onError, onSuccess, returnTo],
  );

  function openTelegramPopup() {
    if (busy) return;
    const cleanBotId = (botId ?? "").trim();
    if (!/^\d+$/.test(cleanBotId)) {
      onError?.("Telegram Bot Token 配置无效，请检查后台设置");
      return;
    }

    cleanupPopup();

    const width = 550;
    const height = 470;
    const dualScreenLeft = window.screenLeft ?? window.screenX ?? 0;
    const dualScreenTop = window.screenTop ?? window.screenY ?? 0;
    const viewportWidth =
      window.innerWidth || document.documentElement.clientWidth || screen.width;
    const viewportHeight =
      window.innerHeight || document.documentElement.clientHeight || screen.height;
    const left = Math.max(0, Math.round(dualScreenLeft + (viewportWidth - width) / 2));
    const top = Math.max(0, Math.round(dualScreenTop + (viewportHeight - height) / 2));

    const authUrl = new URL(`${TELEGRAM_OAUTH_ORIGIN}/auth`);
    authUrl.searchParams.set("bot_id", cleanBotId);
    authUrl.searchParams.set("origin", window.location.origin);
    authUrl.searchParams.set("embed", "1");
    authUrl.searchParams.set("request_access", "write");
    authUrl.searchParams.set("return_to", window.location.href);

    const popup = window.open(
      authUrl.toString(),
      "folio_telegram_oauth",
      `width=${width},height=${height},left=${left},top=${top},status=no,location=no,menubar=no,toolbar=no,resizable=yes,scrollbars=yes`,
    );

    if (!popup) {
      onError?.("浏览器拦截了登录弹窗，请允许本站弹出窗口后重试");
      return;
    }

    popup.focus();

    let settled = false;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== TELEGRAM_OAUTH_ORIGIN) return;
      if (event.source && event.source !== popup) return;
      const parsed = parseTelegramMessage(event.data);
      if (parsed.kind === "ignore") return;
      settled = true;
      cleanupPopup();
      try {
        popup.close();
      } catch {
        // Ignore cross-origin close errors
      }
      if (parsed.kind === "result" && parsed.user) {
        void submitTelegramUser(parsed.user);
      }
    };

    const closedTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        cleanupPopup();
      }
    }, 400);

    window.addEventListener("message", onMessage);
    cleanupRef.current = () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(closedTimer);
    };
  }

  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={openTelegramPopup}
    >
      <OAuthProviderIcon provider="telegram" size={iconSize} />
      <span>{busy ? "验证中…" : label}</span>
    </button>
  );
}
