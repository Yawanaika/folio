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

interface TelegramLoginSdk {
  auth: (
    options: {
      bot_id: string;
      request_access?: string | boolean;
      lang?: string;
    },
    callback: (user: TelegramWidgetUser | false | null | undefined) => void,
  ) => void;
}

declare global {
  interface Window {
    Telegram?: {
      Login?: TelegramLoginSdk;
    };
  }
}

const TELEGRAM_OAUTH_ORIGIN = "https://oauth.telegram.org";
const TELEGRAM_SDK_SCRIPT_ID = "folio-telegram-widget-sdk";

function ensureTelegramSdkLoaded() {
  if (typeof document === "undefined") return;
  if (window.Telegram?.Login?.auth) return;
  if (document.getElementById(TELEGRAM_SDK_SCRIPT_ID)) return;
  const script = document.createElement("script");
  script.id = TELEGRAM_SDK_SCRIPT_ID;
  script.src = "https://telegram.org/js/telegram-widget.js?22";
  script.async = true;
  document.head.appendChild(script);
}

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
  if (
    msg.event === "auth_user" &&
    msg.auth_data &&
    typeof msg.auth_data === "object"
  ) {
    const candidate = msg.auth_data as Partial<TelegramWidgetUser>;
    if (candidate.id && candidate.hash && candidate.auth_date) {
      return { kind: "result", user: candidate as TelegramWidgetUser };
    }
  }
  return { kind: "ignore" };
}

async function fetchTelegramAuthDataFallback(
  botId: string,
): Promise<TelegramWidgetUser | null> {
  try {
    const res = await fetch(`${TELEGRAM_OAUTH_ORIGIN}/auth/get`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: `bot_id=${encodeURIComponent(botId)}`,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      user?: Partial<TelegramWidgetUser>;
    } | null;
    const user = data?.user;
    if (user && user.id && user.hash && user.auth_date) {
      return user as TelegramWidgetUser;
    }
    return null;
  } catch {
    return null;
  }
}

export function TelegramLoginButton({
  botId,
  intent,
  returnTo,
  label = "Telegram",
  className = "",
  iconSize = 14,
  onSuccess,
  onRequiresTotp,
  onError,
}: {
  botId?: string;
  intent: OAuthLoginIntent;
  returnTo: string;
  label?: string;
  className?: string;
  iconSize?: number;
  onSuccess?: () => void;
  onRequiresTotp?: (info: {
    provider: string;
    providerLabel: string;
    returnTo: string;
  }) => void;
  onError?: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const mountedRef = useRef(true);
  const cleanupRef = useRef<(() => void) | null>(null);

  const cleanupPopup = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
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
          requiresTotp?: boolean;
          provider?: string;
          providerLabel?: string;
          returnTo?: string;
          error?: { message?: string };
        } | null;
        if (!res.ok) {
          onError?.(data?.error?.message || "Telegram 登录失败，请稍后重试");
          return;
        }
        if (data?.requiresTotp) {
          if (onRequiresTotp) {
            onRequiresTotp({
              provider: data.provider || "telegram",
              providerLabel: data.providerLabel || "Telegram",
              returnTo: data.returnTo || returnTo || "/admin",
            });
          } else {
            window.location.assign(
              new URL("/admin/login", window.location.origin).toString(),
            );
          }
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
    [intent, onError, onRequiresTotp, onSuccess, returnTo],
  );

  function openTelegramPopup() {
    if (busy) return;
    const cleanBotId = (botId ?? "").trim();
    if (!/^\d+$/.test(cleanBotId)) {
      onError?.("Telegram Bot Token 配置无效，请检查后台设置");
      return;
    }

    // Prefer Telegram's official SDK popup flow (handles postMessage + /auth/get fallback)
    if (window.Telegram?.Login?.auth) {
      window.Telegram.Login.auth(
        { bot_id: cleanBotId, request_access: "write" },
        (user) => {
          if (user && user.id && user.hash && user.auth_date) {
            void submitTelegramUser(user);
          }
        },
      );
      return;
    }

    // Fallback when telegram-widget.js hasn't finished loading yet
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
    authUrl.searchParams.set("request_access", "write");
    authUrl.searchParams.set("return_to", window.location.href);

    const popup = window.open(
      authUrl.toString(),
      `telegram_oauth_bot${cleanBotId}`,
      `width=${width},height=${height},left=${left},top=${top},status=0,location=0,menubar=0,toolbar=0`,
    );

    if (!popup) {
      onError?.("浏览器拦截了登录弹窗，请允许本站弹出窗口后重试");
      return;
    }

    popup.focus();

    let settled = false;
    const finish = (user: TelegramWidgetUser | null) => {
      if (settled || !mountedRef.current) return;
      settled = true;
      cleanupPopup();
      if (user) {
        void submitTelegramUser(user);
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== TELEGRAM_OAUTH_ORIGIN) return;
      if (event.source && event.source !== popup) return;
      const parsed = parseTelegramMessage(event.data);
      if (parsed.kind === "ignore") return;
      try {
        popup.close();
      } catch {
        // Ignore cross-origin close errors
      }
      finish(parsed.kind === "result" ? (parsed.user ?? null) : null);
    };

    const closedTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        cleanupPopup();
        void fetchTelegramAuthDataFallback(cleanBotId).then((user) => {
          finish(user);
        });
      }
    }, 150);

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
      onPointerEnter={ensureTelegramSdkLoaded}
      onFocus={ensureTelegramSdkLoaded}
      onClick={() => {
        ensureTelegramSdkLoaded();
        openTelegramPopup();
      }}
    >
      <OAuthProviderIcon provider="telegram" size={iconSize} />
      <span>{busy ? "验证中…" : label}</span>
    </button>
  );
}
