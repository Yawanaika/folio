"use client";

import { useState, type FormEvent } from "react";
import { KeyRound, PlugZap, Save } from "lucide-react";
import { adminApi, ApiClientError } from "@/lib/admin-api";
import type { ImagebedAuthMode } from "@/server/db/schema";
import {
  IMAGEBED_CHANNELS,
  type ImagebedSettingsView,
  type ImagebedUploadChannel,
} from "@/server/modules/imagebed/contracts";
import type { PublicSiteSettings } from "@/server/modules/settings";

interface SettingsClientProps {
  initialSite: PublicSiteSettings;
  initialImagebed: ImagebedSettingsView;
}

export function SettingsClient({
  initialSite,
  initialImagebed,
}: SettingsClientProps) {
  // Site settings
  const [siteTitle, setSiteTitle] = useState(initialSite.title);
  const [siteSubtitle, setSiteSubtitle] = useState(initialSite.subtitle);
  const [siteAuthor, setSiteAuthor] = useState(initialSite.author);
  const [siteLang, setSiteLang] = useState(initialSite.language);
  const [siteBusy, setSiteBusy] = useState(false);

  // Imagebed settings
  const [ib, setIb] = useState<ImagebedSettingsView>(initialImagebed);
  const [ibEnabled, setIbEnabled] = useState(initialImagebed.enabled);
  const [ibBaseUrl, setIbBaseUrl] = useState(initialImagebed.baseUrl);
  const [ibAuthMode, setIbAuthMode] = useState<ImagebedAuthMode>(
    initialImagebed.authMode,
  );
  const [ibSecret, setIbSecret] = useState("");
  const [ibClearSecret, setIbClearSecret] = useState(false);
  const [ibChannel, setIbChannel] = useState<ImagebedUploadChannel>(
    initialImagebed.uploadChannel,
  );
  const [ibChannelName, setIbChannelName] = useState(
    initialImagebed.channelName,
  );
  const [ibFolder, setIbFolder] = useState(initialImagebed.uploadFolder);
  const [ibBusy, setIbBusy] = useState(false);
  const [testingIb, setTestingIb] = useState(false);

  // Password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdBusy, setPwdBusy] = useState(false);

  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  async function onSaveSite(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setSiteBusy(true);
    try {
      await adminApi.put("/api/admin/settings", {
        settings: {
          "site.title": siteTitle.trim(),
          "site.subtitle": siteSubtitle.trim(),
          "site.author": siteAuthor.trim(),
          "site.language": siteLang.trim() || "zh-CN",
        },
      });
      setNotice({ type: "ok", text: "站点基本设置已保存" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存站点设置失败",
      });
    } finally {
      setSiteBusy(false);
    }
  }

  async function onSaveImagebed(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setIbBusy(true);
    try {
      const updated = await adminApi.put<ImagebedSettingsView>(
        "/api/admin/imagebed",
        {
          enabled: ibEnabled,
          baseUrl: ibBaseUrl,
          authMode: ibAuthMode,
          apiSecret: ibSecret,
          clearApiSecret: ibClearSecret,
          uploadChannel: ibChannel,
          channelName: ibChannelName,
          uploadFolder: ibFolder,
        },
      );
      setIb(updated);
      setIbEnabled(updated.enabled);
      setIbBaseUrl(updated.baseUrl);
      setIbSecret("");
      setIbClearSecret(false);
      setNotice({ type: "ok", text: "自建图床配置已加密保存" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存图床配置失败",
      });
    } finally {
      setIbBusy(false);
    }
  }

  async function onTestImagebed() {
    setNotice(null);
    setTestingIb(true);
    try {
      const result = await adminApi.post<{
        ok: boolean;
        status: number;
        message: string;
      }>("/api/admin/imagebed/test");
      setNotice({
        type: result.ok ? "ok" : "error",
        text: `${result.message}（HTTP ${result.status}）`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "连接测试失败",
      });
    } finally {
      setTestingIb(false);
    }
  }

  async function onChangePassword(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (newPassword !== confirmPassword) {
      setNotice({ type: "error", text: "两次输入的新密码不一致" });
      return;
    }
    setPwdBusy(true);
    try {
      await adminApi.post("/api/auth/change-password", {
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice({ type: "ok", text: "管理员密码已更新" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "修改密码失败",
      });
    } finally {
      setPwdBusy(false);
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">站点与图床设置</h1>
          <p className="admin-subtitle">
            配置站点基础信息、自建 CloudFlare-ImgBed 图床及管理员账号安全
          </p>
        </div>
      </header>

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {/* CloudFlare-ImgBed Config */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>自建图床配置（CloudFlare-ImgBed）</span>
            <span
              className={
                ib.enabled && ib.secretConfigured
                  ? "admin-badge admin-badge-ok"
                  : "admin-badge admin-badge-warn"
              }
            >
              {ib.enabled && ib.secretConfigured
                ? `已启用 (${ib.source === "env" ? "环境变量" : "数据库"})`
                : "未启用"}
            </span>
          </h2>

          <form
            onSubmit={onSaveImagebed}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 14,
            }}
          >
            <div style={{ gridColumn: "span 2" }}>
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={ibEnabled}
                  onChange={(e) => setIbEnabled(e.target.checked)}
                />
                <span>启用数据库图床配置（关闭时回退环境变量）</span>
              </label>
            </div>

            <div className="admin-field">
              <label className="admin-label">图床服务根地址</label>
              <input
                className="admin-input admin-mono"
                placeholder="https://img.example.com"
                value={ibBaseUrl}
                onChange={(e) => setIbBaseUrl(e.target.value)}
              />
              <span className="admin-help">
                填写域名根路径，不要包含 <code>/upload</code>
              </span>
            </div>

            <div className="admin-field">
              <label className="admin-label">鉴权模式</label>
              <select
                className="admin-select"
                value={ibAuthMode}
                onChange={(e) =>
                  setIbAuthMode(e.target.value as ImagebedAuthMode)
                }
              >
                <option value="token">API Token（推荐，支持上传与远端删除）</option>
                <option value="authCode">authCode（仅上传）</option>
              </select>
            </div>

            <div className="admin-field" style={{ gridColumn: "span 2" }}>
              <label className="admin-label">
                {ibAuthMode === "token" ? "API Token" : "上传认证码 (authCode)"}
                {ib.secretConfigured ? (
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
                  ib.secretConfigured
                    ? "已保存（留空则保持原密钥不变）"
                    : "粘贴你的图床 API Token 或 authCode"
                }
                value={ibSecret}
                disabled={ibClearSecret}
                onChange={(e) => setIbSecret(e.target.value)}
              />
              {ib.secretConfigured ? (
                <label className="admin-checkbox" style={{ marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={ibClearSecret}
                    onChange={(e) => {
                      setIbClearSecret(e.target.checked);
                      if (e.target.checked) setIbSecret("");
                    }}
                  />
                  <span style={{ color: "var(--danger)" }}>
                    清除已保存的密钥并停用图床
                  </span>
                </label>
              ) : null}
            </div>

            <div className="admin-field">
              <label className="admin-label">存储渠道 (uploadChannel)</label>
              <select
                className="admin-select"
                value={ibChannel}
                onChange={(e) =>
                  setIbChannel(e.target.value as ImagebedUploadChannel)
                }
              >
                {IMAGEBED_CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch === "default" ? "default（遵循图床默认渠道）" : ch}
                  </option>
                ))}
              </select>
            </div>

            <div className="admin-field">
              <label className="admin-label">渠道名称 (channelName，可选)</label>
              <input
                className="admin-input admin-mono"
                placeholder="多渠道同名时指定"
                value={ibChannelName}
                onChange={(e) => setIbChannelName(e.target.value)}
              />
            </div>

            <div className="admin-field" style={{ gridColumn: "span 2" }}>
              <label className="admin-label">上传目录 (uploadFolder，可选)</label>
              <input
                className="admin-input admin-mono"
                placeholder="例如：folio 或 blog/2026"
                value={ibFolder}
                onChange={(e) => setIbFolder(e.target.value)}
              />
            </div>

            <div
              style={{
                gridColumn: "span 2",
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={ibBusy}
              >
                <Save size={14} />
                <span>{ibBusy ? "保存中…" : "保存图床配置"}</span>
              </button>
              <button
                type="button"
                className="admin-btn"
                disabled={testingIb || !ib.secretConfigured}
                onClick={() => void onTestImagebed()}
              >
                <PlugZap size={14} />
                <span>{testingIb ? "测试中…" : "测试当前已保存配置"}</span>
              </button>
            </div>
          </form>
        </section>

        <div className="admin-two-col">
          {/* Site General Settings */}
          <section className="admin-card">
            <h2 className="admin-card-title">站点基础信息</h2>
            <form
              onSubmit={onSaveSite}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <div className="admin-field">
                <label className="admin-label">站点标题</label>
                <input
                  className="admin-input"
                  required
                  value={siteTitle}
                  onChange={(e) => setSiteTitle(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">副标题 / 简介</label>
                <input
                  className="admin-input"
                  value={siteSubtitle}
                  onChange={(e) => setSiteSubtitle(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">作者名</label>
                <input
                  className="admin-input"
                  value={siteAuthor}
                  onChange={(e) => setSiteAuthor(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">站点语言</label>
                <input
                  className="admin-input admin-mono"
                  value={siteLang}
                  onChange={(e) => setSiteLang(e.target.value)}
                />
              </div>
              <div>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={siteBusy}
                >
                  <Save size={14} />
                  <span>{siteBusy ? "保存中…" : "保存站点信息"}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Change Admin Password */}
          <section className="admin-card">
            <h2 className="admin-card-title">修改管理员密码</h2>
            <form
              onSubmit={onChangePassword}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <div className="admin-field">
                <label className="admin-label">当前密码</label>
                <input
                  type="password"
                  className="admin-input"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">新密码（至少 12 个字符）</label>
                <input
                  type="password"
                  className="admin-input"
                  required
                  minLength={12}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">确认新密码</label>
                <input
                  type="password"
                  className="admin-input"
                  required
                  minLength={12}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <div>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={pwdBusy}
                >
                  <KeyRound size={14} />
                  <span>{pwdBusy ? "更新中…" : "更新密码"}</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
