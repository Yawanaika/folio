"use client";

import { useMemo, useState } from "react";
import { OAuthProviderIcon } from "@/components/OAuthProviderIcons";
import {
  buildSteamBadgeUrl,
  GAME_PLATFORM_GROUPS,
  GAME_PLATFORM_GROUP_LABELS,
  GAME_VIEW_TAB_LABELS,
  PLATFORM_GAME_STATUS_LABELS,
  type GameNoteEntry,
  type GamePlatformGroup,
  type GamesPublicView,
  type GameViewTab,
  type PlatformGameEntry,
  type PlatformGameStatus,
  type SteamGameBadgeDto,
  type SteamGameItemDto,
} from "@/server/modules/games/contracts";

function formatHours(minutes: number): string {
  if (minutes <= 0) return "0 小时";
  const hours = minutes / 60;
  if (hours >= 100) {
    return `${Math.round(hours).toLocaleString("zh-CN")} 小时`;
  }
  return `${hours.toFixed(1)} 小时`;
}

function formatCompactHours(minutes: number): string {
  if (minutes <= 0) return "0 h";
  const hours = minutes / 60;
  if (hours >= 100) {
    return `${Math.round(hours).toLocaleString("zh-CN")} h`;
  }
  return `${hours.toFixed(1)} h`;
}

function formatDateShort(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${m}-${day} ${hh}:${mm}`;
}

function platformStatusClass(status: PlatformGameStatus): string {
  switch (status) {
    case "playing":
      return "games-pstatus is-playing";
    case "daily":
      return "games-pstatus is-daily";
    case "completed":
      return "games-pstatus is-completed";
    case "platinum":
      return "games-pstatus is-platinum";
    case "backlog":
      return "games-pstatus is-backlog";
    case "wishlist":
      return "games-pstatus is-wishlist";
  }
}

function BadgeMedalSvg({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <circle cx="12" cy="9" r="6" />
      <path d="M8.5 14.5 7 22l5-2.5L17 22l-1.5-7.5" />
    </svg>
  );
}

function SteamCoverImage({
  title,
  primaryUrl,
  fallbackUrl,
  className = "games-cover-img",
}: {
  title: string;
  primaryUrl: string;
  fallbackUrl?: string;
  className?: string;
}) {
  const [stage, setStage] = useState<0 | 1 | 2>(primaryUrl ? 0 : 2);
  const src = stage === 0 ? primaryUrl : stage === 1 ? fallbackUrl || "" : "";

  if (stage === 2 || !src) {
    return (
      <div className="games-cover-plate" aria-hidden="true">
        <span className="games-cover-monogram">
          {title.trim().slice(0, 1).toUpperCase() || "G"}
        </span>
        <span className="games-cover-plate-name">{title}</span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={title}
      className={className}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => {
        if (stage === 0 && fallbackUrl && fallbackUrl !== primaryUrl) {
          setStage(1);
        } else {
          setStage(2);
        }
      }}
    />
  );
}

function SteamBadgeRow({
  game,
  steamId64,
}: {
  game: SteamGameItemDto;
  steamId64: string;
}) {
  const badges: SteamGameBadgeDto[] = game.badges ?? [];
  const defaultCardsUrl = buildSteamBadgeUrl(steamId64, game.appId, false);

  if (badges.length === 0) {
    return (
      <div className="games-badge-row is-empty">
        <span className="games-badge-row-label">
          <BadgeMedalSvg size={13} />
          <span>游戏徽章</span>
        </span>
        <a
          href={defaultCardsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="games-badge-empty-link"
        >
          暂未合成 · 查看卡牌 ↗
        </a>
      </div>
    );
  }

  return (
    <div className="games-badge-row">
      <span className="games-badge-row-label">
        <BadgeMedalSvg size={13} />
        <span>游戏徽章</span>
      </span>
      <div className="games-badge-pills">
        {badges.map((badge) => {
          const iconSrc = badge.iconUrl || game.iconUrl;
          const dateLabel = badge.completionTime
            ? formatDateShort(badge.completionTime)
            : badge.unlockedText;
          const tierLabel = badge.isFoil
            ? `闪亮 Lv.${badge.level || 1}`
            : `Lv.${badge.level}`;

          return (
            <a
              key={`${badge.badgeId}-${badge.isFoil ? "foil" : "std"}-${badge.level}`}
              href={badge.badgeUrl || defaultCardsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`games-steam-badge-pill${badge.isFoil ? " is-foil" : ""}`}
              title={
                dateLabel
                  ? `${badge.name ? `${badge.name} · ` : ""}解锁于 ${dateLabel}`
                  : "查看 Steam 游戏徽章"
              }
            >
              {iconSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={iconSrc}
                  alt={badge.name || `${game.name} 徽章`}
                  className="games-steam-badge-icon"
                  referrerPolicy="no-referrer"
                />
              ) : null}
              <span className="games-steam-badge-tier">
                {badge.name ? `${badge.name} · ${tierLabel}` : `徽章 ${tierLabel}`}
              </span>
              {badge.xp > 0 ? (
                <span className="games-steam-badge-xp">+{badge.xp} XP</span>
              ) : null}
              {dateLabel ? (
                <span className="games-steam-badge-date">{dateLabel}</span>
              ) : null}
            </a>
          );
        })}
      </div>
    </div>
  );
}

function PlatformGameCard({ item }: { item: PlatformGameEntry }) {
  return (
    <article className="games-platform-card">
      <div className="games-platform-media">
        <SteamCoverImage
          title={item.title}
          primaryUrl={item.coverUrl}
        />
        <span className="games-platform-chip">
          {item.platformLabel || GAME_PLATFORM_GROUP_LABELS[item.platformGroup]}
        </span>
        {item.pinned ? (
          <span className="games-pinned-chip">置顶</span>
        ) : null}
        {item.hoursPlayed ? (
          <span className="games-cover-hours">{item.hoursPlayed}</span>
        ) : null}
      </div>

      <div className="games-platform-body">
        <div className="games-platform-meta">
          <span className={platformStatusClass(item.status)}>
            {PLATFORM_GAME_STATUS_LABELS[item.status]}
          </span>
          {item.region ? (
            <span className="games-region-tag">{item.region}</span>
          ) : null}
          {item.rating > 0 ? (
            <span
              className="games-rating-stars"
              aria-label={`评分 ${item.rating} / 5`}
            >
              {"★".repeat(item.rating)}
              <span className="games-rating-empty">
                {"☆".repeat(5 - item.rating)}
              </span>
            </span>
          ) : null}
        </div>

        <h3 className="games-platform-title">
          {item.url ? (
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              {item.title} <span aria-hidden="true">↗</span>
            </a>
          ) : (
            item.title
          )}
        </h3>

        {item.progress ? (
          <div className="games-platform-progress">{item.progress}</div>
        ) : null}

        {item.note ? (
          <p className="games-platform-note">{item.note}</p>
        ) : null}

        {item.badges.length > 0 ? (
          <div className="games-platform-badges">
            {item.badges.map((tag) => (
              <span key={tag} className="games-platform-badge">
                {tag}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function GamesShowcaseClient({ data }: { data: GamesPublicView }) {
  const { config, steam, resolvedHandle } = data;
  const [activeTab, setActiveTab] = useState<GameViewTab>(
    config.defaultPlatformTab || "all",
  );

  const notesByAppId = useMemo(() => {
    const map = new Map<number, GameNoteEntry>();
    for (const entry of config.gameNotes) {
      map.set(entry.appId, entry);
    }
    return map;
  }, [config.gameNotes]);

  const gamesByPlatform = useMemo(() => {
    const grouped: Record<GamePlatformGroup, PlatformGameEntry[]> = {
      pc: [],
      mobile: [],
      console: [],
      handheld: [],
    };
    const sorted = config.games.slice().sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return 0;
    });
    for (const item of sorted) {
      grouped[item.platformGroup].push(item);
    }
    return grouped;
  }, [config.games]);

  const steamRecentCount = config.steamEnabled ? (steam?.recentGames.length ?? 0) : 0;
  const totalPlatformGames = config.games.length;

  const tabCounts = useMemo<Record<GameViewTab, number>>(
    () => ({
      all: steamRecentCount + totalPlatformGames,
      pc: steamRecentCount + gamesByPlatform.pc.length,
      mobile: gamesByPlatform.mobile.length,
      console: gamesByPlatform.console.length,
      handheld: gamesByPlatform.handheld.length,
    }),
    [steamRecentCount, totalPlatformGames, gamesByPlatform],
  );

  // Show tabs that either have games, are active, or represent PC when Steam is enabled
  const visibleTabs = useMemo(() => {
    const tabs: GameViewTab[] = ["all"];
    for (const group of GAME_PLATFORM_GROUPS) {
      if (
        tabCounts[group] > 0 ||
        (group === "pc" && config.steamEnabled) ||
        activeTab === group
      ) {
        tabs.push(group);
      }
    }
    return tabs;
  }, [tabCounts, config.steamEnabled, activeTab]);

  const showSteamSection =
    config.steamEnabled && (activeTab === "all" || activeTab === "pc");

  const visiblePlatformGroups: GamePlatformGroup[] =
    activeTab === "all"
      ? GAME_PLATFORM_GROUPS.filter((g) => gamesByPlatform[g].length > 0)
      : [activeTab];

  const hasAnyContent =
    (config.steamEnabled && steam !== null) || totalPlatformGames > 0;

  if (!hasAnyContent) {
    return (
      <div className="empty-sheet">
        <p style={{ margin: "0 0 8px" }}>
          游戏藏馆尚未收录内容
          {resolvedHandle ? `（Steam 目标账号：${resolvedHandle}）` : ""}。
        </p>
        <p
          style={{
            margin: 0,
            fontSize: "var(--text-sm)",
            color: "var(--ink-muted)",
          }}
        >
          可前往管理后台「游戏藏馆」同步 Steam 动态（在「站点与图床 → 第三方登录 → Steam」配置 Web API Key 或绑定 Steam 账号），并添加 PC / 手机端 / 主机等平台游戏档案。
        </p>
      </div>
    );
  }

  return (
    <div className="games-wrap">
      {/* Multi-Platform Filter Tabs */}
      {visibleTabs.length > 1 ? (
        <nav className="games-platform-nav" aria-label="游戏平台筛选">
          <div className="filter-tabs" role="tablist">
            {visibleTabs.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                className={`filter-tab filter-tab-btn${activeTab === tab ? " active" : ""}`}
                onClick={() => setActiveTab(tab)}
              >
                <span>{GAME_VIEW_TAB_LABELS[tab]}</span>
                {tabCounts[tab] > 0 ? (
                  <span className="games-tab-count">{tabCounts[tab]}</span>
                ) : null}
              </button>
            ))}
          </div>
        </nav>
      ) : null}

      {/* PC · Steam Section (Profile Card + Recent Activity Cards with Badges & Achievements) */}
      {showSteamSection && steam ? (
        <div className="games-steam-block">
          <section className="games-profile-card" aria-label="Steam 玩家档案">
            <div className="games-profile-main">
              <div className="games-profile-identity">
                <div
                  className={`games-avatar-ring is-${steam.profile.onlineState}`}
                >
                  {steam.profile.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={steam.profile.avatar}
                      alt={steam.profile.personaName}
                      className="games-avatar-img"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="games-avatar-fallback">
                      {steam.profile.personaName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>

                <div className="games-profile-info">
                  <div className="games-profile-name-row">
                    <span className="games-platform-kicker">
                      <OAuthProviderIcon provider="steam" size={13} />
                      <span>PC · Steam</span>
                    </span>
                    <h2 className="games-profile-name">
                      {steam.profile.personaName}
                    </h2>
                    {steam.profile.steamLevel !== null ? (
                      <span
                        className="games-level-badge"
                        title={`Steam 等级 ${steam.profile.steamLevel}`}
                      >
                        Lv.{steam.profile.steamLevel}
                      </span>
                    ) : null}
                    <span
                      className={`games-status-pill is-${steam.profile.onlineState}`}
                    >
                      <span className="games-status-dot" aria-hidden="true" />
                      <span>{steam.profile.statusLabel}</span>
                    </span>
                  </div>

                  <div className="games-profile-sub">
                    <span>
                      {steam.profile.vanityId
                        ? `steamcommunity.com/id/${steam.profile.vanityId}`
                        : `SteamID ${steam.profile.steamId64}`}
                    </span>
                    {steam.profile.memberSince ? (
                      <span className="games-profile-meta-sep">
                        入坑于 {formatDateShort(steam.profile.memberSince)}
                      </span>
                    ) : null}
                    <span className="games-profile-meta-sep">
                      同步于 {formatSyncTime(steam.syncedAt)}
                    </span>
                  </div>
                </div>
              </div>

              {steam.profile.profileUrl ? (
                <a
                  href={steam.profile.profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="games-profile-link"
                >
                  <span>Steam 主页</span>
                  <span aria-hidden="true">↗</span>
                </a>
              ) : null}
            </div>

            <div className="games-stats-strip">
              <div className="games-stat-cell">
                <span className="games-stat-label">游戏库</span>
                <strong className="games-stat-value">
                  {steam.stats.totalGames.toLocaleString("zh-CN")}
                </strong>
                <span className="games-stat-sub">
                  已游玩 {steam.stats.playedGames} 款
                </span>
              </div>

              <div className="games-stat-cell">
                <span className="games-stat-label">累计时长</span>
                <strong className="games-stat-value">
                  {formatCompactHours(steam.stats.totalPlaytimeMinutes)}
                </strong>
                <span className="games-stat-sub">Steam 历史总记录</span>
              </div>

              <div className="games-stat-cell">
                <span className="games-stat-label">近 2 周游玩</span>
                <strong className="games-stat-value">
                  {formatCompactHours(steam.stats.recent2WeeksMinutes)}
                </strong>
                <span className="games-stat-sub">
                  活跃{" "}
                  {
                    steam.recentGames.filter((g) => g.playtime2WeeksMinutes > 0)
                      .length
                  }{" "}
                  款游戏
                </span>
              </div>

              <div className="games-stat-cell">
                <span className="games-stat-label">Steam 徽章</span>
                <strong className="games-stat-value">
                  {steam.stats.badgesCount > 0
                    ? `${steam.stats.badgesCount} 枚`
                    : `${steam.recentGames.length} 动态`}
                </strong>
                <span className="games-stat-sub">
                  {steam.profile.playerXp !== null
                    ? `总经验 ${steam.profile.playerXp.toLocaleString("zh-CN")} XP`
                    : steam.dataSource === "web_api"
                      ? "Steam Web API 同步"
                      : "公开档案同步"}
                </span>
              </div>
            </div>
          </section>

          {steam.recentGames.length > 0 ? (
            <section className="games-section" aria-label="Steam 最新游戏动态">
              <h2 className="section-heading">
                <span>Steam 最新动态</span>
                <span className="section-more">
                  {steam.stats.recent2WeeksMinutes > 0
                    ? `过去 2 周共 ${formatHours(steam.stats.recent2WeeksMinutes)}`
                    : "最近游玩记录"}
                </span>
              </h2>

              <div className="games-recent-list">
                {steam.recentGames.map((game) => {
                  const isPlayingNow = steam.profile.currentGameId === game.appId;
                  const noteEntry = notesByAppId.get(game.appId);
                  const ach = config.showAchievements ? game.achievements : null;
                  const coverPrimary = noteEntry?.coverUrl || game.headerUrl;

                  return (
                    <article
                      key={game.appId}
                      className={`games-activity-card${isPlayingNow ? " is-playing-now" : ""}`}
                    >
                      <a
                        href={game.storeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="games-activity-media"
                        aria-label={`查看 ${game.name} Steam 商店页面`}
                      >
                        <SteamCoverImage
                          title={game.name}
                          primaryUrl={coverPrimary}
                          fallbackUrl={game.fallbackHeaderUrl}
                        />
                        {isPlayingNow ? (
                          <span className="games-live-badge">
                            <span
                              className="games-status-dot"
                              aria-hidden="true"
                            />
                            <span>正在游玩</span>
                          </span>
                        ) : null}
                      </a>

                      <div className="games-activity-body">
                        <div className="games-activity-top">
                          <div className="games-activity-title-wrap">
                            <h3 className="games-activity-title">
                              <a
                                href={game.storeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {game.name}
                              </a>
                            </h3>
                            {noteEntry?.badge ? (
                              <span className="games-custom-badge">
                                {noteEntry.badge}
                              </span>
                            ) : null}
                          </div>

                          <div className="games-activity-hours">
                            <span className="games-hours-primary">
                              总时长 {formatHours(game.playtimeForeverMinutes)}
                            </span>
                            <span className="games-hours-meta">
                              {game.playtime2WeeksMinutes > 0
                                ? `近 2 周 ${formatHours(game.playtime2WeeksMinutes)}`
                                : game.lastPlayedAt
                                  ? `最后游玩 ${formatDateShort(game.lastPlayedAt)}`
                                  : "Steam 记录"}
                            </span>
                          </div>
                        </div>

                        {noteEntry?.note ? (
                          <p className="games-item-note">{noteEntry.note}</p>
                        ) : null}

                        <div className="games-steam-extras">
                          {/* Game Badges */}
                          {config.showBadges ? (
                            <SteamBadgeRow
                              game={game}
                              steamId64={steam.profile.steamId64}
                            />
                          ) : null}

                          {/* Achievement Progress & Real Achievement Icon Strip */}
                          {config.showAchievements ? (
                            ach && ach.total > 0 ? (
                              <div className="games-ach-block">
                                <div className="games-ach-head">
                                  <span className="games-ach-label">
                                    成就进度
                                    {ach.isPerfect ? (
                                      <span className="games-perfect-pill">
                                        全成就达成
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className="games-ach-count">
                                    {ach.unlocked} / {ach.total} ({ach.percent}%)
                                  </span>
                                </div>

                                <div
                                  className="games-ach-track"
                                  role="progressbar"
                                  aria-valuenow={ach.percent}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-label={`${game.name} 成就进度 ${ach.percent}%`}
                                >
                                  <div
                                    className={`games-ach-fill${ach.isPerfect ? " is-perfect" : ""}`}
                                    style={{ width: `${ach.percent}%` }}
                                  />
                                </div>

                                {ach.recentUnlocked.length > 0 ? (
                                  <div className="games-ach-showcase">
                                    {ach.recentUnlocked.map((item) => {
                                      const tooltip = [
                                        item.name,
                                        item.description,
                                        item.unlockedAt
                                          ? `解锁于 ${formatDateShort(item.unlockedAt)}`
                                          : "",
                                      ]
                                        .filter(Boolean)
                                        .join(" · ");

                                      if (item.iconUrl) {
                                        return (
                                          <span
                                            key={item.apiName}
                                            className="games-ach-icon-tile"
                                            title={tooltip}
                                          >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                              src={item.iconUrl}
                                              alt={item.name}
                                              className="games-ach-icon-img"
                                              loading="lazy"
                                              referrerPolicy="no-referrer"
                                            />
                                          </span>
                                        );
                                      }
                                      return (
                                        <span
                                          key={item.apiName}
                                          className="games-ach-chip"
                                          title={tooltip}
                                        >
                                          {item.name}
                                        </span>
                                      );
                                    })}
                                    {ach.unlocked > ach.recentUnlocked.length ? (
                                      <span
                                        className="games-ach-more-tile"
                                        title={`共已解锁 ${ach.unlocked} 项成就`}
                                      >
                                        +{ach.unlocked - ach.recentUnlocked.length}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                              </div>
                            ) : (
                              <div className="games-ach-empty">
                                <span>成就进度</span>
                                <span>
                                  {steam.dataSource === "public_xml"
                                    ? "配置 Steam Web API Key 后可展示成就进度"
                                    : "该游戏暂无公开成就数据"}
                                </span>
                              </div>
                            )
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* Multi-Platform Curated Games Sections (PC non-Steam / Mobile / Console / Handheld) */}
      {visiblePlatformGroups.map((group) => {
        const items = gamesByPlatform[group];
        if (items.length === 0) {
          if (activeTab !== "all" && !(group === "pc" && showSteamSection && steam)) {
            return (
              <div key={group} className="empty-sheet">
                {GAME_PLATFORM_GROUP_LABELS[group]} 暂无收录游戏。
              </div>
            );
          }
          return null;
        }

        const headingTitle =
          group === "pc" && showSteamSection && steam
            ? "PC 端 · 更多平台游戏"
            : GAME_PLATFORM_GROUP_LABELS[group];

        return (
          <section
            key={group}
            className="games-section"
            aria-label={headingTitle}
          >
            <h2 className="section-heading">
              <span>{headingTitle}</span>
              <span className="section-more">{items.length} 款</span>
            </h2>

            <div className="games-platform-grid">
              {items.map((item) => (
                <PlatformGameCard key={item.id} item={item} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
