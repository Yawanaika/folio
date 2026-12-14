"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ANIME_SORT_LABELS,
  ANIME_SORT_OPTIONS,
  ANIME_STATUS_LABELS,
  ANIME_VIEW_TAB_LABELS,
  type AnimeItemDto,
  type AnimePublicView,
  type AnimeSortOption,
  type AnimeViewTab,
} from "@/server/modules/anime/contracts";

const PAGE_SIZE = 24;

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

function formatDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function computeProgressPercent(epStatus: number, eps: number): number | null {
  if (eps <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((epStatus / eps) * 100)));
}

function formatEpisodeProgress(item: AnimeItemDto): string {
  if (item.eps > 0) {
    return `EP ${item.epStatus} / ${item.eps}`;
  }
  if (item.epStatus > 0) {
    return `EP ${item.epStatus}`;
  }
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
          {title.trim().slice(0, 1).toUpperCase() || "A"}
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

function resolveInitialTab(data: AnimePublicView): AnimeViewTab {
  const preferred = data.config.defaultTab;
  if (preferred === "dropped" && !data.config.showDroppedTab) {
    return "watching";
  }
  if (preferred !== "all") {
    const hasPreferred = data.items.some((item) => item.status === preferred);
    if (!hasPreferred && data.items.length > 0) {
      if (data.items.some((i) => i.status === "watching")) return "watching";
      if (data.items.some((i) => i.status === "watched")) return "watched";
      return "all";
    }
  }
  return preferred;
}

export function AnimeShowcaseClient({ data }: { data: AnimePublicView }) {
  const { config, profile, stats, items, configured, resolvedUsername, syncedAt } =
    data;

  const [activeTab, setActiveTab] = useState<AnimeViewTab>(() =>
    resolveInitialTab(data),
  );
  const [sortBy, setSortBy] = useState<AnimeSortOption>("updated");
  const [query, setQuery] = useState("");
  const [highRatedOnly, setHighRatedOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [selectedItem, setSelectedItem] = useState<AnimeItemDto | null>(null);

  useEffect(() => {
    if (!selectedItem) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setSelectedItem(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedItem]);

  const tabCounts = useMemo(() => {
    const counts: Record<AnimeViewTab, number> = {
      all: items.length,
      watching: 0,
      watched: 0,
      wish: 0,
      on_hold: 0,
      dropped: 0,
    };
    for (const item of items) {
      counts[item.status] += 1;
    }
    return counts;
  }, [items]);

  const availableTabs = useMemo<AnimeViewTab[]>(() => {
    const tabs: AnimeViewTab[] = ["watching", "watched", "wish", "on_hold"];
    if (config.showDroppedTab) {
      tabs.push("dropped");
    }
    tabs.push("all");
    return tabs;
  }, [config.showDroppedTab]);

  const pinnedItems = useMemo(
    () => items.filter((item) => item.pinned).slice(0, 6),
    [items],
  );

  const filteredItems = useMemo(() => {
    const kw = query.trim().toLowerCase();
    const list = items.filter((item) => {
      if (activeTab !== "all" && item.status !== activeTab) return false;
      if (highRatedOnly && item.userRate < 8) return false;
      if (kw) {
        const hay = [
          item.displayTitle,
          item.name,
          item.nameCn,
          item.badge,
          item.effectiveNote,
          ...item.userTags,
          ...item.subjectTags,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sortBy === "user_rate") {
        if (b.userRate !== a.userRate) return b.userRate - a.userRate;
        if (b.bgmScore !== a.bgmScore) return b.bgmScore - a.bgmScore;
      } else if (sortBy === "bgm_score") {
        if (b.bgmScore !== a.bgmScore) return b.bgmScore - a.bgmScore;
      } else if (sortBy === "air_year") {
        const ay = a.airYear ?? 0;
        const by = b.airYear ?? 0;
        if (by !== ay) return by - ay;
      }
      return Date.parse(b.bgmUpdatedAt) - Date.parse(a.bgmUpdatedAt);
    });
  }, [items, activeTab, highRatedOnly, query, sortBy]);

  const visibleItems = filteredItems.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);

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

          {config.showStats ? (
            <dl className="anime-stats-grid">
              <div className="anime-stat-cell">
                <dt>在看</dt>
                <dd>{stats.watching}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>看过</dt>
                <dd>{stats.watched}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>想看</dt>
                <dd>{stats.wish}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>总收录</dt>
                <dd>{stats.total}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>累计话数</dt>
                <dd>{stats.totalEpisodesWatched.toLocaleString("zh-CN")}</dd>
              </div>
              <div className="anime-stat-cell">
                <dt>个人均分</dt>
                <dd>
                  {stats.averageUserRate > 0
                    ? stats.averageUserRate.toFixed(1)
                    : "—"}
                </dd>
              </div>
            </dl>
          ) : null}
        </section>
      )}

      {/* Pinned Favorites Spotlight */}
      {pinnedItems.length > 0 && !query.trim() && !highRatedOnly ? (
        <section className="anime-spotlight" aria-label="博主精选番剧">
          <div className="anime-section-head">
            <h2 className="anime-section-title">精选推荐</h2>
            <span className="anime-section-kicker">CURATED PICKS</span>
          </div>
          <div className="anime-spotlight-grid">
            {pinnedItems.map((item) => {
              const progressText = formatEpisodeProgress(item);
              const pct = computeProgressPercent(item.epStatus, item.eps);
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
                      <span>{ANIME_STATUS_LABELS[item.status]}</span>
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
          aria-label="按观看状态筛选番剧"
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
                <span>{ANIME_VIEW_TAB_LABELS[tab]}</span>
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
            placeholder="搜索番名、原名或标签…"
            className="anime-search-input"
            aria-label="搜索番剧"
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
                {ANIME_SORT_LABELS[opt]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Poster Grid */}
      {visibleItems.length === 0 ? (
        <section className="anime-empty-card">
          <p className="anime-empty-title">
            {items.length === 0
              ? "尚未同步到公开动画记录"
              : "当前筛选条件下没有匹配的番剧"}
          </p>
          <p className="anime-empty-desc">
            {items.length === 0
              ? "请确认 Bangumi 用户名正确，或在管理后台手动执行一次同步。"
              : "尝试切换观看状态分组或清空搜索条件。"}
          </p>
        </section>
      ) : (
        <>
          <div className="anime-grid">
            {visibleItems.map((item) => {
              const showProgress =
                item.status === "watching" || item.status === "on_hold";
              const progressText = formatEpisodeProgress(item);
              const pct = computeProgressPercent(item.epStatus, item.eps);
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
                          {item.badge || ANIME_STATUS_LABELS[item.status]}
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
                        {!showProgress && item.eps > 0 ? (
                          <span>{item.eps} 话</span>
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
                加载更多番剧（剩余 {remainingCount} 部）
              </button>
            </div>
          ) : null}
        </>
      )}

      {/* Detail Modal */}
      {selectedItem ? (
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
                    {ANIME_STATUS_LABELS[selectedItem.status]}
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
                      <dt>首播</dt>
                      <dd>{selectedItem.airDate}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>进度</dt>
                    <dd>
                      {formatEpisodeProgress(selectedItem) ||
                        (selectedItem.eps > 0 ? `共 ${selectedItem.eps} 话` : "—")}
                    </dd>
                  </div>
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
        </div>
      ) : null}
    </div>
  );
}
