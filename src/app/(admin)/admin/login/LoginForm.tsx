"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type SubmitEvent } from "react";
import { KeyRound } from "lucide-react";
import { OAuthProviderIcon } from "@/components/OAuthProviderIcons";
import { TelegramLoginButton } from "@/components/TelegramLoginButton";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import {
  arrayBufferToBase64Url,
  base64UrlToUint8Array,
  isWebAuthnSupported,
} from "@/lib/webauthn-client";
import type { OAuthPublicProviderInfo } from "@/server/modules/oauth/contracts";

export interface InitialTotpChallenge {
  providerLabel: string | null;
  returnTo: string;
}

export function LoginForm({
  providers = [],
  hasPasskeys = false,
  initialError = null,
  initialTotpChallenge = null,
}: {
  providers?: OAuthPublicProviderInfo[];
  hasPasskeys?: boolean;
  initialError?: string | null;
  initialTotpChallenge?: InitialTotpChallenge | null;
}) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [cookieChallenge, setCookieChallenge] =
    useState<InitialTotpChallenge | null>(initialTotpChallenge);
  const [totpCode, setTotpCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  async function onPasskeyLogin() {
    if (passkeyBusy || submitting) return;
    if (!isWebAuthnSupported()) {
      setError("当前浏览器不支持 Passkey 无密码登录");
      return;
    }
    setPasskeyBusy(true);
    setError(null);
    try {
      const { options } = await adminApi.get<{
        options: {
          challenge: string;
          rpId: string;
          timeout: number;
          userVerification?: UserVerificationRequirement;
          allowCredentials?: Array<{
            type: "public-key";
            id: string;
            transports?: AuthenticatorTransport[];
          }>;
        };
      }>("/api/auth/passkey/login");

      const assertion = (await navigator.credentials.get({
        publicKey: {
          ...options,
          challenge: base64UrlToUint8Array(options.challenge),
          allowCredentials: (options.allowCredentials ?? []).map((item) => ({
            ...item,
            id: base64UrlToUint8Array(item.id),
          })),
        },
      })) as PublicKeyCredential | null;

      if (!assertion) {
        setError("已取消 Passkey 验证");
        return;
      }
      const resp = assertion.response as AuthenticatorAssertionResponse;
      await adminApi.post("/api/auth/passkey/login", {
        credentialId: assertion.id,
        authenticatorData: arrayBufferToBase64Url(resp.authenticatorData),
        clientDataJSON: arrayBufferToBase64Url(resp.clientDataJSON),
        signature: arrayBufferToBase64Url(resp.signature),
      });

      router.replace("/admin");
      router.refresh();
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setError("已取消或超时，未完成 Passkey 验证");
      } else {
        setError(getApiErrorMessage(err, "Passkey 登录失败，请使用密码登录"));
      }
    } finally {
      setPasskeyBusy(false);
    }
  }

  const inTotpStep = Boolean(challengeToken || cookieChallenge);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.has("oauth_error")) {
      params.delete("oauth_error");
      const next = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${next ? `?${next}` : ""}`,
      );
    }
  }, []);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      if (challengeToken || cookieChallenge) {
        const res = await adminApi.post<{ returnTo?: string }>(
          "/api/auth/login",
          challengeToken
            ? { challengeToken, totpCode: totpCode.trim() }
            : { useChallengeCookie: true, totpCode: totpCode.trim() },
        );
        router.replace(res?.returnTo || cookieChallenge?.returnTo || "/admin");
        router.refresh();
        return;
      }

      const res = await adminApi.post<{
        requiresTotp?: boolean;
        challengeToken?: string;
      }>("/api/auth/login", { username, password });

      if (res?.requiresTotp && res.challengeToken) {
        setChallengeToken(res.challengeToken);
        setTotpCode("");
        return;
      }

      router.replace("/admin");
      router.refresh();
    } catch (err) {
      setError(getApiErrorMessage(err, "登录失败，请稍后重试"));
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

        {inTotpStep ? (
          <>
            {cookieChallenge?.providerLabel ? (
              <div
                className="admin-banner admin-banner-ok"
                style={{ marginBottom: 0 }}
              >
                <span>
                  已通过 {cookieChallenge.providerLabel} 验证身份，请输入两步验证码或恢复码完成登录
                </span>
              </div>
            ) : null}

            <div className="admin-field">
              <label className="admin-label" htmlFor="admin-totp">
                两步验证码或一次性恢复码
              </label>
              <input
                id="admin-totp"
                className="admin-input"
                type="text"
                inputMode="text"
                autoCapitalize="characters"
                spellCheck={false}
                autoComplete="one-time-code"
                required
                autoFocus
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="6 位动态码或 XXXX-XXXX 恢复码"
              />
            </div>

            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={submitting}
              style={{ width: "100%", height: 38, marginTop: 4 }}
            >
              {submitting ? "验证中…" : "完成两步验证"}
            </button>
            <button
              type="button"
              className="admin-btn"
              disabled={submitting}
              onClick={async () => {
                if (cookieChallenge) {
                  await adminApi.delete("/api/auth/login").catch(() => {});
                }
                setChallengeToken(null);
                setCookieChallenge(null);
                setTotpCode("");
                setError(null);
              }}
              style={{ width: "100%", height: 36 }}
            >
              返回登录方式选择
            </button>
          </>
        ) : (
          <>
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
              disabled={submitting || passkeyBusy}
              style={{ width: "100%", height: 38, marginTop: 4 }}
            >
              {submitting ? "登录中…" : "登录管理后台"}
            </button>

            {hasPasskeys ? (
              <button
                type="button"
                className="admin-btn"
                disabled={submitting || passkeyBusy}
                onClick={() => void onPasskeyLogin()}
                style={{ width: "100%", height: 38 }}
              >
                <KeyRound size={14} />
                <span>
                  {passkeyBusy
                    ? "请在设备上验证 Passkey…"
                    : "使用 Passkey 无密码登录"}
                </span>
              </button>
            ) : null}
          </>
        )}
      </form>

      {providers.length > 0 && !inTotpStep ? (
        <div className="admin-login-oauth">
          <div className="admin-login-divider">
            <span>或使用已绑定的第三方账号登录</span>
          </div>
          <div
            className="admin-login-oauth-grid"
            data-count={String(providers.length)}
          >
            {providers.map((item) =>
              item.provider === "telegram" ? (
                <TelegramLoginButton
                  key={item.provider}
                  botId={item.telegramBotId}
                  intent="admin"
                  returnTo="/admin"
                  label={item.label}
                  className="admin-btn admin-login-oauth-btn"
                  iconSize={14}
                  onSuccess={() => {
                    router.replace("/admin");
                    router.refresh();
                  }}
                  onRequiresTotp={(info) => {
                    setError(null);
                    setChallengeToken(null);
                    setTotpCode("");
                    setCookieChallenge({
                      providerLabel: info.providerLabel,
                      returnTo: info.returnTo,
                    });
                  }}
                  onError={(msg) => setError(msg)}
                />
              ) : (
                <a
                  key={item.provider}
                  href={`/api/auth/oauth/${item.provider}/login?intent=admin&returnTo=%2Fadmin`}
                  className="admin-btn admin-login-oauth-btn"
                >
                  <OAuthProviderIcon provider={item.provider} size={14} />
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
