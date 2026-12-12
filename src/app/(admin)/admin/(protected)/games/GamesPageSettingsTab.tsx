"use client";

import { Save } from "lucide-react";
import {
  GAME_VIEW_TABS,
  GAME_VIEW_TAB_LABELS,
  type GameViewTab,
} from "@/server/modules/games/contracts";

export function GamesPageSettingsTab({
  title,
  subtitle,
  defaultPlatformTab,
  saving,
  onTitleChange,
  onSubtitleChange,
  onDefaultPlatformTabChange,
  onSave,
}: {
  title: string;
  subtitle: string;
  defaultPlatformTab: GameViewTab;
  saving: boolean;
  onTitleChange: (v: string) => void;
  onSubtitleChange: (v: string) => void;
  onDefaultPlatformTabChange: (v: GameViewTab) => void;
  onSave: () => Promise<boolean>;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
      style={{ display: "flex", flexDirection: "column", gap: 20 }}
    >
      <section className="admin-card">
        <h2 className="admin-card-title">前台页面设置</h2>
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
            <label className="admin-label">进入页面默认平台视图</label>
            <select
              className="admin-input"
              value={defaultPlatformTab}
              onChange={(e) =>
                onDefaultPlatformTabChange(e.target.value as GameViewTab)
              }
            >
              {GAME_VIEW_TABS.map((tab) => (
                <option key={tab} value={tab}>
                  {GAME_VIEW_TAB_LABELS[tab]}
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
        </div>
      </section>

      <div>
        <button
          type="submit"
          className="admin-btn admin-btn-primary"
          disabled={saving}
        >
          <Save size={14} />
          <span>{saving ? "保存中…" : "保存页面设置"}</span>
        </button>
      </div>
    </form>
  );
}
