"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SubmitEvent,
} from "react";
import { Link2, Save, Trash2 } from "lucide-react";
import { OAuthProviderIcon } from "@/components/OAuthProviderIcons";
import { TelegramLoginButton } from "@/components/TelegramLoginButton";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import type {
  OAuthAdminBindingDto,
  OAuthProvider,
  OAuthProviderSettingsView,
} from "@/server/modules/oauth/contracts";

const PROVIDER_HINTS: Record<
  OAuthProvider,
  {
    idLabel: string;
    idPlaceholder: string;
    secretLabel: string;
    secretPlaceholder: string;
    guide: string;
  }
> = {
  github: {
    idLabel: "Client ID",
    idPlaceholder: "Ov23li...",
    secretLabel: "Client Secret",
    secretPlaceholder: "粘贴 GitHub OAuth App 的 Client Secret",
    guide: "GitHub Settings → Developer settings → OAuth Apps",
  },
  google: {
    idLabel: "Client ID",
    idPlaceholder: "123456-xxxx.apps.googleusercontent.com",
    secretLabel: "Client Secret",
    secretPlaceholder: "GOCSPX-...",
    guide: "Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client ID",
  },
  x: {
    idLabel: "Client ID",
    idPlaceholder: "X OAuth 2.0 Client ID",
    secretLabel: "Client Secret",
    secretPlaceholder: "X OAuth 2.0 Client Secret",
    guide: "X Developer Portal → User authentication settings（OAuth 2.0 Web App，自动启用 PKCE）",
  },
  telegram: {
    idLabel: "Bot 用户名（不含 @）",
    idPlaceholder: "my_folio_bot",
    secretLabel: "Bot Token",
    secretPlaceholder: "123456789:AAH...",
    guide: "在 @BotFather 执行 /setdomain 绑定本站域名（如 blog.yawanaika.com）",
  },
  linuxdo: {
    idLabel: "Client ID",
    idPlaceholder: "LINUX DO Connect Client ID",
    secretLabel: "Client Secret",
    secretPlaceholder: "LINUX DO Connect Client Secret",
    guide: "在 connect.linux.do 创建应用并配置回调地址",
  },
  steam: {
    idLabel: "",
    idPlaceholder: "",
    secretLabel: "Steam Web API Key",
    secretPlaceholder: "粘贴 Steam Web API Key（32 位十六进制）",
    guide:
      "Steam 使用 OpenID 2.0 无需 Client ID；在 steamcommunity.com/dev/apikey 申请 Web API Key 用于拉取昵称与头像",
  },
};

export function OAuthSettingsPanel({
  initialProviders,
  initialBindings,
  onNotice,
}: {
  initialProviders: OAuthProviderSettingsView[];
  initialBindings: OAuthAdminBindingDto[];
  onNotice: (notice: { type: "ok" | "error"; text: string }) => void;
}) {
  const router = useRouter();
  const [providers, setProviders] =
    useState<OAuthProviderSettingsView[]>(initialProviders);
  const [bindings, setBindings] =
    useState<OAuthAdminBindingDto[]>(initialBindings);
  const [activeProvider, setActiveProvider] = useState<OAuthProvider>("github");
  const activeProviderRef = useRef<OAuthProvider>(activeProvider);
  useEffect(() => {
    activeProviderRef.current = activeProvider;
  }, [activeProvider]);

  const current =
    providers.find((p) => p.provider === activeProvider) ?? providers[0]!;
  const [enabled, setEnabled] = useState(current.enabled);
  const [clientId, setClientId] = useState(current.clientId);
  const [clientSecret, setClientSecret] = useState("");
  const [clearClientSecret, setClearClientSecret] = useState(false);
  const [callbackUrl, setCallbackUrl] = useState(current.callbackUrl);
  const [saving, setSaving] = useState(false);
  const [unbindingId, setUnbindingId] = useState<number | null>(null);

  const applyProviderToForm = useCallback((item: OAuthProviderSettingsView) => {
    setEnabled(item.enabled);
    setClientId(item.clientId);
    setClientSecret("");
    setClearClientSecret(false);
    setCallbackUrl(item.callbackUrl);
  }, []);

  function selectProvider(provider: OAuthProvider) {
    setActiveProvider(provider);
    activeProviderRef.current = provider;
    const found = providers.find((p) => p.provider === provider);
    if (found) {
      applyProviderToForm(found);
    }
  }

  const refreshAll = useCallback(async () => {
    try {
      const res = await adminApi.get<{
        providers: OAuthProviderSettingsView[];
        bindings: OAuthAdminBindingDto[];
      }>("/api/admin/oauth");
      setProviders(res.providers);
      setBindings(res.bindings);
      const found = res.providers.find(
        (p) => p.provider === activeProviderRef.current,
      );
      if (found) {
        applyProviderToForm(found);
      }
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "刷新第三方登录配置失败"),
      });
    }
  }, [applyProviderToForm, onNotice]);

  // Display callback feedback when returning from admin binding flow
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const bound = params.get("oauth_bound");
    const err = params.get("oauth_error");
    if (bound) {
      onNotice({ type: "ok", text: `已成功将 ${bound} 账号绑定到当前管理员` });
      params.delete("oauth_bound");
      const next = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${next ? `?${next}` : ""}#oauth`,
      );
      let cancelled = false;
      void adminApi
        .get<{
          providers: OAuthProviderSettingsView[];
          bindings: OAuthAdminBindingDto[];
        }>("/api/admin/oauth")
        .then((res) => {
          if (cancelled) return;
          setProviders(res.providers);
          setBindings(res.bindings);
          const found = res.providers.find(
            (p) => p.provider === activeProviderRef.current,
          );
          if (found) {
            applyProviderToForm(found);
          }
        })
        .catch((fetchErr) => {
          if (!cancelled) {
            onNotice({
              type: "error",
              text: getApiErrorMessage(fetchErr, "刷新第三方登录配置失败"),
            });
          }
        });
      return () => {
        cancelled = true;
      };
    } else if (err) {
      onNotice({ type: "error", text: err });
      params.delete("oauth_error");
      const next = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${next ? `?${next}` : ""}#oauth`,
      );
    }
  }, [applyProviderToForm, onNotice]);

  async function onSaveProvider(e: SubmitEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await adminApi.put<OAuthProviderSettingsView>(
        "/api/admin/oauth",
        {
          provider: activeProvider,
          enabled,
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
          clearClientSecret,
          callbackUrl: callbackUrl.trim(),
        },
      );
      setProviders((prev) =>
        prev.map((item) => (item.provider === updated.provider ? updated : item)),
      );
      applyProviderToForm(updated);
      onNotice({
        type: "ok",
        text: updated.enabled
          ? `${updated.label} 登录配置已加密保存并开启`
          : `${updated.label} 登录配置已保存（当前关闭）`,
      });
      router.refresh();
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存第三方登录配置失败"),
      });
    } finally {
      setSaving(false);
    }
  }

  async function onUnbind(binding: OAuthAdminBindingDto) {
    if (
      !window.confirm(
        `确认解除管理员与 ${binding.providerLabel} 账号（${binding.displayName || binding.username}）的登录绑定？`,
      )
    ) {
      return;
    }
    setUnbindingId(binding.id);
    try {
      await adminApi.delete(`/api/admin/oauth/bindings/${binding.id}`);
      setBindings((prev) => prev.filter((b) => b.id !== binding.id));
      onNotice({ type: "ok", text: `已解除 ${binding.providerLabel} 管理员绑定` });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "解绑失败"),
      });
    } finally {
      setUnbindingId(null);
    }
  }

  const hint = PROVIDER_HINTS[activeProvider];
  const enabledProviders = providers.filter(
    (p) => p.enabled && p.secretConfigured,
  );
  const enabledCount = enabledProviders.length;

  return (
    <section id="oauth" className="admin-card">
      <div id="github-oauth" />
      <h2 className="admin-card-title">
        <span>第三方登录配置（游客评论 & 管理员快捷登录）</span>
        <span
          className={
            enabledCount > 0 ? "admin-badge admin-badge-ok" : "admin-badge"
          }
        >
          已启用 {enabledCount} / {providers.length} 个平台
        </span>
      </h2>

      <p className="admin-help" style={{ marginBottom: 14 }}>
        支持 GitHub、Google、X、Telegram、LINUX DO、Steam 六大平台。开启后访客可在评论区一键登录（登录后留言可直达其 X / Telegram / LINUX DO / GitHub / Steam 主页）；管理员可在下方绑定任一已启用的平台账号用于快捷登录后台。
      </p>

      {/* Provider selector tabs */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 16,
          paddingBottom: 12,
          borderBottom: "1px solid var(--border)",
        }}
      >
        {providers.map((item) => {
          const active = item.provider === activeProvider;
          const isReady = item.enabled && item.secretConfigured;
          return (
            <button
              key={item.provider}
              type="button"
              className={`admin-btn admin-btn-sm${active ? " admin-btn-primary" : ""}`}
              onClick={() => selectProvider(item.provider)}
            >
              <OAuthProviderIcon provider={item.provider} size={13} />
              <span>{item.label}</span>
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  background: isReady
                    ? active
                      ? "#86efac"
                      : "#2f7d4d"
                    : "currentColor",
                  opacity: isReady ? 1 : 0.35,
                }}
              />
            </button>
          );
        })}
      </div>

      {/* Active provider config form */}
      <form onSubmit={onSaveProvider} className="admin-form-grid-2">
        <div className="admin-form-span-2">
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>启用 {current.label} 第三方登录</span>
          </label>
        </div>

        {activeProvider !== "steam" ? (
          <div className="admin-field">
            <label className="admin-label">{hint.idLabel}</label>
            <input
              className="admin-input admin-mono"
              placeholder={hint.idPlaceholder}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            />
            <span className="admin-help">{hint.guide}</span>
          </div>
        ) : null}

        <div
          className={
            activeProvider === "steam"
              ? "admin-field admin-form-span-2"
              : "admin-field"
          }
        >
          <label className="admin-label">
            {hint.secretLabel}
            {current.secretConfigured ? (
              <span
                className="admin-badge admin-badge-ok"
                style={{ marginLeft: 8 }}
              >
                已加密存储
              </span>
            ) : null}
          </label>
          <input
            type="password"
            className="admin-input admin-mono"
            placeholder={
              current.secretConfigured
                ? "已保存（留空则保持原密钥不变）"
                : hint.secretPlaceholder
            }
            value={clientSecret}
            disabled={clearClientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
          />
          {activeProvider === "steam" ? (
            <span className="admin-help">{hint.guide}</span>
          ) : null}
          {current.secretConfigured ? (
            <label className="admin-checkbox" style={{ marginTop: 4 }}>
              <input
                type="checkbox"
                checked={clearClientSecret}
                onChange={(e) => {
                  setClearClientSecret(e.target.checked);
                  if (e.target.checked) setClientSecret("");
                }}
              />
              <span style={{ color: "var(--danger)" }}>
                清除已保存的密钥并停用 {current.label} 登录
              </span>
            </label>
          ) : null}
        </div>

        {activeProvider !== "telegram" ? (
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">
              回调地址（Callback URL，留空使用默认）
            </label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <input
                className="admin-input admin-mono"
                style={{ flex: 1, minWidth: 240 }}
                placeholder={current.defaultCallbackUrl}
                value={callbackUrl}
                onChange={(e) => setCallbackUrl(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                onClick={() => setCallbackUrl(current.defaultCallbackUrl)}
              >
                填入默认回调地址
              </button>
            </div>
            <span className="admin-help">
              需与 {current.label} 应用后台的回调地址完全一致，默认值：{" "}
              <code>{current.defaultCallbackUrl}</code>
            </span>
          </div>
        ) : null}

        <div className="admin-form-span-2">
          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            <Save size={14} />
            <span>{saving ? "保存中…" : `保存 ${current.label} 配置`}</span>
          </button>
        </div>
      </form>

      {/* Admin account bindings */}
      <div
        style={{
          marginTop: 22,
          paddingTop: 18,
          borderTop: "1px solid var(--border)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: 10,
          }}
        >
          <strong style={{ fontSize: 14, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Link2 size={14} />
            <span>管理员第三方快捷登录绑定</span>
          </strong>
          <span className="admin-help">
            仅显式绑定的第三方账号可通过 /admin/login 进入管理后台（不按邮箱自动提权）
          </span>
        </div>

        {enabledProviders.length > 0 ? (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              marginBottom: 14,
              alignItems: "center",
            }}
          >
            {enabledProviders.map((item) =>
              item.provider === "telegram" ? (
                <TelegramLoginButton
                  key={item.provider}
                  botId={item.telegramBotId}
                  intent="bind_admin"
                  returnTo="/admin/settings#oauth"
                  label="绑定 Telegram"
                  className="admin-btn admin-btn-sm"
                  iconSize={13}
                  onSuccess={() => {
                    onNotice({
                      type: "ok",
                      text: "已成功绑定 Telegram 管理员账号",
                    });
                    void refreshAll();
                  }}
                  onError={(msg) => onNotice({ type: "error", text: msg })}
                />
              ) : (
                <a
                  key={item.provider}
                  href={`/api/auth/oauth/${item.provider}/login?intent=bind_admin&returnTo=${encodeURIComponent("/admin/settings#oauth")}`}
                  className="admin-btn admin-btn-sm"
                >
                  <OAuthProviderIcon provider={item.provider} size={13} />
                  <span>绑定 {item.label}</span>
                </a>
              ),
            )}
          </div>
        ) : (
          <p className="admin-help" style={{ marginBottom: 12 }}>
            请先在上方启用至少一个第三方平台，即可绑定到当前管理员账号。
          </p>
        )}

        {bindings.length > 0 ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>平台</th>
                  <th>绑定账号</th>
                  <th>邮箱</th>
                  <th>最近登录</th>
                  <th style={{ textAlign: "right" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {bindings.map((b) => (
                  <tr key={b.id}>
                    <td className="admin-nowrap">
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontWeight: 500,
                        }}
                      >
                        <OAuthProviderIcon provider={b.provider} size={13} />
                        <span>{b.providerLabel}</span>
                      </span>
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {b.avatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={b.avatar}
                            alt=""
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: 999,
                              objectFit: "cover",
                            }}
                          />
                        ) : null}
                        <div>
                          <div style={{ fontWeight: 500 }}>
                            {b.profileUrl ? (
                              <a
                                href={b.profileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {b.displayName} ↗
                              </a>
                            ) : (
                              b.displayName
                            )}
                          </div>
                          <div className="admin-help admin-mono">
                            {b.username ? `@${b.username}` : b.providerUserId}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="admin-mono admin-help">{b.email || "—"}</td>
                    <td className="admin-nowrap admin-num">
                      {formatDateTime(b.lastLoginAt ?? b.createdAt)}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        disabled={unbindingId === b.id}
                        onClick={() => void onUnbind(b)}
                      >
                        <Trash2 size={12} />
                        <span>解绑</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-help">当前管理员尚未绑定任何第三方账号。</div>
        )}
      </div>
    </section>
  );
}
