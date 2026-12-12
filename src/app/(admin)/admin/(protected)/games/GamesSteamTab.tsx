"use client";

import Link from "next/link";
import { Plus, Save, Settings, Trash2 } from "lucide-react";
import { formatDateTime } from "@/lib/admin-api";
import type {
  GameNoteEntry,
  GamesAdminOverview,
  SteamSourceMode,
} from "@/server/modules/games/contracts";

function formatHoursShort(minutes: number): string {
  if (minutes <= 0) return "0 h";
  const h = minutes / 60;
  return h >= 100
    ? `${Math.round(h).toLocaleString("zh-CN")} h`
    : `${h.toFixed(1)} h`;
}

export interface GamesSteamTabProps {
  overview: GamesAdminOverview;
  steamEnabled: boolean;
  steamSource: SteamSourceMode;
  customSteamId: string;
  autoSync: boolean;
  cacheTtlMinutes: number;
  recentGamesLimit: number;
  showAchievements: boolean;
  showBadges: boolean;
  gameNotes: GameNoteEntry[];
  saving: boolean;
  onSteamEnabledChange: (v: boolean) => void;
  onSteamSourceChange: (v: SteamSourceMode) => void;
  onCustomSteamIdChange: (v: string) => void;
  onAutoSyncChange: (v: boolean) => void;
  onCacheTtlMinutesChange: (v: number) => void;
  onRecentGamesLimitChange: (v: number) => void;
  onShowAchievementsChange: (v: boolean) => void;
  onShowBadgesChange: (v: boolean) => void;
  onGameNotesChange: (
    next: GameNoteEntry[] | ((prev: GameNoteEntry[]) => GameNoteEntry[]),
  ) => void;
  onSave: () => Promise<boolean>;
}

export function GamesSteamTab({
  overview,
  steamEnabled,
  steamSource,
  customSteamId,
  autoSync,
  cacheTtlMinutes,
  recentGamesLimit,
  showAchievements,
  showBadges,
  gameNotes,
  saving,
  onSteamEnabledChange,
  onSteamSourceChange,
  onCustomSteamIdChange,
  onAutoSyncChange,
  onCacheTtlMinutesChange,
  onRecentGamesLimitChange,
  onShowAchievementsChange,
  onShowBadgesChange,
  onGameNotesChange,
  onSave,
}: GamesSteamTabProps) {
  const { snapshotMeta, boundSteamAccount } = overview;

  function addGameNote(preset?: { appId: number; name: string }) {
    const appId = preset?.appId ?? 0;
    if (appId > 0 && gameNotes.some((n) => n.appId === appId)) return;
    if (!preset && overview.recentGameChoices.length > 0) {
      const firstAvailable = overview.recentGameChoices.find(
        (c) => !gameNotes.some((n) => n.appId === c.appId),
      );
      if (firstAvailable) {
        onGameNotesChange((prev) => [
          ...prev,
          {
            appId: firstAvailable.appId,
            gameName: firstAvailable.name,
            note: "",
            badge: "",
            coverUrl: "",
          },
        ]);
        return;
      }
    }
    onGameNotesChange((prev) => [
      ...prev,
      {
        appId,
        gameName: preset?.name ?? "",
        note: "",
        badge: "",
        coverUrl: "",
      },
    ]);
  }

  function updateGameNote(idx: number, patch: Partial<GameNoteEntry>) {
    onGameNotesChange((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
  }

  function removeGameNote(idx: number) {
    onGameNotesChange((prev) => prev.filter((_, i) => i !== idx));
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <section className="admin-card">
        <h2 className="admin-card-title">
          <span>Steam 绑定与同步状态</span>
          <Link href="/admin/settings#oauth" className="admin-btn admin-btn-sm">
            <Settings size={13} />
            <span>前往 OAuth 配置 / 绑定 Steam</span>
          </Link>
        </h2>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--surface-muted)",
            }}
          >
            <div className="admin-help" style={{ marginBottom: 4 }}>
              Steam Web API Key
            </div>
            <div style={{ fontWeight: 600 }}>
              {overview.steamApiKeyConfigured
                ? "已配置（支持最新头图、徽章与成就图标）"
                : "未配置（仅公开档案兜底）"}
            </div>
          </div>

          <div
            style={{
              padding: "12px 14px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--surface-muted)",
            }}
          >
            <div className="admin-help" style={{ marginBottom: 4 }}>
              管理员绑定 Steam
            </div>
            <div style={{ fontWeight: 600 }}>
              {boundSteamAccount
                ? `${boundSteamAccount.displayName} (${boundSteamAccount.username || boundSteamAccount.providerUserId})`
                : "尚未绑定（回退下方自定义 ID）"}
            </div>
          </div>

          <div
            style={{
              padding: "12px 14px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--surface-muted)",
            }}
          >
            <div className="admin-help" style={{ marginBottom: 4 }}>
              生效目标 / 等级
            </div>
            <div style={{ fontWeight: 600 }}>
              {overview.effectiveTarget || "未设置"}
              {snapshotMeta.steamLevel !== null
                ? ` · Lv.${snapshotMeta.steamLevel}`
                : ""}
            </div>
          </div>

          <div
            style={{
              padding: "12px 14px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--surface-muted)",
            }}
          >
            <div className="admin-help" style={{ marginBottom: 4 }}>
              最近同步快照
            </div>
            <div style={{ fontWeight: 600 }}>
              {snapshotMeta.syncedAt
                ? `${snapshotMeta.recentGamesCount} 条动态 · ${snapshotMeta.badgesCount} 徽章 · ${formatHoursShort(snapshotMeta.totalPlaytimeMinutes)}`
                : "尚未同步"}
            </div>
            {snapshotMeta.syncedAt ? (
              <div className="admin-help" style={{ marginTop: 2 }}>
                {formatDateTime(snapshotMeta.syncedAt)} ·{" "}
                {snapshotMeta.dataSource === "web_api" ? "Web API" : "公开 XML"}
              </div>
            ) : null}
          </div>
        </div>

        {snapshotMeta.lastError ? (
          <div
            className="admin-banner admin-banner-error"
            style={{ marginBottom: 0 }}
          >
            <span>最近一次同步失败：{snapshotMeta.lastError}</span>
          </div>
        ) : null}
      </section>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onSave();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 20 }}
      >
        <section className="admin-card">
          <h2 className="admin-card-title">Steam 拉取与展示规则</h2>
          <div className="admin-form-grid-2">
            <div className="admin-field">
              <label className="admin-label">Steam 账号来源</label>
              <select
                className="admin-input"
                value={steamSource}
                onChange={(e) =>
                  onSteamSourceChange(e.target.value as SteamSourceMode)
                }
              >
                <option value="bound">
                  优先使用已绑定的管理员 Steam 账号（未绑定时回退至下方 ID）
                </option>
                <option value="custom">固定使用下方指定的 Steam ID</option>
              </select>
            </div>

            <div className="admin-field">
              <label className="admin-label">
                Steam 自定义 ID / SteamID64 / 主页链接
              </label>
              <input
                className="admin-input"
                placeholder="如：yawanaika 或 76561198..."
                value={customSteamId}
                onChange={(e) => onCustomSteamIdChange(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">最新动态展示条数（1–12）</label>
              <input
                className="admin-input"
                type="number"
                min={1}
                max={12}
                value={recentGamesLimit}
                onChange={(e) =>
                  onRecentGamesLimitChange(Number(e.target.value))
                }
              />
              <p className="admin-help">
                同步时自动通过 Steam Store 接口拉取各游戏最新官方头图（解决 Warframe 等更新频繁游戏的旧图问题）。
              </p>
            </div>

            <div className="admin-field">
              <label className="admin-label">缓存刷新间隔（分钟）</label>
              <input
                className="admin-input"
                type="number"
                min={5}
                max={1440}
                value={cacheTtlMinutes}
                onChange={(e) =>
                  onCacheTtlMinutesChange(Number(e.target.value))
                }
              />
              <p className="admin-help">
                过期后前台访问先展示本地快照并在后台静默刷新，零阻塞页面渲染。
              </p>
            </div>

            <div className="admin-field admin-form-span-2">
              <label className="admin-label">展示与同步开关</label>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "10px 18px",
                  paddingTop: 6,
                }}
              >
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={steamEnabled}
                    onChange={(e) => onSteamEnabledChange(e.target.checked)}
                  />
                  <span>在前台展示 PC · Steam 区块</span>
                </label>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={(e) => onAutoSyncChange(e.target.checked)}
                  />
                  <span>开启自动同步</span>
                </label>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={showBadges}
                    onChange={(e) => onShowBadgesChange(e.target.checked)}
                  />
                  <span>卡片展示 Steam 游戏徽章</span>
                </label>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={showAchievements}
                    onChange={(e) => onShowAchievementsChange(e.target.checked)}
                  />
                  <span>卡片展示成就进度与成就图标</span>
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* Per-Steam-Game Notes & Optional Cover Override */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>Steam 游戏简评与头图覆盖（可选）</span>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={() => addGameNote()}
            >
              <Plus size={13} />
              <span>新增条目</span>
            </button>
          </h2>
          <p className="admin-help" style={{ marginBottom: 12 }}>
            选择已同步的 Steam 游戏即可自动映射 AppID，为对应卡片补充个人简评、角标（如「本命」）或自定义封面图。
          </p>

          {overview.recentGameChoices.length > 0 ? (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 6,
                marginBottom: 14,
              }}
            >
              <span className="admin-help" style={{ alignSelf: "center" }}>
                快捷选择近期动态：
              </span>
              {overview.recentGameChoices.map((choice) => (
                <button
                  key={choice.appId}
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() =>
                    addGameNote({ appId: choice.appId, name: choice.name })
                  }
                  disabled={gameNotes.some((n) => n.appId === choice.appId)}
                >
                  + {choice.name}
                </button>
              ))}
            </div>
          ) : null}

          {gameNotes.length === 0 ? (
            <p className="admin-help">暂无 Steam 游戏简评或封面覆盖。</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {gameNotes.map((entry, idx) => {
                const matchedChoice = overview.recentGameChoices.find(
                  (c) => c.appId === entry.appId,
                );
                const isKnownChoice = Boolean(matchedChoice);
                const selectValue = isKnownChoice
                  ? String(entry.appId)
                  : "__custom__";
                const displayGameName =
                  matchedChoice?.name || entry.gameName || "";

                return (
                  <div
                    key={`${entry.appId}-${idx}`}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                      padding: 12,
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                      background: "var(--surface-muted)",
                    }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "minmax(170px, 220px) 120px minmax(0, 1fr) minmax(0, 1fr) auto",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <select
                        className="admin-input"
                        aria-label="选择 Steam 游戏"
                        value={selectValue}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "__custom__") {
                            updateGameNote(idx, {
                              appId: isKnownChoice ? 0 : entry.appId,
                              gameName: isKnownChoice ? "" : entry.gameName,
                            });
                            return;
                          }
                          const nextAppId = Number.parseInt(val, 10);
                          const found = overview.recentGameChoices.find(
                            (c) => c.appId === nextAppId,
                          );
                          if (found) {
                            updateGameNote(idx, {
                              appId: found.appId,
                              gameName: found.name,
                            });
                          }
                        }}
                      >
                        {overview.recentGameChoices.map((choice) => (
                          <option
                            key={choice.appId}
                            value={String(choice.appId)}
                          >
                            {choice.name}
                          </option>
                        ))}
                        <option value="__custom__">
                          {displayGameName && !isKnownChoice
                            ? `${displayGameName}（手动映射）`
                            : "其他游戏（手动映射 AppID）"}
                        </option>
                      </select>

                      <input
                        className="admin-input"
                        placeholder="角标（如：本命）"
                        value={entry.badge}
                        onChange={(e) =>
                          updateGameNote(idx, { badge: e.target.value })
                        }
                      />
                      <input
                        className="admin-input"
                        placeholder="一句话简评…"
                        value={entry.note}
                        onChange={(e) =>
                          updateGameNote(idx, { note: e.target.value })
                        }
                      />
                      <input
                        className="admin-input"
                        placeholder="自定义头图 URL（留空用最新官方图）"
                        value={entry.coverUrl}
                        onChange={(e) =>
                          updateGameNote(idx, { coverUrl: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        onClick={() => removeGameNote(idx)}
                        aria-label="删除"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    {!isKnownChoice ? (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "minmax(0, 1fr) 160px",
                          gap: 8,
                        }}
                      >
                        <input
                          className="admin-input"
                          placeholder="游戏名称（如：Warframe）"
                          value={entry.gameName}
                          onChange={(e) =>
                            updateGameNote(idx, { gameName: e.target.value })
                          }
                        />
                        <input
                          className="admin-input"
                          type="number"
                          min={1}
                          placeholder="Steam AppID"
                          value={entry.appId || ""}
                          onChange={(e) =>
                            updateGameNote(idx, {
                              appId: Number.parseInt(e.target.value, 10) || 0,
                            })
                          }
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div>
          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            <Save size={14} />
            <span>{saving ? "保存中…" : "保存 Steam 联动配置"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
