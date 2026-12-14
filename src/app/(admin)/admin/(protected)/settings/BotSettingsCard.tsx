"use client";

import { useState, type SubmitEvent } from "react";
import { Copy, KeyRound, PlugZap, Save } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import type {
  BotSettingsView,
  BotWebhookTestResult,
} from "@/server/modules/bot/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

function generateRandomHex(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function BotSettingsCard({
  initialBot,
  onNotice,
}: {
  initialBot: BotSettingsView;
  onNotice: (notice: AdminNotice) => void;
}) {
  const [bot, setBot] = useState<BotSettingsView>(initialBot);
  const [enabled, setEnabled] = useState(initialBot.enabled);
  const [apiToken, setApiToken] = useState("");
  const [showApiToken, setShowApiToken] = useState(false);
  const [clearApiToken, setClearApiToken] = useState(false);
  const [notifyOnComment, setNotifyOnComment] = useState(
    initialBot.notifyOnComment,
  );
  const [webhookUrl, setWebhookUrl] = useState(initialBot.webhookUrl);
  const [webhookSecret, setWebhookSecret] = useState("");
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [clearWebhookSecret, setClearWebhookSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  async function copyText(value: string, label: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      onNotice({ type: "ok", text: `已复制 ${label}，请同步粘贴到 doro-bot 的 .env` });
    } catch {
      onNotice({ type: "error", text: `复制 ${label} 失败，请手动选中复制` });
    }
  }

  async function onSave(e: SubmitEvent) {
    e.preventDefault();
    onNotice(null);
    setSaving(true);
    try {
      const updated = await adminApi.put<BotSettingsView>("/api/admin/bot", {
        enabled,
        apiToken,
        clearApiToken,
        notifyOnComment,
        webhookUrl,
        webhookSecret,
        clearWebhookSecret,
      });
      setBot(updated);
      setEnabled(updated.enabled);
      setNotifyOnComment(updated.notifyOnComment);
      setWebhookUrl(updated.webhookUrl);
      setApiToken("");
      setShowApiToken(false);
      setClearApiToken(false);
      setWebhookSecret("");
      setShowWebhookSecret(false);
      setClearWebhookSecret(false);
      onNotice({ type: "ok", text: "Telegram Bot 联动配置已加密保存" });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存 Bot 配置失败"),
      });
    } finally {
      setSaving(false);
    }
  }

  async function onTestWebhook() {
    onNotice(null);
    setTesting(true);
    try {
      const result = await adminApi.post<BotWebhookTestResult>(
        "/api/admin/bot/test",
      );
      onNotice({
        type: result.ok ? "ok" : "error",
        text:
          result.status > 0
            ? `${result.message}（HTTP ${result.status}）`
            : result.message,
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "Webhook 连通性测试失败"),
      });
    } finally {
      setTesting(false);
    }
  }

  const badgeClass = bot.enabled
    ? "admin-badge admin-badge-ok"
    : "admin-badge admin-badge-warn";
  const badgeText = !bot.enabled
    ? "未启用"
    : bot.webhookReady
      ? `已启用 · 推送开启 (${bot.source === "env" ? "环境变量" : "数据库"})`
      : `已启用 · 仅指令 (${bot.source === "env" ? "环境变量" : "数据库"})`;

  return (
    <section className="admin-card">
      <h2 className="admin-card-title">
        <span>Telegram Bot 联动（doro-bot）</span>
        <span className={badgeClass}>{badgeText}</span>
      </h2>

      <form onSubmit={onSave} className="admin-form-grid-2">
        <div className="admin-form-span-2">
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>
              启用 Telegram Bot 联动（允许 Bot 通过 Bearer Token
              发布文章/动态/书签/友链/相册及审核回复评论）
            </span>
          </label>
        </div>

        <div className="admin-field admin-form-span-2">
          <label className="admin-label">
            Bot API Token（对应 doro-bot 的 <code>FOLIO_API_TOKEN</code>）
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              type={showApiToken ? "text" : "password"}
              className="admin-input admin-mono"
              style={{ flex: 1, minWidth: 220 }}
              placeholder={
                bot.apiTokenConfigured
                  ? "已加密保存，留空则保持不变"
                  : "至少 32 位随机字符，未填写则不开放 Bot 接口"
              }
              value={apiToken}
              disabled={clearApiToken}
              onChange={(e) => setApiToken(e.target.value)}
            />
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={() => {
                setClearApiToken(false);
                setApiToken(generateRandomHex(32));
                setShowApiToken(true);
              }}
            >
              <KeyRound size={14} />
              <span>生成随机 Token</span>
            </button>
            {apiToken ? (
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => copyText(apiToken, "Bot API Token")}
              >
                <Copy size={14} />
                <span>复制</span>
              </button>
            ) : null}
          </div>
          {bot.apiTokenConfigured && bot.source === "database" ? (
            <label className="admin-checkbox" style={{ marginTop: 6 }}>
              <input
                type="checkbox"
                checked={clearApiToken}
                onChange={(e) => {
                  setClearApiToken(e.target.checked);
                  if (e.target.checked) setApiToken("");
                }}
              />
              <span>清除已保存的 Bot API Token</span>
            </label>
          ) : null}
          <span className="admin-help">
            密钥使用 AES-256-GCM 加密存库；保存后不再明文回显，请在保存前复制给{" "}
            <code>doro-bot</code>。
          </span>
        </div>

        <div className="admin-form-span-2">
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={notifyOnComment}
              disabled={!enabled}
              onChange={(e) => setNotifyOnComment(e.target.checked)}
            />
            <span>
              启用新评论 / 留言自动推送（未勾选或未填写下方 Webhook 地址与密钥时默认不推送）
            </span>
          </label>
        </div>

        <div className="admin-field">
          <label className="admin-label">评论推送 Webhook 地址</label>
          <input
            className="admin-input admin-mono"
            placeholder="http://doro-bot:8090/internal/webhooks/comment"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
          />
          <span className="admin-help">
            同机 Docker <code>web</code> 网络推荐填写{" "}
            <code>http://doro-bot:8090/internal/webhooks/comment</code>，留空不推送。
          </span>
        </div>

        <div className="admin-field">
          <label className="admin-label">
            Webhook 签名密钥（对应 doro-bot 的 <code>FOLIO_WEBHOOK_SECRET</code>）
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              type={showWebhookSecret ? "text" : "password"}
              className="admin-input admin-mono"
              style={{ flex: 1, minWidth: 180 }}
              placeholder={
                bot.webhookSecretConfigured
                  ? "已加密保存，留空则保持不变"
                  : "至少 32 位随机字符"
              }
              value={webhookSecret}
              disabled={clearWebhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
            />
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={() => {
                setClearWebhookSecret(false);
                setWebhookSecret(generateRandomHex(32));
                setShowWebhookSecret(true);
              }}
            >
              <KeyRound size={14} />
              <span>生成</span>
            </button>
            {webhookSecret ? (
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => copyText(webhookSecret, "Webhook 签名密钥")}
              >
                <Copy size={14} />
                <span>复制</span>
              </button>
            ) : null}
          </div>
          {bot.webhookSecretConfigured && bot.source === "database" ? (
            <label className="admin-checkbox" style={{ marginTop: 6 }}>
              <input
                type="checkbox"
                checked={clearWebhookSecret}
                onChange={(e) => {
                  setClearWebhookSecret(e.target.checked);
                  if (e.target.checked) setWebhookSecret("");
                }}
              />
              <span>清除已保存的 Webhook 签名密钥</span>
            </label>
          ) : null}
        </div>

        <div
          className="admin-form-span-2"
          style={{ display: "flex", gap: 10, flexWrap: "wrap" }}
        >
          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            <Save size={14} />
            <span>{saving ? "保存中..." : "保存 Bot 配置"}</span>
          </button>
          <button
            type="button"
            className="admin-btn"
            disabled={testing || !bot.webhookReady}
            onClick={onTestWebhook}
          >
            <PlugZap size={14} />
            <span>{testing ? "测试中..." : "测试 Webhook 连通性"}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
