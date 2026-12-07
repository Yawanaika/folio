"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const REDIRECT_STORAGE_KEY = "folio_github_redirect";
const USER_CACHE_KEY = "folio_github_user";

function safeRedirectPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/guestbook";
  }
  return raw;
}

export default function GithubAuthCallbackPage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    let redirectTo = "/guestbook";
    try {
      redirectTo = safeRedirectPath(
        window.sessionStorage.getItem(REDIRECT_STORAGE_KEY),
      );
      window.sessionStorage.removeItem(REDIRECT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }

    void fetch("/api/auth/github/me", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: unknown } | null) => {
        if (!active) return;
        try {
          if (data?.user) {
            window.localStorage.setItem(
              USER_CACHE_KEY,
              JSON.stringify(data.user),
            );
          } else {
            window.localStorage.removeItem(USER_CACHE_KEY);
          }
        } catch {
          // Ignore storage errors
        }
      })
      .catch(() => {
        // Ignore transient errors
      })
      .finally(() => {
        if (active) router.replace(redirectTo);
      });

    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div
      style={{
        minHeight: "60vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "system-ui, sans-serif",
        fontSize: "0.95rem",
        color: "#6e6a63",
      }}
    >
      正在完成 GitHub 登录并跳转回原页面…
    </div>
  );
}
