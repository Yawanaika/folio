"use client";

import { Save } from "lucide-react";
import {
  ANIME_MEDIA_TYPES,
  ANIME_MEDIA_TYPE_LABELS,
  ANIME_VIEW_TABS,
  ANIME_VIEW_TAB_LABELS,
  type AnimeMediaType,
  type AnimeViewTab,
} from "@/server/modules/anime/contracts";

export function AnimePageSettingsTab({
  title,
  subtitle,
  defaultMediaType,
  defaultTab,
  showDroppedTab,
  showStats,
  showUserRate,
  showBgmScore,
  showComments,
  showOnNowPage,
  nowMediaTypes,
  nowWatchingLimit,
  saving,
  onTitleChange,
  onSubtitleChange,
  onDefaultMediaTypeChange,
  onDefaultTabChange,
  onShowDroppedTabChange,
  onShowStatsChange,
  onShowUserRateChange,
  onShowBgmScoreChange,
  onShowCommentsChange,
  onShowOnNowPageChange,
  onNowMediaTypesChange,
  onNowWatchingLimitChange,
  onSave,
}: {
  title: string;
  subtitle: string;
  defaultMediaType: AnimeMediaType;
  defaultTab: AnimeViewTab;
  showDroppedTab: boolean;
  showStats: boolean;
  showUserRate: boolean;
  showBgmScore: boolean;
  showComments: boolean;
  showOnNowPage: boolean;
  nowMediaTypes: AnimeMediaType[];
  nowWatchingLimit: number;
  saving: boolean;
  onTitleChange: (v: string) => void;
  onSubtitleChange: (v: string) => void;
  onDefaultMediaTypeChange: (v: AnimeMediaType) => void;
  onDefaultTabChange: (v: AnimeViewTab) => void;
  onShowDroppedTabChange: (v: boolean) => void;
  onShowStatsChange: (v: boolean) => void;
  onShowUserRateChange: (v: boolean) => void;
  onShowBgmScoreChange: (v: boolean) => void;
  onShowCommentsChange: (v: boolean) => void;
  onShowOnNowPageChange: (v: boolean) => void;
  onNowMediaTypesChange: (v: AnimeMediaType[]) => void;
  onNowWatchingLimitChange: (v: number) => void;
  onSave: () => Promise<boolean>;
}) {
  function toggleNowMediaType(mediaType: AnimeMediaType) {
    if (nowMediaTypes.includes(mediaType)) {
      if (nowMediaTypes.length === 1) return;
      onNowMediaTypesChange(nowMediaTypes.filter((m) => m !== mediaType));
    } else {
      onNowMediaTypesChange([...nowMediaTypes, mediaType]);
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
      <section className="admin-card">
        <h2 className="admin-card-title">前台 /anime 展示设置</h2>
        <div className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">页面标题</label>
            <input
              className="admin-input"
              required
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">默认打开的分类视图</label>
            <select
              className="admin-input"
              value={defaultMediaType}
              onChange={(e) =>
                onDefaultMediaTypeChange(e.target.value as AnimeMediaType)
              }
            >
              {ANIME_MEDIA_TYPES.map((mt) => (
                <option key={mt} value={mt}>
                  {ANIME_MEDIA_TYPE_LABELS[mt]}
                </option>
              ))}
            </select>
          </div>

          <div className="admin-field">
            <label className="admin-label">默认打开的状态分组 Tab</label>
            <select
              className="admin-input"
              value={defaultTab}
              onChange={(e) => onDefaultTabChange(e.target.value as AnimeViewTab)}
            >
              {ANIME_VIEW_TABS.map((tab) => (
                <option key={tab} value={tab}>
                  {ANIME_VIEW_TAB_LABELS[tab]}
                </option>
              ))}
            </select>
          </div>

          <div className="admin-field admin-form-span-2">
            <label className="admin-label">页面副标题</label>
            <input
              className="admin-input"
              value={subtitle}
              onChange={(e) => onSubtitleChange(e.target.value)}
            />
          </div>

          <div className="admin-field admin-form-span-2">
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={showStats}
                  onChange={(e) => onShowStatsChange(e.target.checked)}
                />
                <span>展示顶部数据统计栏（在看 / 看过 / 想看 / 累计话数 / 个人均分）</span>
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={showUserRate}
                  onChange={(e) => onShowUserRateChange(e.target.checked)}
                />
                <span>展示个人评分徽标与「8分+」筛选按钮</span>
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={showBgmScore}
                  onChange={(e) => onShowBgmScoreChange(e.target.checked)}
                />
                <span>展示 Bangumi 全站评分与排名</span>
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={showComments}
                  onChange={(e) => onShowCommentsChange(e.target.checked)}
                />
                <span>展示个人吐槽与站内自定义批注</span>
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={showDroppedTab}
                  onChange={(e) => onShowDroppedTabChange(e.target.checked)}
                />
                <span>在前台公开展示「抛弃」分组</span>
              </label>
            </div>
          </div>
        </div>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">/now 页面联动设置</h2>
        <div className="admin-form-grid-2">
          <div className="admin-field admin-form-span-2">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={showOnNowPage}
                onChange={(e) => onShowOnNowPageChange(e.target.checked)}
              />
              <span>自动在 /now 页面展示当前「在看 / 在读」进度卡片</span>
            </label>
          </div>

          <div className="admin-field">
            <label className="admin-label">/now 联动展示的分类</label>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 6 }}>
              {ANIME_MEDIA_TYPES.map((mt) => (
                <label
                  key={mt}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <input
                    type="checkbox"
                    checked={nowMediaTypes.includes(mt)}
                    onChange={() => toggleNowMediaType(mt)}
                  />
                  <span>{ANIME_MEDIA_TYPE_LABELS[mt]}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="admin-field">
            <label className="admin-label">/now 最多展示数量（1–8）</label>
            <input
              type="number"
              min={1}
              max={8}
              className="admin-input"
              value={nowWatchingLimit}
              onChange={(e) => onNowWatchingLimitChange(Number(e.target.value))}
            />
            <p className="admin-help">
              按「精选置顶 → 最近更新」排序截取；无在看条目时 /now 自动隐藏该区块。
            </p>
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
          <span>{saving ? "保存中…" : "保存页面与联动设置"}</span>
        </button>
      </div>
    </form>
  );
}
