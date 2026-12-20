"use client";

import { useState, type SubmitEvent } from "react";
import { ShieldCheck, ShieldOff, Copy, KeyRound } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { copyTextToClipboard } from "@/lib/clipboard";
import type {
  TotpSetupDto,
  TotpStatusDto,
} from "@/server/modules/auth/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

interface SecurityTwoFactorCardProps {
  initialStatus: TotpStatusDto;
  onNotice: (notice: AdminNotice) => void;
}

export function SecurityTwoFactorCard({
  initialStatus,
  onNotice,
}: SecurityTwoFactorCardProps) {
  const [status, setStatus] = useState<TotpStatusDto>(initialStatus);
  const [setupData, setSetupData] = useState<TotpSetupDto | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function startSetup() {
    setBusy(true);
    onNotice(null);
    try {
      const data = await adminApi.post<TotpSetupDto>("/api/auth/totp", {
        action: "setup",
      });
      setSetupData(data);
      setRecoveryCodes(null);
    } catch (err) {
      onNotice({ type: "error", text: getApiErrorMessage(err, "初始化两步验证失败") });
    } finally {
      setBusy(false);
    }
  }

  async function handleEnable(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setupData) return;
    setBusy(true);
    onNotice(null);
    try {
      const res = await adminApi.post<{
        enabled: boolean;
        recoveryCodes: string[];
      }>("/api/auth/totp", {
        action: "enable",
        secret: setupData.secret,
        code: code.trim(),
        currentPassword,
      });
      setStatus({
        enabled: true,
        recoveryCodesRemaining: res.recoveryCodes.length,
      });
      setRecoveryCodes(res.recoveryCodes);
      setSetupData(null);
      setCurrentPassword("");
      setCode("");
      onNotice({
        type: "ok",
        text: "两步验证（TOTP 2FA）已开启，请立即妥善保存下方一次性恢复码。",
      });
    } catch (err) {
      onNotice({ type: "error", text: getApiErrorMessage(err, "启用两步验证失败") });
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    onNotice(null);
    try {
      await adminApi.post("/api/auth/totp", {
        action: "disable",
        currentPassword,
        code: code.trim(),
      });
      setStatus({ enabled: false, recoveryCodesRemaining: 0 });
      setRecoveryCodes(null);
      setCurrentPassword("");
      setCode("");
      onNotice({ type: "ok", text: "已关闭两步验证，旧会话已自动吊销。" });
    } catch (err) {
      onNotice({ type: "error", text: getApiErrorMessage(err, "关闭两步验证失败") });
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerate() {
    if (!currentPassword || !code.trim()) {
      onNotice({
        type: "error",
        text: "重置恢复码前请先填写当前密码与 6 位动态验证码。",
      });
      return;
    }
    setBusy(true);
    onNotice(null);
    try {
      const res = await adminApi.post<{ recoveryCodes: string[] }>(
        "/api/auth/totp",
        {
          action: "regenerate_recovery",
          currentPassword,
          code: code.trim(),
        },
      );
      setRecoveryCodes(res.recoveryCodes);
      setStatus((prev) => ({
        ...prev,
        recoveryCodesRemaining: res.recoveryCodes.length,
      }));
      setCode("");
      onNotice({ type: "ok", text: "已重新生成 8 组一次性恢复码，旧恢复码失效。" });
    } catch (err) {
      onNotice({ type: "error", text: getApiErrorMessage(err, "重置恢复码失败") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-card" id="security-2fa">
      <h2 className="admin-card-title">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          {status.enabled ? <ShieldCheck size={16} /> : <ShieldOff size={16} />}
          两步验证（TOTP 2FA）与防爆破保护
        </span>
        <span
          className={
            status.enabled
              ? "admin-badge admin-badge-ok"
              : "admin-badge admin-badge-muted"
          }
        >
          {status.enabled
            ? `已开启 · 剩余 ${status.recoveryCodesRemaining} 个恢复码`
            : "未开启"}
        </span>
      </h2>
      <p className="admin-help" style={{ marginBottom: 14 }}>
        管理员密码登录已内置持久化防爆破保护（连续失败 5 次自动锁定 15 分钟）。开启
        TOTP 2FA 后可使用 1Password / Bitwarden / Google Authenticator
        进一步加固后台。
      </p>

      {recoveryCodes ? (
        <div
          className="admin-banner admin-banner-warn"
          style={{
            flexDirection: "column",
            alignItems: "stretch",
            gap: 10,
            marginBottom: 16,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong>一次性恢复码（仅展示这一次，请立即离线保存）</strong>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={async () => {
                await copyTextToClipboard(recoveryCodes.join("\n"));
                onNotice({ type: "ok", text: "已复制全部恢复码到剪贴板" });
              }}
            >
              <Copy size={13} />
              复制全部
            </button>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
              gap: 8,
              fontFamily: "monospace",
              fontSize: 13,
            }}
          >
            {recoveryCodes.map((item) => (
              <code
                key={item}
                style={{
                  padding: "6px 8px",
                  borderRadius: 6,
                  background: "var(--admin-surface)",
                  border: "1px solid var(--admin-border)",
                  textAlign: "center",
                }}
              >
                {item}
              </code>
            ))}
          </div>
        </div>
      ) : null}

      {!status.enabled ? (
        setupData ? (
          <form
            onSubmit={handleEnable}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="admin-field">
              <label className="admin-label">1. 在验证器中录入密钥（Base32）或导入 otpauth URI</label>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <code
                  style={{
                    padding: "8px 10px",
                    borderRadius: 6,
                    background: "var(--admin-bg)",
                    border: "1px solid var(--admin-border)",
                    fontFamily: "monospace",
                    fontSize: 13,
                    letterSpacing: "0.08em",
                  }}
                >
                  {setupData.secret}
                </code>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={async () => {
                    await copyTextToClipboard(setupData.secret);
                    onNotice({ type: "ok", text: "已复制 Base32 密钥" });
                  }}
                >
                  <Copy size={13} /> 复制密钥
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={async () => {
                    await copyTextToClipboard(setupData.otpAuthUri);
                    onNotice({ type: "ok", text: "已复制 otpauth:// 链接" });
                  }}
                >
                  <KeyRound size={13} /> 复制 otpauth URI
                </button>
              </div>
            </div>

            <div className="admin-grid-2">
              <div className="admin-field">
                <label className="admin-label" htmlFor="totp-enable-pwd">
                  2. 管理员当前密码
                </label>
                <input
                  id="totp-enable-pwd"
                  type="password"
                  className="admin-input"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="输入当前登录密码"
                />
              </div>
              <div className="admin-field">
                <label className="admin-label" htmlFor="totp-enable-code">
                  3. 验证器生成的 6 位动态码
                </label>
                <input
                  id="totp-enable-code"
                  type="text"
                  inputMode="numeric"
                  className="admin-input"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="例如 123456"
                />
              </div>
            </div>

            <div className="admin-actions">
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={busy}
              >
                {busy ? "验证并开启…" : "确认开启 2FA"}
              </button>
              <button
                type="button"
                className="admin-btn"
                onClick={() => {
                  setSetupData(null);
                  setCode("");
                  setCurrentPassword("");
                }}
              >
                取消
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            disabled={busy}
            onClick={startSetup}
          >
            <ShieldCheck size={14} />
            {busy ? "生成密钥中…" : "配置并开启两步验证"}
          </button>
        )
      ) : (
        <form
          onSubmit={handleDisable}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div className="admin-grid-2">
            <div className="admin-field">
              <label className="admin-label" htmlFor="totp-manage-pwd">
                当前密码
              </label>
              <input
                id="totp-manage-pwd"
                type="password"
                className="admin-input"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="输入当前密码以执行安全操作"
              />
            </div>
            <div className="admin-field">
              <label className="admin-label" htmlFor="totp-manage-code">
                动态验证码（或关闭时可用恢复码）
              </label>
              <input
                id="totp-manage-code"
                type="text"
                className="admin-input"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6 位动态码或恢复码"
              />
            </div>
          </div>
          <div className="admin-actions">
            <button
              type="button"
              className="admin-btn"
              disabled={busy}
              onClick={handleRegenerate}
            >
              <KeyRound size={14} />
              重新生成恢复码
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn-danger"
              disabled={busy}
            >
              <ShieldOff size={14} />
              关闭两步验证
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
