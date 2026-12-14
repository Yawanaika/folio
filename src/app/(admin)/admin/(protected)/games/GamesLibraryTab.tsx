"use client";

import { useRef, useState, type SubmitEvent } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Pencil, Plus, Trash2, X } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  GAME_PLATFORM_GROUPS,
  GAME_PLATFORM_GROUP_LABELS,
  GAME_PLATFORM_SUB_PRESETS,
  PLATFORM_GAME_STATUSES,
  PLATFORM_GAME_STATUS_LABELS,
  type GamePlatformGroup,
  type PlatformGameEntry,
  type PlatformGameStatus,
} from "@/server/modules/games/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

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

export function GamesLibraryTab({
  games,
  saving,
  onPersistGames,
  onNotice,
}: {
  games: PlatformGameEntry[];
  saving: boolean;
  onPersistGames: (
    nextGames: PlatformGameEntry[],
    okMessage: string,
  ) => Promise<boolean>;
  onNotice: (notice: AdminNotice) => void;
}) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [filterGroup, setFilterGroup] = useState<GamePlatformGroup | "all">(
    "all",
  );
  const [uploadingCover, setUploadingCover] = useState(false);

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
    onNotice(null);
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

  async function onUploadCover(file: File) {
    setUploadingCover(true);
    onNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setGCoverUrl(uploaded.url);
      onNotice({ type: "ok", text: "游戏封面已上传至自建图床" });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "上传失败"),
      });
    } finally {
      setUploadingCover(false);
    }
  }

  async function onSubmitGame(e: SubmitEvent) {
    e.preventDefault();
    if (!gTitle.trim()) {
      onNotice({ type: "error", text: "请填写游戏名称" });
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

    const ok = await onPersistGames(
      nextGames,
      editingGameId
        ? `已更新《${entry.title}》`
        : `已添加《${entry.title}》至游戏藏馆`,
    );
    if (ok) {
      resetGameForm();
    }
  }

  async function onDeleteGame(id: string, name: string) {
    if (!window.confirm(`确认删除《${name}》？此操作不可撤销。`)) return;
    const nextGames = games.filter((g) => g.id !== id);
    const ok = await onPersistGames(nextGames, `已删除《${name}》`);
    if (ok && editingGameId === id) {
      resetGameForm();
    }
  }

  const filteredGames =
    filterGroup === "all"
      ? games
      : games.filter((g) => g.platformGroup === filterGroup);

  async function onMoveGame(id: string, direction: -1 | 1) {
    const filteredIdx = filteredGames.findIndex((g) => g.id === id);
    if (filteredIdx < 0) return;
    const neighbor = filteredGames[filteredIdx + direction];
    if (!neighbor) return;

    const realIdx = games.findIndex((g) => g.id === id);
    const swapIdx = games.findIndex((g) => g.id === neighbor.id);
    if (realIdx < 0 || swapIdx < 0) return;

    const nextGames = games.slice();
    const tmp = nextGames[realIdx]!;
    nextGames[realIdx] = nextGames[swapIdx]!;
    nextGames[swapIdx] = tmp;
    await onPersistGames(nextGames, "已更新游戏排序");
  }

  return (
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
              <label className="admin-label">
                封面图（支持上传至图床或填写外链）
              </label>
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
                  accept={IMAGE_ACCEPT_ATTR}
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
              const cnt = games.filter((g) => g.platformGroup === group).length;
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
            {filteredGames.map((item, filteredIdx) => (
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
                    color: "var(--ink-muted)",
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
                      .join(" · ") ||
                      item.note ||
                      "暂无补充说明"}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    onClick={() => void onMoveGame(item.id, -1)}
                    disabled={filteredIdx <= 0 || saving}
                    aria-label="上移"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    onClick={() => void onMoveGame(item.id, 1)}
                    disabled={filteredIdx >= filteredGames.length - 1 || saving}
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
                    onClick={() => void onDeleteGame(item.id, item.title)}
                    disabled={saving}
                    aria-label="删除"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
