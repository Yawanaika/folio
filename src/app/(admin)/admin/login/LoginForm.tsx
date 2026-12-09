"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { OAuthProviderIcon } from "@/components/OAuthProviderIcons";
import { TelegramLoginButton } from "@/components/TelegramLoginButton";
import { adminApi, ApiClientError } from "@/lib/admin-api";
import type { OAuthPublicProviderInfo } from "@/server/modules/oauth/contracts";

export function LoginForm({
  providers = [],
}: {
  providers?: OAuthPublicProviderInfo[];
}) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("oauth_error");
    if (oauthError) {
      setError(oauthError);
      params.delete("oauth_error");
      const next = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${next ? `?${next}` : ""}`,
      );
    }
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await adminApi.post("/api/auth/login", { username, password });
      router.replace("/admin");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "登录失败，请稍后重试",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <form
        onSubmit={onSubmit}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        {error ? (
          <div
            className="admin-banner admin-banner-error"
            style={{ marginBottom: 0 }}
          >
            <span>{error}</span>
          </div>
        ) : null}

        <div className="admin-field">
          <label className="admin-label" htmlFor="admin-username">
            用户名
          </label>
          <input
            id="admin-username"
            className="admin-input"
            type="text"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="admin"
          />
        </div>

        <div className="admin-field">
          <label className="admin-label" htmlFor="admin-password">
            密码
          </label>
          <input
            id="admin-password"
            className="admin-input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
          />
        </div>

        <button
          type="submit"
          className="admin-btn admin-btn-primary"
          disabled={submitting}
          style={{ width: "100%", height: 38, marginTop: 4 }}
        >
          {submitting ? "登录中…" : "登录管理后台"}
        </button>
      </form>

      {providers.length > 0 ? (
        <div
          style={{
            paddingTop: 14,
            borderTop: "1px dashed var(--border-strong)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div
            className="admin-help"
            style={{ textAlign: "center", fontSize: 12 }}
          >
            或使用已绑定的第三方账号登录
          </div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 8,
            }}
          >
            {providers.map((item) =>
              item.provider === "telegram" && item.telegramBotUsername ? (
                <TelegramLoginButton
                  key={item.provider}
                  botUsername={item.telegramBotUsername}
                  intent="admin"
                  returnTo="/admin"
                  label={item.label}
                  className="admin-btn admin-btn-sm"
                  onSuccess={() => {
                    router.replace("/admin");
                    router.refresh();
                  }}
                  onError={(msg) => setError(msg)}
                />
              ) : (
                <a
                  key={item.provider}
                  href={`/api/auth/oauth/${item.provider}/login?intent=admin&returnTo=%2Fadmin`}
                  className="admin-btn admin-btn-sm"
                >
                  <OAuthProviderIcon provider={item.provider} size={13} />
                  <span>{item.label}</span>
                </a>
              ),
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
