"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatIsoDateShort as formatDateShort,
  formatSyncTime,
} from "@/app/(site)/_components/format";
import {
  ANIME_MEDIA_TYPES,
  ANIME_MEDIA_TYPE_LABELS,
  ANIME_MEDIA_TYPE_SHORT_LABELS,
  ANIME_SORT_LABELS,
  ANIME_SORT_OPTIONS,
  getAnimeStatusLabel,
  getAnimeViewTabLabel,
  type AnimeMediaType,
  type AnimeSortOption,
  type AnimeViewTab,
} from "@/lib/anime-meta";
import type {
  AnimeItemDto,
  AnimePublicView,
} from "@/server/modules/anime/contracts";

const PAGE_SIZE = 24;

function computeProgressPercent(item: AnimeItemDto): number | null {
  if (item.mediaType === "book") {
    if (item.volumes > 0) {
      return Math.max(
        0,
        Math.min(100, Math.round((item.volStatus / item.volumes) * 100)),
      );
    }
    if (item.eps > 0) {
      return Math.max(
        0,
        Math.min(100, Math.round((item.epStatus / item.eps) * 100)),
      );
    }
    return null;
  }
  if (item.eps <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((item.epStatus / item.eps) * 100)));
}

function formatItemProgress(item: AnimeItemDto): string {
  if (item.mediaType === "book") {
    if (item.volumes > 0) {
      return `VOL ${item.volStatus} / ${item.volumes}`;
    }
    if (item.volStatus > 0) {
      return `VOL ${item.volStatus}`;
    }
    if (item.eps > 0) {
      return `话 ${item.epStatus} / ${item.eps}`;
    }
    if (item.epStatus > 0) {
      return `话 ${item.epStatus}`;
    }
    return "";
  }
  if (item.eps > 0) {
    return `EP ${item.epStatus} / ${item.eps}`;
  }
  if (item.epStatus > 0) {
    return `EP ${item.epStatus}`;
  }
  return "";
}

function formatTotalLengthMeta(item: AnimeItemDto): string {
  if (item.mediaType === "book") {
    if (item.volumes > 0) return `${item.volumes} 卷`;
    if (item.eps > 0) return `${item.eps} 话`;
    return "";
  }
  if (item.eps > 0) return `${item.eps} 话`;
  return "";
}

function AnimeCoverImage({
  title,
  primaryUrl,
  fallbackUrl,
  className = "anime-cover-img",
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
      <div className="anime-cover-plate" aria-hidden="true">
        <span className="anime-cover-monogram">
          {title.trim().slice(0, 1).toUpperCase() || "B"}
        </span>
        <span className="anime-cover-plate-name">{title}</span>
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

function BangumiAvatar({
  nickname,
  avatarUrl,
}: {
  nickname: string;
  avatarUrl: string;
}) {
  const [failed, setFailed] = useState(!avatarUrl);

  if (failed || !avatarUrl) {
    return (
      <div className="anime-profile-avatar is-fallback" aria-hidden="true">
        {nickname.trim().slice(0, 1).toUpperCase() || "B"}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={avatarUrl}
      alt={nickname}
      className="anime-profile-avatar"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

function resolveAvailableMediaTypes(data: AnimePublicView): AnimeMediaType[] {
  const set = new Set<AnimeMediaType>(data.config.syncMediaTypes);
  for (const item of data.items) {
    set.add(item.mediaType);
  }
  const ordered = ANIME_MEDIA_TYPES.filter((m) => set.has(m));
  return ordered.length > 0 ? ordered : ["anime"];
}

function resolveInitialMediaType(
  data: AnimePublicView,
  available: AnimeMediaType[],
): AnimeMediaType {
  const preferred = data.config.defaultMediaType;
  if (
    available.includes(preferred) &&
    data.items.some((item) => item.mediaType === preferred)
  ) {
    return preferred;
  }
  const firstWithItems = available.find((m) =>
    data.items.some((item) => item.mediaType === m),
  );
  if (firstWithItems) return firstWithItems;
  return available.includes(preferred) ? preferred : (available[0] ?? "anime");
}

function resolvePreferredTabForItems(
  scopedItems: AnimeItemDto[],
  preferred: AnimeViewTab,
  showDroppedTab: boolean,
): AnimeViewTab {
  const target =
    preferred === "dropped" && !showDroppedTab ? "watching" : preferred;
  if (target !== "all") {
    const hasPreferred = scopedItems.some((item) => item.status === target);
    if (!hasPreferred && scopedItems.length > 0) {
      if (scopedItems.some((i) => i.status === "watching")) return "watching";
      if (scopedItems.some((i) => i.status === "watched")) return "watched";
      return "all";
    }
  }
  return target;
}

export function AnimeShowcaseClient({ data }: { data: AnimePublicView }) {
  const { config, profile, items, configured, resolvedUsername, syncedAt } =
    data;

  const availableMediaTypes = useMemo(
    () => resolveAvailableMediaTypes(data),
    [data],
  );

  const [activeMediaType, setActiveMediaType] = useState<AnimeMediaType>(() =>
    resolveInitialMediaType(data, availableMediaTypes),
  );

  const [activeTab, setActiveTab] = useState<AnimeViewTab>(() => {
    const initialMedia = resolveInitialMediaType(data, availableMediaTypes);
    const scoped = data.items.filter((i) => i.mediaType === initialMedia);
    return resolvePreferredTabForItems(
      scoped,
      config.defaultTab,
      config.showDroppedTab,
    );
  });

  const [sortBy, setSortBy] = useState<AnimeSortOption>("updated");
  const [query, setQuery] = useState("");
  const [highRatedOnly, setHighRatedOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [selectedItem, setSelectedItem] = useState<AnimeItemDto | null>(null);

  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    if (!selectedItem) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setSelectedItem(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedItem]);

  const mediaCounts = useMemo(() => {
    const counts: Record<AnimeMediaType, number> = {
      anime: 0,
      book: 0,
      real: 0,
    };
    for (const item of items) {
      counts[item.mediaType] += 1;
    }
    return counts;
  }, [items]);

  const mediaScopedItems = useMemo(
    () => items.filter((item) => item.mediaType === activeMediaType),
    [items, activeMediaType],
  );

  const activeStats = useMemo(() => {
    let watching = 0;
    let watched = 0;
    let wish = 0;
    let totalEpisodes = 0;
    let totalVolumes = 0;
    let ratedCount = 0;
    let rateSum = 0;

    for (const item of mediaScopedItems) {
      if (item.status === "watching") watching += 1;
      else if (item.status === "watched") watched += 1;
      else if (item.status === "wish") wish += 1;
      totalEpisodes += Math.max(0, item.epStatus);
      totalVolumes += Math.max(0, item.volStatus);
      if (item.userRate > 0) {
        ratedCount += 1;
        rateSum += item.userRate;
      }
    }

    return {
      total: mediaScopedItems.length,
      watching,
      watched,
      wish,
      totalEpisodes,
      totalVolumes,
      averageUserRate:
        ratedCount > 0 ? Math.round((rateSum / ratedCount) * 10) / 10 : 0,
    };
  }, [mediaScopedItems]);

  const tabCounts = useMemo(() => {
    const counts: Record<AnimeViewTab, number> = {
      all: mediaScopedItems.length,
      watching: 0,
      watched: 0,
      wish: 0,
      on_hold: 0,
      dropped: 0,
    };
    for (const item of mediaScopedItems) {
      counts[item.status] += 1;
    }
    return counts;
  }, [mediaScopedItems]);

  const availableTabs = useMemo<AnimeViewTab[]>(() => {
    const tabs: AnimeViewTab[] = ["watching", "watched", "wish", "on_hold"];
    if (config.showDroppedTab) {
      tabs.push("dropped");
    }
    tabs.push("all");
    return tabs;
  }, [config.showDroppedTab]);

  const pinnedItems = useMemo(
    () => mediaScopedItems.filter((item) => item.pinned).slice(0, 6),
    [mediaScopedItems],
  );

  const indexedMediaItems = useMemo(
    () =>
      mediaScopedItems.map((item) => ({
        item,
        searchHay: [
          item.displayTitle,
          item.name,
          item.nameCn,
          item.badge,
          item.effectiveNote,
          ...item.userTags,
          ...item.subjectTags,
        ]
          .join(" ")
          .toLowerCase(),
        updatedTs: Date.parse(item.bgmUpdatedAt) || 0,
      })),
    [mediaScopedItems],
  );

  const filteredItems = useMemo(() => {
    const kw = deferredQuery.trim().toLowerCase();
    const list = indexedMediaItems.filter(({ item, searchHay }) => {
      if (activeTab !== "all" && item.status !== activeTab) return false;
      if (highRatedOnly && item.userRate < 8) return false;
      if (kw && !searchHay.includes(kw)) return false;
      return true;
    });

    return list
      .sort((a, b) => {
        if (a.item.pinned !== b.item.pinned) return a.item.pinned ? -1 : 1;
        if (sortBy === "user_rate") {
          if (b.item.userRate !== a.item.userRate) {
            return b.item.userRate - a.item.userRate;
          }
          if (b.item.bgmScore !== a.item.bgmScore) {
            return b.item.bgmScore - a.item.bgmScore;
          }
        } else if (sortBy === "bgm_score") {
          if (b.item.bgmScore !== a.item.bgmScore) {
            return b.item.bgmScore - a.item.bgmScore;
          }
        } else if (sortBy === "air_year") {
          const ay = a.item.airYear ?? 0;
          const by = b.item.airYear ?? 0;
          if (by !== ay) return by - ay;
        }
        return b.updatedTs - a.updatedTs;
      })
      .map((entry) => entry.item);
  }, [indexedMediaItems, activeTab, highRatedOnly, deferredQuery, sortBy]);

  function onSwitchMediaType(next: AnimeMediaType) {
    if (next === activeMediaType) return;
    setActiveMediaType(next);
    setVisibleCount(PAGE_SIZE);
    const nextScoped = items.filter((i) => i.mediaType === next);
    setActiveTab((prevTab) =>
      resolvePreferredTabForItems(nextScoped, prevTab, config.showDroppedTab),
    );
  }

  const visibleItems = filteredItems.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);
  const isBookView = activeMediaType === "book";
  const showVolumesMetric =
    isBookView &&
    (activeStats.totalVolumes > 0 || activeStats.totalEpisodes === 0);

  if (!configured) {
    return (
      <section className="anime-empty-card">
        <p className="anime-empty-title">番剧藏馆尚未配置 Bangumi 账号</p>
        <p className="anime-empty-desc">
          请在管理后台「番剧藏馆」填写 Bangumi 用户名或 UID 并触发一次同步。
        </p>
      </section>
    );
  }

  return (
    <div className="anime-showcase">
      {/* Bangumi Profile & Stats Strip */}
      {(profile || config.showStats) && (
        <section className="anime-ledger-card" aria-label="Bangumi 档案与统计">
          <div className="anime-profile-row">
            <div className="anime-profile-ident">
              <BangumiAvatar
                nickname={profile?.nickname || resolvedUsername}
                avatarUrl={profile?.avatarUrl || ""}
              />
              <div className="anime-profile-text">
                <div className="anime-profile-name-line">
                  <span className="anime-profile-name">
                    {profile?.nickname || resolvedUsername}
                  </span>
                  <span className="anime-profile-badge">Bangumi</span>
                </div>
                {profile?.sign ? (
                  <p className="anime-profile-sign">{profile.sign}</p>
                ) : (
                  <p className="anime-profile-sign">@{resolvedUsername}</p>
                )}
              </div>
            </div>

            <div className="anime-profile-actions">
              {syncedAt ? (
                <span className="anime-sync-time">
                  同步于 {formatSyncTime(syncedAt)}
                </span>
              ) : null}
              <a
                href={
                  profile?.profileUrl ||
                  `https://bgm.tv/user/${encodeURIComponent(resolvedUsername)}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="anime-profile-link"
              >
                Bangumi 主页 ↗
              </a>
            </div>
          </div>

          {availableMediaTypes.length > 1 ? (
            <div
              className="anime-media-switcher"
              role="tablist"
              aria-label="切换 Bangumi 条目分类"
            >
              {availableMediaTypes.map((mediaType) => {
                const active = activeMediaType === mediaType;
                return (
                  <button
                    key={mediaType}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`anime-media-pill${active ? " is-active" : ""}`}
                    onClick={() => onSwitchMediaType(mediaType)}
                  >
                    <span>{ANIME_MEDIA_TYPE_LABELS[mediaType]}</span>
                    <span className="anime-media-pill-count">
                      {mediaCounts[mediaType]}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {config.showStats ? (
            <dl className="anime-stats-grid">
              <div className="anime-stat-cell">
                <dt>{getAnimeStatusLabel("watching", activeMediaType)}</dt>
                <dd>{activeStats.watching}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>{getAnimeStatusLabel("watched", activeMediaType)}</dt>
                <dd>{activeStats.watched}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>{getAnimeStatusLabel("wish", activeMediaType)}</dt>
                <dd>{activeStats.wish}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>
                  {availableMediaTypes.length > 1
                    ? `${ANIME_MEDIA_TYPE_SHORT_LABELS[activeMediaType]}收录`
                    : "总收录"}
                </dt>
                <dd>{activeStats.total}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>{showVolumesMetric ? "累计卷数" : "累计话数"}</dt>
                <dd>
                  {(showVolumesMetric
                    ? activeStats.totalVolumes
                    : activeStats.totalEpisodes
                  ).toLocaleString("zh-CN")}
                </dd>
              </div>
              <div className="anime-stat-cell">
                <dt>个人均分</dt>
                <dd>
                  {activeStats.averageUserRate > 0
                    ? activeStats.averageUserRate.toFixed(1)
                    : "—"}
                </dd>
              </div>
            </dl>
          ) : null}
        </section>
      )}

      {/* Pinned Favorites Spotlight */}
      {pinnedItems.length > 0 && !query.trim() && !highRatedOnly ? (
        <section className="anime-spotlight" aria-label="博主精选推荐">
          <div className="anime-section-head">
            <h2 className="anime-section-title">
              精选推荐 · {ANIME_MEDIA_TYPE_LABELS[activeMediaType]}
            </h2>
            <span className="anime-section-kicker">CURATED PICKS</span>
          </div>
          <div className="anime-spotlight-grid">
            {pinnedItems.map((item) => {
              const progressText = formatItemProgress(item);
              const pct = computeProgressPercent(item);
              return (
                <button
                  key={item.subjectId}
                  type="button"
                  className="anime-spotlight-card"
                  onClick={() => setSelectedItem(item)}
                >
                  <div className="anime-spotlight-poster">
                    <AnimeCoverImage
                      title={item.displayTitle}
                      primaryUrl={item.coverUrl}
                      fallbackUrl={item.coverFallbackUrl}
                    />
                  </div>
                  <div className="anime-spotlight-body">
                    <div className="anime-spotlight-top">
                      <span className="anime-badge-seal">
                        {item.badge || "精选"}
                      </span>
                      {config.showUserRate && item.userRate > 0 ? (
                        <span className="anime-rate-inline">
                          ★ {item.userRate}
                        </span>
                      ) : null}
                    </div>
                    <div className="anime-spotlight-title">
                      {item.displayTitle}
                    </div>
                    <div className="anime-spotlight-meta">
                      <span>
                        {getAnimeStatusLabel(item.status, item.mediaType)}
                      </span>
                      {item.airYear ? <span>· {item.airYear}</span> : null}
                      {progressText ? <span>· {progressText}</span> : null}
                    </div>
                    {pct !== null &&
                    (item.status === "watching" || item.status === "on_hold") ? (
                      <div className="anime-progress-track" aria-hidden="true">
                        <div
                          className="anime-progress-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    ) : null}
                    {config.showComments && item.effectiveNote ? (
                      <p className="anime-spotlight-note">
                        {item.effectiveNote}
                      </p>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Filter & Sort Toolbar */}
      <div className="anime-toolbar">
        <div
          className="anime-tabs"
          role="tablist"
          aria-label="按收藏状态筛选"
        >
          {availableTabs.map((tab) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                className={`anime-tab${active ? " is-active" : ""}`}
                onClick={() => {
                  setActiveTab(tab);
                  setVisibleCount(PAGE_SIZE);
                }}
              >
                <span>{getAnimeViewTabLabel(tab, activeMediaType)}</span>
                <span className="anime-tab-count">{tabCounts[tab]}</span>
              </button>
            );
          })}
        </div>

        <div className="anime-controls">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder={
              isBookView
                ? "搜索书名、原名或标签…"
                : "搜索名称、原名或标签…"
            }
            className="anime-search-input"
            aria-label="搜索条目"
          />

          {config.showUserRate ? (
            <button
              type="button"
              className={`anime-pill-toggle${highRatedOnly ? " is-active" : ""}`}
              onClick={() => {
                setHighRatedOnly((v) => !v);
                setVisibleCount(PAGE_SIZE);
              }}
              aria-pressed={highRatedOnly}
            >
              ★ 8分+
            </button>
          ) : null}

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as AnimeSortOption)}
            className="anime-sort-select"
            aria-label="排序方式"
          >
            {ANIME_SORT_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt === "air_year" && isBookView
                  ? "发售年份"
                  : ANIME_SORT_LABELS[opt]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Poster Grid */}
      {visibleItems.length === 0 ? (
        <section className="anime-empty-card">
          <p className="anime-empty-title">
            {mediaScopedItems.length === 0
              ? `尚未同步到公开的${ANIME_MEDIA_TYPE_LABELS[activeMediaType]}记录`
              : "当前筛选条件下没有匹配的条目"}
          </p>
        </section>
      ) : (
        <>
          <div className="anime-grid">
            {visibleItems.map((item) => {
              const showProgress =
                item.status === "watching" || item.status === "on_hold";
              const progressText = formatItemProgress(item);
              const pct = computeProgressPercent(item);
              const totalLenMeta = formatTotalLengthMeta(item);
              const displayTags = (
                item.userTags.length > 0 ? item.userTags : item.subjectTags
              ).slice(0, 3);

              return (
                <article key={item.subjectId} className="anime-card">
                  <button
                    type="button"
                    className="anime-card-trigger"
                    onClick={() => setSelectedItem(item)}
                    aria-label={`查看 ${item.displayTitle} 详情`}
                  >
                    <div className="anime-poster-wrap">
                      <AnimeCoverImage
                        title={item.displayTitle}
                        primaryUrl={item.coverUrl}
                        fallbackUrl={item.coverFallbackUrl}
                      />

                      <div className="anime-poster-top">
                        <span
                          className={`anime-status-chip is-${item.status}`}
                        >
                          {item.badge ||
                            getAnimeStatusLabel(item.status, item.mediaType)}
                        </span>
                        {config.showUserRate && item.userRate > 0 ? (
                          <span
                            className="anime-rate-chip"
                            title={`个人评分 ${item.userRate}/10`}
                          >
                            ★ {item.userRate}
                          </span>
                        ) : null}
                      </div>

                      {showProgress && progressText ? (
                        <div className="anime-poster-progress">
                          <span className="anime-poster-progress-label">
                            {progressText}
                          </span>
                          {pct !== null ? (
                            <span
                              className="anime-poster-progress-bar"
                              aria-hidden="true"
                            >
                              <span style={{ width: `${pct}%` }} />
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="anime-card-body">
                      <h3 className="anime-card-title">{item.displayTitle}</h3>
                      {item.nameCn && item.name !== item.nameCn ? (
                        <p className="anime-card-orig">{item.name}</p>
                      ) : null}

                      <div className="anime-card-meta">
                        {item.airYear ? <span>{item.airYear}</span> : null}
                        {config.showBgmScore && item.bgmScore > 0 ? (
                          <span>BGM {item.bgmScore.toFixed(1)}</span>
                        ) : null}
                        {config.showBgmScore && item.bgmRank > 0 ? (
                          <span>#{item.bgmRank}</span>
                        ) : null}
                        {!showProgress && totalLenMeta ? (
                          <span>{totalLenMeta}</span>
                        ) : null}
                      </div>

                      {displayTags.length > 0 ? (
                        <div className="anime-card-tags">
                          {displayTags.map((tag) => (
                            <span key={tag} className="anime-tag-pill">
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      {config.showComments && item.effectiveNote ? (
                        <blockquote className="anime-card-note">
                          {item.effectiveNote}
                        </blockquote>
                      ) : null}
                    </div>
                  </button>
                </article>
              );
            })}
          </div>

          {remainingCount > 0 ? (
            <div className="anime-load-more-wrap">
              <button
                type="button"
                className="anime-load-more-btn"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              >
                加载更多（剩余 {remainingCount} 部）
              </button>
            </div>
          ) : null}
        </>
      )}

      {/* Detail Modal */}
      {selectedItem && typeof document !== "undefined"
        ? createPortal(
            <div
              className="anime-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="anime-modal-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setSelectedItem(null);
                }
              }}
            >
          <div className="anime-modal-panel">
            <button
              type="button"
              className="anime-modal-close"
              onClick={() => setSelectedItem(null)}
              aria-label="关闭详情"
            >
              ×
            </button>

            <div className="anime-modal-grid">
              <div className="anime-modal-poster">
                <AnimeCoverImage
                  title={selectedItem.displayTitle}
                  primaryUrl={selectedItem.coverUrl}
                  fallbackUrl={selectedItem.coverFallbackUrl}
                />
              </div>

              <div className="anime-modal-info">
                <div className="anime-modal-badges">
                  <span
                    className={`anime-status-chip is-${selectedItem.status}`}
                  >
                    {getAnimeStatusLabel(
                      selectedItem.status,
                      selectedItem.mediaType,
                    )}
                  </span>
                  <span className="anime-tag-pill">
                    {ANIME_MEDIA_TYPE_LABELS[selectedItem.mediaType]}
                  </span>
                  {selectedItem.badge ? (
                    <span className="anime-badge-seal">
                      {selectedItem.badge}
                    </span>
                  ) : null}
                  {selectedItem.pinned ? (
                    <span className="anime-badge-seal">置顶精选</span>
                  ) : null}
                </div>

                <h2 id="anime-modal-title" className="anime-modal-title">
                  {selectedItem.displayTitle}
                </h2>
                {selectedItem.nameCn &&
                selectedItem.name !== selectedItem.nameCn ? (
                  <p className="anime-modal-orig">{selectedItem.name}</p>
                ) : null}

                <dl className="anime-modal-meta">
                  {selectedItem.airDate ? (
                    <div>
                      <dt>
                        {selectedItem.mediaType === "book" ? "发售" : "首播"}
                      </dt>
                      <dd>{selectedItem.airDate}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>进度</dt>
                    <dd>
                      {formatItemProgress(selectedItem) ||
                        formatTotalLengthMeta(selectedItem) ||
                        "—"}
                    </dd>
                  </div>
                  {selectedItem.mediaType === "book" &&
                  (selectedItem.volumes > 0 || selectedItem.volStatus > 0) &&
                  (selectedItem.eps > 0 || selectedItem.epStatus > 0) ? (
                    <div>
                      <dt>话数</dt>
                      <dd>
                        {selectedItem.eps > 0
                          ? `${selectedItem.epStatus} / ${selectedItem.eps} 话`
                          : `${selectedItem.epStatus} 话`}
                      </dd>
                    </div>
                  ) : null}
                  {config.showUserRate ? (
                    <div>
                      <dt>个人评分</dt>
                      <dd>
                        {selectedItem.userRate > 0
                          ? `★ ${selectedItem.userRate} / 10`
                          : "未评"}
                      </dd>
                    </div>
                  ) : null}
                  {config.showBgmScore && selectedItem.bgmScore > 0 ? (
                    <div>
                      <dt>Bangumi</dt>
                      <dd>
                        {selectedItem.bgmScore.toFixed(1)}
                        {selectedItem.bgmRank > 0
                          ? ` (#${selectedItem.bgmRank})`
                          : ""}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>记录更新</dt>
                    <dd>{formatDateShort(selectedItem.bgmUpdatedAt)}</dd>
                  </div>
                </dl>

                {config.showComments && selectedItem.effectiveNote ? (
                  <div className="anime-modal-section">
                    <div className="anime-modal-section-label">
                      {selectedItem.customNote ? "博主批注" : "Bangumi 短评"}
                    </div>
                    <blockquote className="anime-modal-note">
                      {selectedItem.effectiveNote}
                    </blockquote>
                  </div>
                ) : null}

                {selectedItem.shortSummary ? (
                  <div className="anime-modal-section">
                    <div className="anime-modal-section-label">条目简介</div>
                    <p className="anime-modal-summary">
                      {selectedItem.shortSummary}
                    </p>
                  </div>
                ) : null}

                {selectedItem.userTags.length > 0 ||
                selectedItem.subjectTags.length > 0 ? (
                  <div className="anime-modal-section">
                    <div className="anime-modal-section-label">标签</div>
                    <div className="anime-card-tags">
                      {Array.from(
                        new Set([
                          ...selectedItem.userTags,
                          ...selectedItem.subjectTags,
                        ]),
                      ).map((tag) => (
                        <span key={tag} className="anime-tag-pill">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="anime-modal-actions">
                  <a
                    href={selectedItem.subjectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="anime-profile-link"
                  >
                    前往 Bangumi 条目页 ↗
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>,
            document.querySelector(".site-root") ?? document.body,
          )
        : null}
    </div>
  );
}
