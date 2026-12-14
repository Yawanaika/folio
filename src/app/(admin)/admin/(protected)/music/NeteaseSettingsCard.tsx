"use client";

import { useState, type SubmitEvent } from "react";
import { Save, Trash2 } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import type {
  NeteaseAdminSettingsDto,
  NeteaseTrialPolicy,
} from "@/server/modules/music/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

export interface NeteaseSettingsCardProps {
  initialNetease: NeteaseAdminSettingsDto;
  onNotice: (notice: AdminNotice) => void;
}

export function NeteaseSettingsCard({
  initialNetease,
  onNotice,
}: NeteaseSettingsCardProps) {
  const [netease, setNetease] = useState<NeteaseAdminSettingsDto>(initialNetease);
  const [trialPolicy, setTrialPolicy] = useState<NeteaseTrialPolicy>(
    initialNetease.trialPolicy,
  );
  const [cookieInput, setCookieInput] = useState("");
  const [saving, setSaving] = useState(false);

  async function onSaveNeteaseSettings(e: SubmitEvent) {
    e.preventDefault();
    onNotice(null);
    setSaving(true);
    try {
      const payload: {
        trialPolicy: NeteaseTrialPolicy;
        cookie?: string;
        clearCookie?: boolean;
      } = { trialPolicy };
      if (cookieInput.trim()) {
        payload.cookie = cookieInput.trim();
      }
      const res = await adminApi.put<{ netease: NeteaseAdminSettingsDto }>(
        "/api/admin/music/netease",
        payload,
      );
      setNetease(res.netease);
      setTrialPolicy(res.netease.trialPolicy);
      setCookieInput("");
      onNotice({
        type: "ok",
        text: payload.cookie
          ? "网易云 Cookie 已加密保存，歌单解析缓存已刷新"
          : "网易云试听策略已更新，歌单解析缓存已刷新",
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存网易云设置失败"),
      });
    } finally {
      setSaving(false);
    }
  }

  async function onClearNeteaseCookie() {
    if (
      !window.confirm(
        "确认清除已保存的网易云 MUSIC_U Cookie？清除后将回退为匿名拉取。",
      )
    ) {
      return;
    }
    onNotice(null);
    setSaving(true);
    try {
      const res = await adminApi.put<{ netease: NeteaseAdminSettingsDto }>(
        "/api/admin/music/netease",
        { trialPolicy, clearCookie: true },
      );
      setNetease(res.netease);
      setTrialPolicy(res.netease.trialPolicy);
      setCookieInput("");
      onNotice({ type: "ok", text: "已清除网易云 Cookie，并刷新歌单缓存" });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "清除 Cookie 失败"),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="admin-card" style={{ marginBottom: 20 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 14,
          flexWrap: "wrap",
        }}
      >
        <h2 className="admin-card-title" style={{ margin: 0 }}>
          网易云音源与 VIP 试听策略
        </h2>
        <span
          className={
            netease.hasCookie ? "admin-badge admin-badge-ok" : "admin-badge"
          }
        >
          {netease.hasCookie
            ? `已配置 Cookie (${netease.cookieHint})`
            : "匿名拉取模式"}
        </span>
      </div>

      <form onSubmit={onSaveNeteaseSettings} className="admin-form-grid-2">
        <div className="admin-field">
          <label className="admin-label">VIP 试听片段（30s / 45s）处理方式</label>
          <select
            className="admin-select"
            value={trialPolicy}
            onChange={(e) =>
              setTrialPolicy(e.target.value as NeteaseTrialPolicy)
            }
          >
            <option value="skip">
              自动跳过试听片段（推荐，歌单仅保留完整曲目）
            </option>
            <option value="mark">
              保留试听片段，并在前台曲目单标注「试听 30s / 45s」
            </option>
          </select>
          <p className="admin-help">
            匿名访问网易云时，VIP 曲目仅返回 30～45 秒试听片段；系统会自动识别并按此策略处理。
          </p>
        </div>

        <div className="admin-field">
          <label className="admin-label">
            个人网易云 MUSIC_U Cookie（可选，服务端加密保存）
          </label>
          <input
            type="password"
            className="admin-input admin-mono"
            autoComplete="new-password"
            placeholder={
              netease.hasCookie
                ? "已加密保存，留空保持不变；输入新值可覆盖"
                : "粘贴 MUSIC_U 值或完整 Cookie（仅本人黑胶 VIP 账号）"
            }
            value={cookieInput}
            onChange={(e) => setCookieInput(e.target.value)}
          />
          <p className="admin-help">
            浏览器登录 music.163.com 后，在开发者工具 Application → Cookies 中复制{" "}
            <code>MUSIC_U</code>；密钥经 AES-256-GCM 加密落库，访客浏览器永远无法获取明文。
          </p>
        </div>

        <div
          className="admin-form-span-2"
          style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}
        >
          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            <Save size={14} />
            <span>{saving ? "保存中…" : "保存网易云设置"}</span>
          </button>
          {netease.hasCookie ? (
            <button
              type="button"
              className="admin-btn admin-btn-danger"
              disabled={saving}
              onClick={() => void onClearNeteaseCookie()}
            >
              <Trash2 size={14} />
              <span>清除已存 Cookie</span>
            </button>
          ) : null}
        </div>
      </form>
    </section>
  );
}
