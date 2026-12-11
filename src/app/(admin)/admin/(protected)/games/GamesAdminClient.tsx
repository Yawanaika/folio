"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Gamepad2,
  ImagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Settings,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { adminApi, ApiClientError, formatDateTime } from "@/lib/admin-api";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  GAME_PLATFORM_GROUPS,
  GAME_PLATFORM_GROUP_LABELS,
  GAME_PLATFORM_SUB_PRESETS,
  GAME_VIEW_TABS,
  GAME_VIEW_TAB_LABELS,
  PLATFORM_GAME_STATUSES,
  PLATFORM_GAME_STATUS_LABELS,
  type GameNoteEntry,
  type GamePlatformGroup,
  type GamesAdminOverview,
  type GameViewTab,
  type PlatformGameEntry,
  type PlatformGameStatus,
  type SteamSourceMode,
} from "@/server/modules/games/contracts";

type AdminTab = "library" | "steam" | "page";

function formatHoursShort(minutes: number): string {
  if (minutes <= 0) return "0 h";
  const h = minutes / 60;
  return h >= 100
    ? `${Math.round(h).toLocaleString("zh-CN")} h`
    : `${h.toFixed(1)} h`;
}

function parseBadgesInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，、\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ).slice(0, 8);
}

export function GamesAdminClient({
  initialOverview,
}: {
  initialOverview: GamesAdminOverview;
}) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [overview, setOverview] = useState<GamesAdminOverview>(initialOverview);
  const [activeTab, setActiveTab] = useState<AdminTab>("library");
  const [filterGroup, setFilterGroup] = useState<GamePlatformGroup | "all">(
    "all",
  );

  // Page & Steam config states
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

  // Multi-platform Game Editor form state
  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [gTitle, setGTitle] = useState("");
  const [gPlatformGroup, setGPlatformGroup] =
    useState<GamePlatformGroup>("mobile");
  const [gPlatformLabel, setGPlatformLabel] = useState("iOS");
  const [gStatus, setGStatus] = useState<PlatformGameStatus>("playing");
  const [gRegion, setGRegion] = useState("");
  const [gProgress, setGProgress] = useState("");
  const [gHoursPlayed, setGHoursPlayed] = useState("");
  const [gBadgesText, setGBadgesText] = useState("");
  const [gRating, setGRating] = useState(0);
  const [gCoverUrl, setGCoverUrl] = useState("");
  const [gNote, setGNote] = useState("");
  const [gUrl, setGUrl] = useState("");
  const [gPinned, setGPinned] = useState(false);
  const [gVisible, setGVisible] = useState(true);

  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  function resetGameForm() {
    setEditingGameId(null);
    setGTitle("");
    setGPlatformGroup("mobile");
    setGPlatformLabel("iOS");
    setGStatus("playing");
    setGRegion("");
    setGProgress("");
    setGHoursPlayed("");
    setGBadgesText("");
    setGRating(0);
    setGCoverUrl("");
    setGNote("");
    setGUrl("");
    setGPinned(false);
    setGVisible(true);
  }

  function startEditGame(item: PlatformGameEntry) {
    setNotice(null);
    setActiveTab("library");
    setEditingGameId(item.id);
    setGTitle(item.title);
    setGPlatformGroup(item.platformGroup);
    setGPlatformLabel(item.platformLabel);
    setGStatus(item.status);
    setGRegion(item.region);
    setGProgress(item.progress);
    setGHoursPlayed(item.hoursPlayed);
    setGBadgesText(item.badges.join(", "));
    setGRating(item.rating);
    setGCoverUrl(item.coverUrl);
    setGNote(item.note);
    setGUrl(item.url);
    setGPinned(item.pinned);
    setGVisible(item.visible);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function persistConfig(
    overrides?: Partial<{
      games: PlatformGameEntry[];
      gameNotes: GameNoteEntry[];
    }>,
    okMessage = "游戏藏馆配置已保存",
  ) {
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
        text: err instanceof ApiClientError ? err.message : "保存失败",
      });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function onUploadCover(file: File) {
    setUploadingCover(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setGCoverUrl(uploaded.url);
      setNotice({ type: "ok", text: "游戏封面已上传至自建图床" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "上传失败",
      });
    } finally {
      setUploadingCover(false);
    }
  }

  async function onSubmitGame(e: FormEvent) {
    e.preventDefault();
    if (!gTitle.trim()) {
      setNotice({ type: "error", text: "请填写游戏名称" });
      return;
    }

    const entry: PlatformGameEntry = {
      id: editingGameId ?? `game-${Date.now().toString(36)}`,
      title: gTitle.trim(),
      platformGroup: gPlatformGroup,
      platformLabel:
        gPlatformLabel.trim() || GAME_PLATFORM_GROUP_LABELS[gPlatformGroup],
      status: gStatus,
      region: gRegion.trim(),
      progress: gProgress.trim(),
      hoursPlayed: gHoursPlayed.trim(),
      badges: parseBadgesInput(gBadgesText),
      rating: gRating,
      coverUrl: gCoverUrl.trim(),
      note: gNote.trim(),
      url: gUrl.trim(),
      pinned: gPinned,
      visible: gVisible,
    };

    const nextGames = editingGameId
      ? games.map((g) => (g.id === editingGameId ? entry : g))
      : [entry, ...games];

    const ok = await persistConfig(
      { games: nextGames },
      editingGameId ? `已更新《${entry.title}》` : `已添加《${entry.title}》至游戏藏馆`,
    );
    if (ok) {
      resetGameForm();
    }
  }

  async function onDeleteGame(id: string, name: string) {
    const nextGames = games.filter((g) => g.id !== id);
    if (editingGameId === id) resetGameForm();
    await persistConfig({ games: nextGames }, `已删除《${name}》`);
  }

  async function onMoveGame(id: string, direction: -1 | 1) {
    const idx = games.findIndex((g) => g.id === id);
    if (idx < 0) return;
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= games.length) return;
    const nextGames = games.slice();
    const tmp = nextGames[idx]!;
    nextGames[idx] = nextGames[swapIdx]!;
    nextGames[swapIdx] = tmp;
    await persistConfig({ games: nextGames }, "已更新游戏排序");
  }

  function addGameNote(preset?: { appId: number; name: string }) {
    const appId = preset?.appId ?? 0;
    if (appId > 0 && gameNotes.some((n) => n.appId === appId)) return;
    if (!preset && overview.recentGameChoices.length > 0) {
      const firstAvailable = overview.recentGameChoices.find(
        (c) => !gameNotes.some((n) => n.appId === c.appId),
      );
      if (firstAvailable) {
        setGameNotes((prev) => [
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
    setGameNotes((prev) => [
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
    setGameNotes((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
  }

  function removeGameNote(idx: number) {
    setGameNotes((prev) => prev.filter((_, i) => i !== idx));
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
        text: err instanceof ApiClientError ? err.message : "同步 Steam 数据失败",
      });
    } finally {
      setSyncing(false);
    }
  }

  const { snapshotMeta, boundSteamAccount } = overview;
  const filteredGames =
    filterGroup === "all"
      ? games
      : games.filter((g) => g.platformGroup === filterGroup);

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
              className={syncing ? "animate-spin" : undefined}
            />
            <span>{syncing ? "正在同步…" : "立即同步 Steam"}</span>
          </button>
          <Link href="/games" target="_blank" className="admin-btn">
            <span>查看 /games 页面</span>
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </header>

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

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

      {/* TAB 1: Multi-Platform Games Manager */}
      {activeTab === "library" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="admin-card">
            <h2 className="admin-card-title">
              <span>{editingGameId ? "编辑游戏档案" : "新增多平台游戏"}</span>
              {editingGameId ? (
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={resetGameForm}
                >
                  <X size={13} />
                  <span>取消编辑</span>
                </button>
              ) : null}
            </h2>

            <form
              onSubmit={onSubmitGame}
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div className="admin-form-grid-2">
                <div className="admin-field">
                  <label className="admin-label">游戏名称 *</label>
                  <input
                    className="admin-input"
                    required
                    placeholder="如：碧蓝航线 / Fate/Grand Order / 塞尔达传说：王国之泪"
                    value={gTitle}
                    onChange={(e) => setGTitle(e.target.value)}
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-label">所属平台大类</label>
                  <select
                    className="admin-input"
                    value={gPlatformGroup}
                    onChange={(e) => {
                      const nextGroup = e.target.value as GamePlatformGroup;
                      setGPlatformGroup(nextGroup);
                      const firstPreset =
                        GAME_PLATFORM_SUB_PRESETS[nextGroup][0] ?? "";
                      setGPlatformLabel(firstPreset);
                    }}
                  >
                    {GAME_PLATFORM_GROUPS.map((group) => (
                      <option key={group} value={group}>
                        {GAME_PLATFORM_GROUP_LABELS[group]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="admin-field">
                  <label className="admin-label">细分平台标签</label>
                  <input
                    className="admin-input"
                    placeholder="如：iOS / Android / PC 独立端 / Switch"
                    value={gPlatformLabel}
                    onChange={(e) => setGPlatformLabel(e.target.value)}
                  />
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 6,
                      marginTop: 6,
                    }}
                  >
                    {GAME_PLATFORM_SUB_PRESETS[gPlatformGroup].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="admin-btn admin-btn-sm"
                        onClick={() => setGPlatformLabel(preset)}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="admin-field">
                  <label className="admin-label">游玩状态</label>
                  <select
                    className="admin-input"
                    value={gStatus}
                    onChange={(e) =>
                      setGStatus(e.target.value as PlatformGameStatus)
                    }
                  >
                    {PLATFORM_GAME_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {PLATFORM_GAME_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="admin-field">
                  <label className="admin-label">区服 / 服务器（选填）</label>
                  <input
                    className="admin-input"
                    placeholder="如：B服 / 日服 / 国际服"
                    value={gRegion}
                    onChange={(e) => setGRegion(e.target.value)}
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-label">游玩时长（选填）</label>
                  <input
                    className="admin-input"
                    placeholder="如：320 小时 / 开服 5 年"
                    value={gHoursPlayed}
                    onChange={(e) => setGHoursPlayed(e.target.value)}
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-label">当前进度 / 练度（选填）</label>
                  <input
                    className="admin-input"
                    placeholder="如：指挥官 Lv.130 · 收藏率 96% / MR 30"
                    value={gProgress}
                    onChange={(e) => setGProgress(e.target.value)}
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-label">个人评分（选填）</label>
                  <select
                    className="admin-input"
                    value={gRating}
                    onChange={(e) => setGRating(Number(e.target.value))}
                  >
                    <option value={0}>不显示评分</option>
                    <option value={5}>★★★★★ (5 / 5 必玩神作)</option>
                    <option value={4}>★★★★☆ (4 / 5 强烈推荐)</option>
                    <option value={3}>★★★☆☆ (3 / 5 值得一玩)</option>
                    <option value={2}>★★☆☆☆ (2 / 5 一般)</option>
                    <option value={1}>★☆☆☆☆ (1 / 5 不推荐)</option>
                  </select>
                </div>

                <div className="admin-field admin-form-span-2">
                  <label className="admin-label">
                    徽章 / 成就 / 特色标签（逗号分隔，最多 8 个）
                  </label>
                  <input
                    className="admin-input"
                    placeholder="如：全成就, 满羁绊, 誓约 40+, 开服老登"
                    value={gBadgesText}
                    onChange={(e) => setGBadgesText(e.target.value)}
                  />
                </div>

                <div className="admin-field admin-form-span-2">
                  <label className="admin-label">封面图（支持上传至图床或填写外链）</label>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      className="admin-input"
                      placeholder="https://... 或点击右侧上传封面图（推荐 16:9 横图）"
                      value={gCoverUrl}
                      onChange={(e) => setGCoverUrl(e.target.value)}
                    />
                    <input
                      ref={coverInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void onUploadCover(file);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => coverInputRef.current?.click()}
                      disabled={uploadingCover}
                    >
                      <ImagePlus size={14} />
                      <span>{uploadingCover ? "上传中…" : "上传封面"}</span>
                    </button>
                  </div>
                </div>

                <div className="admin-field admin-form-span-2">
                  <label className="admin-label">外部链接（选填）</label>
                  <input
                    className="admin-input"
                    placeholder="官网 / Wiki / 商店链接（如 https://...）"
                    value={gUrl}
                    onChange={(e) => setGUrl(e.target.value)}
                  />
                </div>

                <div className="admin-field admin-form-span-2">
                  <label className="admin-label">个人简评 / 游玩记忆（选填）</label>
                  <textarea
                    className="admin-input"
                    rows={2}
                    placeholder="记录这款游戏给你的感受、阵容心得或难忘瞬间…"
                    value={gNote}
                    onChange={(e) => setGNote(e.target.value)}
                  />
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={gPinned}
                      onChange={(e) => setGPinned(e.target.checked)}
                    />
                    <span>在所属平台置顶展示</span>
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
                      checked={gVisible}
                      onChange={(e) => setGVisible(e.target.checked)}
                    />
                    <span>在前台公开显示</span>
                  </label>
                </div>

                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={saving}
                >
                  <Plus size={14} />
                  <span>
                    {saving
                      ? "保存中…"
                      : editingGameId
                        ? "保存修改"
                        : "添加到游戏藏馆"}
                  </span>
                </button>
              </div>
            </form>
          </section>

          <section className="admin-card">
            <h2 className="admin-card-title">
              <span>已收录的多平台游戏（{filteredGames.length}）</span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`admin-btn admin-btn-sm${filterGroup === "all" ? " admin-btn-primary" : ""}`}
                  onClick={() => setFilterGroup("all")}
                >
                  全部 ({games.length})
                </button>
                {GAME_PLATFORM_GROUPS.map((group) => {
                  const cnt = games.filter(
                    (g) => g.platformGroup === group,
                  ).length;
                  return (
                    <button
                      key={group}
                      type="button"
                      className={`admin-btn admin-btn-sm${filterGroup === group ? " admin-btn-primary" : ""}`}
                      onClick={() => setFilterGroup(group)}
                    >
                      {GAME_PLATFORM_GROUP_LABELS[group]} ({cnt})
                    </button>
                  );
                })}
              </div>
            </h2>

            {filteredGames.length === 0 ? (
              <p className="admin-help">
                当前分组还没有游戏记录，可在上方表单添加手机端（如 FGO、碧蓝航线）、主机端（Switch / PS5）或 PC 独立端游戏。
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {filteredGames.map((item) => {
                  const realIdx = games.findIndex((g) => g.id === item.id);
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "96px minmax(0, 1fr) auto",
                        gap: 14,
                        alignItems: "center",
                        padding: 12,
                        borderRadius: 6,
                        border: "1px solid var(--border)",
                        background: "var(--surface-muted)",
                        opacity: item.visible ? 1 : 0.6,
                      }}
                    >
                      <div
                        style={{
                          width: 96,
                          aspectRatio: "16 / 9",
                          borderRadius: 4,
                          overflow: "hidden",
                          background: "var(--surface)",
                          border: "1px solid var(--border)",
                          display: "grid",
                          placeItems: "center",
                          fontSize: 12,
                          color: "var(--text-muted)",
                        }}
                      >
                        {item.coverUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.coverUrl}
                            alt={item.title}
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                            }}
                          />
                        ) : (
                          <span>{item.platformLabel}</span>
                        )}
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: 8,
                            marginBottom: 4,
                          }}
                        >
                          <strong>{item.title}</strong>
                          <span className="admin-help">
                            {GAME_PLATFORM_GROUP_LABELS[item.platformGroup]} ·{" "}
                            {item.platformLabel}
                          </span>
                          <span className="admin-help">
                            [{PLATFORM_GAME_STATUS_LABELS[item.status]}]
                          </span>
                          {item.pinned ? (
                            <span
                              style={{
                                fontSize: 12,
                                color: "var(--accent)",
                                fontWeight: 600,
                              }}
                            >
                              置顶
                            </span>
                          ) : null}
                          {!item.visible ? (
                            <span className="admin-help">（已隐藏）</span>
                          ) : null}
                        </div>
                        <div className="admin-help">
                          {[item.region, item.progress, item.hoursPlayed]
                            .filter(Boolean)
                            .join(" · ") || item.note || "暂无补充说明"}
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => onMoveGame(item.id, -1)}
                          disabled={realIdx <= 0 || saving}
                          aria-label="上移"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => onMoveGame(item.id, 1)}
                          disabled={realIdx >= games.length - 1 || saving}
                          aria-label="下移"
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => startEditGame(item)}
                          aria-label="编辑"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => onDeleteGame(item.id, item.title)}
                          disabled={saving}
                          aria-label="删除"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* TAB 2: Steam Real-time Integration */}
      {activeTab === "steam" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="admin-card">
            <h2 className="admin-card-title">
              <span>Steam 绑定与同步状态</span>
              <Link
                href="/admin/settings#oauth"
                className="admin-btn admin-btn-sm"
              >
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
                    {snapshotMeta.dataSource === "web_api"
                      ? "Web API"
                      : "公开 XML"}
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
              void persistConfig(undefined, "Steam 联动配置已保存");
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
                      setSteamSource(e.target.value as SteamSourceMode)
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
                    onChange={(e) => setCustomSteamId(e.target.value)}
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
                    onChange={(e) => setRecentGamesLimit(Number(e.target.value))}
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
                    onChange={(e) => setCacheTtlMinutes(Number(e.target.value))}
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
                        onChange={(e) => setSteamEnabled(e.target.checked)}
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
                        onChange={(e) => setAutoSync(e.target.checked)}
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
                        onChange={(e) => setShowBadges(e.target.checked)}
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
                        onChange={(e) => setShowAchievements(e.target.checked)}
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
                              <option key={choice.appId} value={String(choice.appId)}>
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
                                updateGameNote(idx, {
                                  gameName: e.target.value,
                                })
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
                                  appId:
                                    Number.parseInt(e.target.value, 10) || 0,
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
      ) : null}

      {/* TAB 3: Page Settings */}
      {activeTab === "page" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void persistConfig(undefined, "页面基础设置已保存");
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
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="admin-field">
                <label className="admin-label">进入页面默认平台视图</label>
                <select
                  className="admin-input"
                  value={defaultPlatformTab}
                  onChange={(e) =>
                    setDefaultPlatformTab(e.target.value as GameViewTab)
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
                  onChange={(e) => setSubtitle(e.target.value)}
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
      ) : null}
    </div>
  );
}
