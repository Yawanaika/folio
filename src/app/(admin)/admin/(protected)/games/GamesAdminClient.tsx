"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowUpRight,
  Gamepad2,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import {
  GAME_PLATFORM_GROUP_LABELS,
  type GameNoteEntry,
  type GamesAdminOverview,
  type GameViewTab,
  type PlatformGameEntry,
  type SteamSourceMode,
} from "@/server/modules/games/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { GamesLibraryTab } from "./GamesLibraryTab";
import { GamesPageSettingsTab } from "./GamesPageSettingsTab";
import { GamesSteamTab } from "./GamesSteamTab";

type AdminTab = "library" | "steam" | "page";

export function GamesAdminClient({
  initialOverview,
}: {
  initialOverview: GamesAdminOverview;
}) {
  const [overview, setOverview] = useState<GamesAdminOverview>(initialOverview);
  const [activeTab, setActiveTab] = useState<AdminTab>("library");

  const [title, setTitle] = useState(initialOverview.config.title);
  const [subtitle, setSubtitle] = useState(initialOverview.config.subtitle);
  const [defaultPlatformTab, setDefaultPlatformTab] = useState<GameViewTab>(
    initialOverview.config.defaultPlatformTab,
  );
  const [steamEnabled, setSteamEnabled] = useState(
    initialOverview.config.steamEnabled,
  );
  const [steamSource, setSteamSource] = useState<SteamSourceMode>(
    initialOverview.config.steamSource,
  );
  const [customSteamId, setCustomSteamId] = useState(
    initialOverview.config.customSteamId,
  );
  const [autoSync, setAutoSync] = useState(initialOverview.config.autoSync);
  const [cacheTtlMinutes, setCacheTtlMinutes] = useState(
    initialOverview.config.cacheTtlMinutes,
  );
  const [recentGamesLimit, setRecentGamesLimit] = useState(
    initialOverview.config.recentGamesLimit,
  );
  const [showAchievements, setShowAchievements] = useState(
    initialOverview.config.showAchievements,
  );
  const [showBadges, setShowBadges] = useState(
    initialOverview.config.showBadges,
  );
  const [gameNotes, setGameNotes] = useState<GameNoteEntry[]>(
    initialOverview.config.gameNotes,
  );
  const [games, setGames] = useState<PlatformGameEntry[]>(
    initialOverview.config.games,
  );

  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  async function persistConfig(
    overrides?: Partial<{
      games: PlatformGameEntry[];
      gameNotes: GameNoteEntry[];
    }>,
    okMessage = "游戏藏馆配置已保存",
  ): Promise<boolean> {
    setNotice(null);
    setSaving(true);
    try {
      const nextNotes = (overrides?.gameNotes ?? gameNotes)
        .filter((n) => Number.isInteger(n.appId) && n.appId > 0)
        .map((n) => {
          const matched = overview.recentGameChoices.find(
            (c) => c.appId === n.appId,
          );
          return {
            appId: n.appId,
            gameName: n.gameName.trim() || matched?.name || "",
            note: n.note.trim(),
            badge: n.badge.trim(),
            coverUrl: n.coverUrl.trim(),
          };
        });

      const nextGames = (overrides?.games ?? games)
        .filter((g) => g.title.trim().length > 0)
        .map((g) => ({
          ...g,
          title: g.title.trim(),
          platformLabel:
            g.platformLabel.trim() ||
            GAME_PLATFORM_GROUP_LABELS[g.platformGroup],
          region: g.region.trim(),
          progress: g.progress.trim(),
          hoursPlayed: g.hoursPlayed.trim(),
          coverUrl: g.coverUrl.trim(),
          note: g.note.trim(),
          url: g.url.trim(),
        }));

      const updated = await adminApi.put<GamesAdminOverview>(
        "/api/admin/games",
        {
          title: title.trim() || "游戏",
          subtitle: subtitle.trim(),
          defaultPlatformTab,
          steamEnabled,
          steamSource,
          customSteamId: customSteamId.trim(),
          autoSync,
          cacheTtlMinutes: Math.max(
            5,
            Math.min(1440, Number(cacheTtlMinutes) || 30),
          ),
          recentGamesLimit: Math.max(
            1,
            Math.min(12, Number(recentGamesLimit) || 6),
          ),
          showAchievements,
          showBadges,
          gameNotes: nextNotes,
          games: nextGames,
        },
      );
      setOverview(updated);
      setGames(updated.config.games);
      setGameNotes(updated.config.gameNotes);
      setNotice({ type: "ok", text: okMessage });
      return true;
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存失败"),
      });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function onSyncNow() {
    setNotice(null);
    setSyncing(true);
    try {
      const updated = await adminApi.post<GamesAdminOverview>(
        "/api/admin/games/sync",
      );
      setOverview(updated);
      setNotice({
        type: "ok",
        text: `已同步 ${updated.snapshotMeta.personaName ?? "Steam"} 最新动态（${updated.snapshotMeta.recentGamesCount} 款近期游戏 · ${updated.snapshotMeta.badgesCount} 枚 Steam 徽章）`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "同步 Steam 数据失败"),
      });
    } finally {
      setSyncing(false);
    }
  }

  const { snapshotMeta } = overview;

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">游戏藏馆</h1>
          <p className="admin-subtitle">
            多平台游戏档案管理（PC / 手机端 / 主机 / 掌机）与 Steam 最新动态、徽章、成就自动联动
          </p>
        </div>
        <div className="admin-actions">
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={onSyncNow}
            disabled={syncing}
          >
            <RefreshCw
              size={14}
              className={syncing ? "admin-spin" : undefined}
            />
            <span>{syncing ? "正在同步…" : "立即同步 Steam"}</span>
          </button>
          <Link
            href="/games"
            target="_blank"
            rel="noopener noreferrer"
            className="admin-btn"
          >
            <span>查看 /games 页面</span>
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      {/* Top Studio Tabs */}
      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          marginBottom: 20,
          borderBottom: "1px solid var(--border)",
          paddingBottom: 12,
        }}
      >
        <button
          type="button"
          className={`admin-btn${activeTab === "library" ? " admin-btn-primary" : ""}`}
          onClick={() => setActiveTab("library")}
        >
          <Gamepad2 size={14} />
          <span>多平台游戏管理 ({games.length})</span>
        </button>
        <button
          type="button"
          className={`admin-btn${activeTab === "steam" ? " admin-btn-primary" : ""}`}
          onClick={() => setActiveTab("steam")}
        >
          <RefreshCw size={14} />
          <span>
            Steam 实时联动
            {snapshotMeta.recentGamesCount > 0
              ? ` (${snapshotMeta.recentGamesCount})`
              : ""}
          </span>
        </button>
        <button
          type="button"
          className={`admin-btn${activeTab === "page" ? " admin-btn-primary" : ""}`}
          onClick={() => setActiveTab("page")}
        >
          <SlidersHorizontal size={14} />
          <span>页面基础设置</span>
        </button>
      </div>

      {activeTab === "library" ? (
        <GamesLibraryTab
          games={games}
          saving={saving}
          onPersistGames={(nextGames, okMessage) =>
            persistConfig({ games: nextGames }, okMessage)
          }
          onNotice={setNotice}
        />
      ) : null}

      {activeTab === "steam" ? (
        <GamesSteamTab
          overview={overview}
          steamEnabled={steamEnabled}
          steamSource={steamSource}
          customSteamId={customSteamId}
          autoSync={autoSync}
          cacheTtlMinutes={cacheTtlMinutes}
          recentGamesLimit={recentGamesLimit}
          showAchievements={showAchievements}
          showBadges={showBadges}
          gameNotes={gameNotes}
          saving={saving}
          onSteamEnabledChange={setSteamEnabled}
          onSteamSourceChange={setSteamSource}
          onCustomSteamIdChange={setCustomSteamId}
          onAutoSyncChange={setAutoSync}
          onCacheTtlMinutesChange={setCacheTtlMinutes}
          onRecentGamesLimitChange={setRecentGamesLimit}
          onShowAchievementsChange={setShowAchievements}
          onShowBadgesChange={setShowBadges}
          onGameNotesChange={setGameNotes}
          onSave={() => persistConfig(undefined, "Steam 联动配置已保存")}
        />
      ) : null}

      {activeTab === "page" ? (
        <GamesPageSettingsTab
          title={title}
          subtitle={subtitle}
          defaultPlatformTab={defaultPlatformTab}
          saving={saving}
          onTitleChange={setTitle}
          onSubtitleChange={setSubtitle}
          onDefaultPlatformTabChange={setDefaultPlatformTab}
          onSave={() => persistConfig(undefined, "页面基础设置已保存")}
        />
      ) : null}
    </div>
  );
}
