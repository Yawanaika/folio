"use client";

import { KeyRound, Save, Trash2 } from "lucide-react";
import {
  ANIME_MEDIA_TYPES,
  ANIME_MEDIA_TYPE_LABELS,
  ANIME_STATUSES,
  ANIME_STATUS_LABELS,
  buildBangumiUserUrl,
  normalizeBangumiUsername,
  type AnimeAdminOverview,
  type AnimeMediaType,
  type AnimeStatus,
} from "@/server/modules/anime/contracts";

function formatDateTime(iso: string | null): string {
  if (!iso) return "尚未同步";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", { hour12: false });
}

export function AnimeSyncTab({
  overview,
  enabled,
  username,
  userAgent,
  accessTokenInput,
  syncMediaTypes,
  syncStatuses,
  includePrivate,
  maxPerStatus,
  autoSync,
  cacheTtlMinutes,
  saving,
  onEnabledChange,
  onUsernameChange,
  onUserAgentChange,
  onAccessTokenInputChange,
  onSyncMediaTypesChange,
  onSyncStatusesChange,
  onIncludePrivateChange,
  onMaxPerStatusChange,
  onAutoSyncChange,
  onCacheTtlMinutesChange,
  onSave,
  onClearToken,
}: {
  overview: AnimeAdminOverview;
  enabled: boolean;
  username: string;
  userAgent: string;
  accessTokenInput: string;
  syncMediaTypes: AnimeMediaType[];
  syncStatuses: AnimeStatus[];
  includePrivate: boolean;
  maxPerStatus: number;
  autoSync: boolean;
  cacheTtlMinutes: number;
  saving: boolean;
  onEnabledChange: (v: boolean) => void;
  onUsernameChange: (v: string) => void;
  onUserAgentChange: (v: string) => void;
  onAccessTokenInputChange: (v: string) => void;
  onSyncMediaTypesChange: (v: AnimeMediaType[]) => void;
  onSyncStatusesChange: (v: AnimeStatus[]) => void;
  onIncludePrivateChange: (v: boolean) => void;
  onMaxPerStatusChange: (v: number) => void;
  onAutoSyncChange: (v: boolean) => void;
  onCacheTtlMinutesChange: (v: number) => void;
  onSave: () => Promise<boolean>;
  onClearToken: () => Promise<boolean>;
}) {
  const { syncMeta, tokenConfigured, tokenHint } = overview;
  const previewUsername = normalizeBangumiUsername(username);

  function toggleMediaType(mediaType: AnimeMediaType) {
    if (syncMediaTypes.includes(mediaType)) {
      if (syncMediaTypes.length === 1) return;
      onSyncMediaTypesChange(syncMediaTypes.filter((m) => m !== mediaType));
    } else {
      onSyncMediaTypesChange([...syncMediaTypes, mediaType]);
    }
  }

  function toggleStatus(status: AnimeStatus) {
    if (syncStatuses.includes(status)) {
      if (syncStatuses.length === 1) return;
      onSyncStatusesChange(syncStatuses.filter((s) => s !== status));
    } else {
      onSyncStatusesChange([...syncStatuses, status]);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
      style={{ display: "flex", flexDirection: "column", gap: 20 }}
    >
      {/* Sync Health Summary */}
      <section className="admin-card">
        <h2 className="admin-card-title">同步状态概览</h2>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: 12,
          }}
        >
          <div className="admin-field" style={{ margin: 0 }}>
            <span className="admin-label">同步状态</span>
            <div style={{ fontWeight: 600 }}>
              {syncMeta.status === "ok"
                ? "正常"
                : syncMeta.status === "error"
                  ? "异常（已保留旧数据）"
                  : "未同步"}
            </div>
          </div>
          <div className="admin-field" style={{ margin: 0 }}>
            <span className="admin-label">关联账号</span>
            <div>
              {syncMeta.profile
                ? `${syncMeta.profile.nickname} (@${syncMeta.profile.username})`
                : syncMeta.targetUsername || "未配置"}
            </div>
          </div>
          <div className="admin-field" style={{ margin: 0 }}>
            <span className="admin-label">最近成功同步</span>
            <div style={{ fontSize: 13 }}>{formatDateTime(syncMeta.syncedAt)}</div>
          </div>
          <div className="admin-field" style={{ margin: 0 }}>
            <span className="admin-label">本地入库条目</span>
            <div>
              共 <strong>{overview.items.length}</strong> 条（动画{" "}
              {syncMeta.stats.mediaCounts.anime} / 书籍{" "}
              {syncMeta.stats.mediaCounts.book} / 三次元{" "}
              {syncMeta.stats.mediaCounts.real}）
            </div>
          </div>
        </div>
        {syncMeta.lastError ? (
          <p
            className="admin-help"
            style={{ color: "var(--danger, #c23b2b)", marginTop: 10 }}
          >
            最近报错：{syncMeta.lastError}
          </p>
        ) : null}
      </section>

      {/* Account & Token */}
      <section className="admin-card">
        <h2 className="admin-card-title">Bangumi 账号与鉴权</h2>
        <div className="admin-form-grid-2">
          <div className="admin-field admin-form-span-2">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => onEnabledChange(e.target.checked)}
              />
              <span>启用番剧藏馆（关闭后前台 /anime 与 /now 联动不展示数据）</span>
            </label>
          </div>

          <div className="admin-field">
            <label className="admin-label">Bangumi 用户名 / UID / 主页链接</label>
            <input
              className="admin-input"
              value={username}
              onChange={(e) => onUsernameChange(e.target.value)}
              placeholder="例如 yawanaika、123456 或 https://bgm.tv/user/xxx"
            />
            <p className="admin-help">
              {previewUsername ? (
                <>
                  解析为 <code>{previewUsername}</code> ·{" "}
                  <a
                    href={buildBangumiUserUrl(previewUsername)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    打开 Bangumi 主页 ↗
                  </a>
                </>
              ) : (
                "公开收藏无需 Token，填写用户名或数字 UID 即可同步。"
              )}
            </p>
          </div>

          <div className="admin-field">
            <label className="admin-label">自定义 User-Agent（可选）</label>
            <input
              className="admin-input"
              value={userAgent}
              onChange={(e) => onUserAgentChange(e.target.value)}
              placeholder="留空默认发送 folio-blog/1.0 (站点地址)"
            />
            <p className="admin-help">
              Bangumi API 要求携带规范 User-Agent，留空将自动使用站点 URL 生成。
            </p>
          </div>

          <div className="admin-field admin-form-span-2">
            <label className="admin-label">
              Personal Access Token（可选，AES-256-GCM 加密存库）
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="password"
                className="admin-input"
                style={{ flex: "1 1 280px" }}
                value={accessTokenInput}
                onChange={(e) => onAccessTokenInputChange(e.target.value)}
                placeholder={
                  tokenConfigured
                    ? `已保存（${tokenHint}），留空则保持不变`
                    : "仅需读取私密收藏或提升稳定度时填写，可从 next.bgm.tv/demo/access-token 生成"
                }
                autoComplete="new-password"
              />
              {tokenConfigured ? (
                <button
                  type="button"
                  className="admin-btn"
                  disabled={saving}
                  onClick={() => void onClearToken()}
                >
                  <Trash2 size={14} />
                  <span>清除已存 Token</span>
                </button>
              ) : null}
            </div>
            <p className="admin-help">
              <KeyRound size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
              最小权限仅需勾选 <code>read:collection</code>（动画、漫画/轻小说书籍、三次元共用此权限）；Token 仅在服务端解密使用，浏览器永远拿不到明文。
            </p>
          </div>
        </div>
      </section>

      {/* Sync Scope & Cache */}
      <section className="admin-card">
        <h2 className="admin-card-title">同步范围与缓存策略</h2>
        <div className="admin-form-grid-2">
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">要同步的 Bangumi 条目分类（同页面可切换）</label>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 4 }}>
              {ANIME_MEDIA_TYPES.map((mt) => (
                <label
                  key={mt}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <input
                    type="checkbox"
                    checked={syncMediaTypes.includes(mt)}
                    onChange={() => toggleMediaType(mt)}
                  />
                  <span>{ANIME_MEDIA_TYPE_LABELS[mt]}</span>
                </label>
              ))}
            </div>
            <p className="admin-help">
              勾选多项后，前台 /anime 顶部自动出现分类切换条；漫画/轻小说自动适配「在读/读过/想读」与卷数进度。
            </p>
          </div>

          <div className="admin-field admin-form-span-2">
            <label className="admin-label">要同步的收藏状态</label>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 4 }}>
              {ANIME_STATUSES.map((st) => (
                <label
                  key={st}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <input
                    type="checkbox"
                    checked={syncStatuses.includes(st)}
                    onChange={() => toggleStatus(st)}
                  />
                  <span>{ANIME_STATUS_LABELS[st]}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="admin-field">
            <label className="admin-label">缓存过期时间（分钟）</label>
            <input
              type="number"
              min={30}
              max={10080}
              className="admin-input"
              value={cacheTtlMinutes}
              onChange={(e) => onCacheTtlMinutesChange(Number(e.target.value))}
            />
            <p className="admin-help">推荐 360（6 小时）。过期后前台仍秒开旧快照并后台静默刷新。</p>
          </div>

          <div className="admin-field">
            <label className="admin-label">单状态最大同步条目数</label>
            <input
              type="number"
              min={20}
              max={500}
              className="admin-input"
              value={maxPerStatus}
              onChange={(e) => onMaxPerStatusChange(Number(e.target.value))}
            />
            <p className="admin-help">按 50 条/页顺序拉取，防止账号条目极多时单次同步过久。</p>
          </div>

          <div className="admin-field admin-form-span-2">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={autoSync}
                onChange={(e) => onAutoSyncChange(e.target.checked)}
              />
              <span>开启自动后台刷新（SWR）：访问 /anime 或 /now 且缓存过期时异步同步</span>
            </label>
          </div>

          <div className="admin-field admin-form-span-2">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={includePrivate}
                onChange={(e) => onIncludePrivateChange(e.target.checked)}
              />
              <span>
                允许同步 Bangumi「仅自己可见」的私密收藏（默认关闭，开启后私密条目也会展示在前台）
              </span>
            </label>
          </div>
        </div>
      </section>

      <div>
        <button
          type="submit"
          className="admin-btn admin-btn-primary"
          disabled={saving}
        >
          <Save size={14} />
          <span>{saving ? "保存中…" : "保存同步配置"}</span>
        </button>
      </div>
    </form>
  );
}
