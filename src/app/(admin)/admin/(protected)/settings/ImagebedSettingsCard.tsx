"use client";

import { useState, type SubmitEvent } from "react";
import { PlugZap, Save } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import type { ImagebedAuthMode, ImageConvertFormat } from "@/server/db/schema";
import {
  IMAGEBED_CHANNELS,
  type ImagebedSettingsView,
  type ImagebedUploadChannel,
} from "@/server/modules/imagebed/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

export function ImagebedSettingsCard({
  initialImagebed,
  onNotice,
}: {
  initialImagebed: ImagebedSettingsView;
  onNotice: (notice: AdminNotice) => void;
}) {
  const [ib, setIb] = useState<ImagebedSettingsView>(initialImagebed);
  const [ibEnabled, setIbEnabled] = useState(initialImagebed.enabled);
  const [ibBaseUrl, setIbBaseUrl] = useState(initialImagebed.baseUrl);
  const [ibPublicBaseUrl, setIbPublicBaseUrl] = useState(
    initialImagebed.publicBaseUrl,
  );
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
  const [ibDefaultBlur, setIbDefaultBlur] = useState(
    initialImagebed.defaultBlur,
  );
  const [ibConvertFormat, setIbConvertFormat] = useState<ImageConvertFormat>(
    initialImagebed.convertFormat ?? "original",
  );
  const [ibConvertQuality, setIbConvertQuality] = useState(
    String(initialImagebed.convertQuality ?? 82),
  );
  const [ibBusy, setIbBusy] = useState(false);
  const [testingIb, setTestingIb] = useState(false);

  async function onSaveImagebed(e: SubmitEvent) {
    e.preventDefault();
    onNotice(null);
    setIbBusy(true);
    try {
      const updated = await adminApi.put<ImagebedSettingsView>(
        "/api/admin/imagebed",
        {
          enabled: ibEnabled,
          baseUrl: ibBaseUrl,
          publicBaseUrl: ibPublicBaseUrl,
          authMode: ibAuthMode,
          apiSecret: ibSecret,
          clearApiSecret: ibClearSecret,
          uploadChannel: ibChannel,
          channelName: ibChannelName,
          uploadFolder: ibFolder,
          defaultBlur: ibDefaultBlur,
          convertFormat: ibConvertFormat,
          convertQuality: Number(ibConvertQuality) || 82,
        },
      );
      setIb(updated);
      setIbEnabled(updated.enabled);
      setIbBaseUrl(updated.baseUrl);
      setIbPublicBaseUrl(updated.publicBaseUrl);
      setIbDefaultBlur(updated.defaultBlur);
      setIbConvertFormat(updated.convertFormat);
      setIbConvertQuality(String(updated.convertQuality));
      setIbSecret("");
      setIbClearSecret(false);
      onNotice({ type: "ok", text: "自建图床配置已加密保存" });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存图床配置失败"),
      });
    } finally {
      setIbBusy(false);
    }
  }

  async function onTestImagebed() {
    onNotice(null);
    setTestingIb(true);
    try {
      const result = await adminApi.post<{
        ok: boolean;
        status: number;
        message: string;
      }>("/api/admin/imagebed/test");
      onNotice({
        type: result.ok ? "ok" : "error",
        text: `${result.message}（HTTP ${result.status}）`,
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "连接测试失败"),
      });
    } finally {
      setTestingIb(false);
    }
  }

  return (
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

      <form onSubmit={onSaveImagebed} className="admin-form-grid-2">
        <div className="admin-form-span-2">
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
          <label className="admin-label">
            图床服务根地址（内部上传与管理用）
          </label>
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
          <label className="admin-label">
            对外公开媒体前缀（同域代理，可选）
          </label>
          <input
            className="admin-input admin-mono"
            placeholder="/m"
            value={ibPublicBaseUrl}
            onChange={(e) => setIbPublicBaseUrl(e.target.value)}
          />
          <span className="admin-help">
            填写 <code>/m</code> 可将全站对外图片/视频/图标统一转换为本站域名代理路径，隐藏图床源域名
          </span>
        </div>

        <div className="admin-field">
          <label className="admin-label">鉴权模式</label>
          <select
            className="admin-select"
            value={ibAuthMode}
            onChange={(e) => setIbAuthMode(e.target.value as ImagebedAuthMode)}
          >
            <option value="token">API Token（推荐，支持上传、资源同步与远端删除）</option>
            <option value="authCode">authCode（仅上传）</option>
          </select>
        </div>

        <div className="admin-field admin-form-span-2">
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

        <div className="admin-field admin-form-span-2">
          <label className="admin-label">上传目录 (uploadFolder，可选)</label>
          <input
            className="admin-input admin-mono"
            placeholder="例如：folio 或 blog/2026"
            value={ibFolder}
            onChange={(e) => setIbFolder(e.target.value)}
          />
        </div>

        <div className="admin-field">
          <label className="admin-label">上传自动转码压缩</label>
          <select
            className="admin-select"
            value={ibConvertFormat}
            onChange={(e) =>
              setIbConvertFormat(e.target.value as ImageConvertFormat)
            }
          >
            <option value="original">保持原格式（仅剥离 EXIF）</option>
            <option value="webp">自动转码 WebP（体积小、兼容性极佳）</option>
            <option value="avif">自动转码 AVIF（压缩率最高）</option>
          </select>
          <span className="admin-help">
            对静态 JPEG/PNG/WebP/AVIF 生效，自动跳过 GIF 动图与视频
          </span>
        </div>

        <div className="admin-field">
          <label className="admin-label">转码压缩质量（40–100）</label>
          <input
            type="number"
            min={40}
            max={100}
            className="admin-input admin-mono"
            disabled={ibConvertFormat === "original"}
            value={ibConvertQuality}
            onChange={(e) => setIbConvertQuality(e.target.value)}
          />
          <span className="admin-help">推荐 WebP 80–85、AVIF 65–75</span>
        </div>

        <div className="admin-form-span-2">
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={ibDefaultBlur}
              onChange={(e) => setIbDefaultBlur(e.target.checked)}
            />
            <span>
              新上传与同步的图片默认开启隐私模糊保护（未登录不可看原图，已登录需手动点击去除模糊）
            </span>
          </label>
        </div>

        <div
          className="admin-form-span-2"
          style={{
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
  );
}
