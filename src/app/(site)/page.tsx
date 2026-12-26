import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import {
  buildActivityHeatmap,
  getActivityHeatmapStartDate,
} from "@/lib/activity-heatmap";
import { isVideoMedia, stripVideoHintHash } from "@/lib/media-type";
import { getServerContentAccessContext } from "@/server/auth/content-unlock";
import { getAlbumsService } from "@/server/modules/albums";
import { getGamesService } from "@/server/modules/games";
import {
  PLATFORM_GAME_STATUS_LABELS,
  type GamesPublicView,
} from "@/server/modules/games/contracts";
import { getMemosService } from "@/server/modules/memos";
import { getMusicService } from "@/server/modules/music";
import { getNowService } from "@/server/modules/now";
import type { NowPageConfig } from "@/server/modules/now/contracts";
import { getPostsService } from "@/server/modules/posts";
import { getProjectsService } from "@/server/modules/projects";
import {
  buildPageMetadata,
  getSettingsService,
} from "@/server/modules/settings";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { HomeHero } from "./_components/HomeHero";
import { RandomWanderCard } from "./_components/RandomWanderCard";
import { StudyActivityHeatmap } from "./_components/StudyActivityHeatmap";
import {
  formatEditorialDate,
  isExternalHref,
  postHref,
} from "./_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({ path: "/" });
}

interface NowHighlightItem {
  id: string;
  sectionLabel: string;
  title: string;
  status: string;
  url: string;
}

interface NowSpotlight {
  status: string;
  updatedLabel: string;
  items: NowHighlightItem[];
}

function pickNowSpotlight(now: NowPageConfig): NowSpotlight | null {
  const items: NowHighlightItem[] = [];
  const usedIds = new Set<string>();

  // First pass: pick 1 leading item per non-empty section for breadth
  for (const section of now.sections) {
    const first = section.items[0];
    if (!first) continue;
    const key = `${section.id}:${first.id}`;
    usedIds.add(key);
    items.push({
      id: key,
      sectionLabel: section.label,
      title: first.title,
      status: first.status,
      url: first.url,
    });
    if (items.length >= 2) break;
  }

  // Second pass: if only 1 section had items, fill up to 2 total
  if (items.length < 2) {
    for (const section of now.sections) {
      for (const entry of section.items) {
        const key = `${section.id}:${entry.id}`;
        if (usedIds.has(key)) continue;
        usedIds.add(key);
        items.push({
          id: key,
          sectionLabel: section.label,
          title: entry.title,
          status: entry.status,
          url: entry.url,
        });
        if (items.length >= 2) break;
      }
      if (items.length >= 2) break;
    }
  }

  const statusText = now.status.trim();
  if (!statusText && items.length === 0) return null;

  return {
    status: statusText,
    updatedLabel: now.updatedAt ? formatEditorialDate(now.updatedAt) : "",
    items,
  };
}

interface SpotlightGame {
  title: string;
  coverUrl: string;
  platform: string;
  metric: string;
  subMetric: string;
}

function formatMinutesLabel(minutes: number): string {
  if (minutes <= 0) return "";
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = minutes / 60;
  return hours >= 100 ? `${Math.round(hours)} 小时` : `${hours.toFixed(1)} 小时`;
}

function pickSpotlightGame(view: GamesPublicView): SpotlightGame | null {
  const steamGames = view.steam?.recentGames ?? [];
  const activeSteam = [...steamGames]
    .filter((g) => g.playtime2WeeksMinutes > 0)
    .sort((a, b) => b.playtime2WeeksMinutes - a.playtime2WeeksMinutes)[0];

  if (activeSteam) {
    return {
      title: activeSteam.name,
      coverUrl: activeSteam.headerUrl || activeSteam.fallbackHeaderUrl,
      platform: "Steam",
      metric: `近两周 ${formatMinutesLabel(activeSteam.playtime2WeeksMinutes)}`,
      subMetric:
        activeSteam.playtimeForeverMinutes > 0
          ? `累计 ${formatMinutesLabel(activeSteam.playtimeForeverMinutes)}`
          : "",
    };
  }

  const customGames = view.config.games;
  const preferredCustom =
    customGames.find((g) => g.pinned && (g.status === "playing" || g.status === "daily")) ??
    customGames.find((g) => g.status === "playing") ??
    customGames.find((g) => g.status === "daily") ??
    customGames.find((g) => g.pinned) ??
    customGames[0];

  if (preferredCustom) {
    return {
      title: preferredCustom.title,
      coverUrl: preferredCustom.coverUrl,
      platform: preferredCustom.platformLabel || "藏馆",
      metric:
        PLATFORM_GAME_STATUS_LABELS[preferredCustom.status] ?? "近期游玩",
      subMetric:
        preferredCustom.hoursPlayed.trim() || preferredCustom.progress.trim(),
    };
  }

  const fallbackSteam = steamGames[0];
  if (fallbackSteam) {
    return {
      title: fallbackSteam.name,
      coverUrl: fallbackSteam.headerUrl || fallbackSteam.fallbackHeaderUrl,
      platform: "Steam",
      metric:
        fallbackSteam.playtimeForeverMinutes > 0
          ? `累计 ${formatMinutesLabel(fallbackSteam.playtimeForeverMinutes)}`
          : "近期库藏",
      subMetric: "",
    };
  }

  return null;
}

export default async function HomePage() {
  const settings = getSettingsService().getPublic();
  const postsService = getPostsService();
  const memosService = getMemosService();
  const taxonomyService = getTaxonomyService();

  const recentPostsRes = postsService.listPublic({
    page: 1,
    size: 9,
  });
  const recentMemosRes = memosService.listPublic({
    page: 1,
    size: 5,
    includeTags: false,
  });
  const accessCtx = await getServerContentAccessContext();
  const recentPosts = recentPostsRes.items;
  const recentMemos = memosService
    .maskLockedItems(recentMemosRes.items, accessCtx)
    .filter((m) => !m.locked);
  const projectCount = getProjectsService().countPublic();
  const categories = taxonomyService
    .listCategories()
    .filter((c) => c.postCount > 0);
  const tags = taxonomyService
    .listTags()
    .filter((t) => t.postCount > 0)
    .slice(0, 18);

  // Study widgets data (all pure local SQLite reads, zero outbound HTTP)
  const nowSpotlight = pickNowSpotlight(getNowService().get());

  const heatmapWeeks = 18;
  const heatmapStart = getActivityHeatmapStartDate(heatmapWeeks);
  const heatmapData = buildActivityHeatmap({
    postDates: postsService.listPublicActivityTimestamps(heatmapStart),
    memoDates: memosService.listPublicActivityTimestamps(heatmapStart),
    weeks: heatmapWeeks,
  });

  const recentPhotos = getAlbumsService().listPublicPhotos(undefined, 3);
  const gamesView = await getGamesService().getPublicView({ allowSync: false });
  const spotlightGame = pickSpotlightGame(gamesView);
  const musicAvailability = getMusicService().getPublicMusicAvailability();

  const [leadPost, ...restPosts] = recentPosts;
  const duoPosts = restPosts.length >= 2 ? restPosts.slice(0, 2) : [];
  const listPosts = restPosts.length >= 2 ? restPosts.slice(2) : restPosts;
  const listStartIndex = duoPosts.length + 2;
  const latestUpdate = leadPost
    ? {
        title: leadPost.title,
        href: postHref(leadPost.kind, leadPost.slug),
        date: formatEditorialDate(
          leadPost.publishedAt ?? leadPost.updatedAt,
        )
          .slice(0, 7)
          .replace(".", "-"),
      }
    : null;

  return (
    <div className="sheet-enter">
      <HomeHero
        title={settings.title}
        subtitle={settings.subtitle}
        author={settings.author}
        hero={settings.hero}
        stats={{
          posts: recentPostsRes.total,
          memos: recentMemosRes.total,
          projects: projectCount,
        }}
        latestUpdate={latestUpdate}
        music={musicAvailability}
      />

      <div className="spread-grid">
        {/* Main Column: Lead Story + Recent Essays + Contact Sheet */}
        <div>
          <h2 className="section-heading">
            <span>最新文章</span>
            <Link href="/posts" className="section-more">
              全部文章 →
            </Link>
          </h2>

          {!leadPost ? (
            <div className="empty-sheet">
              <p style={{ margin: "0 0 8px" }}>书桌尚空，还未发布第一篇文章。</p>
            </div>
          ) : (
            <>
              <article className="lead-story">
                {leadPost.cover ? (
                  <Link
                    href={postHref(leadPost.kind, leadPost.slug)}
                    className="lead-cover-wrap"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={leadPost.cover}
                      alt={leadPost.title}
                      className="lead-cover"
                      fetchPriority="high"
                      decoding="async"
                    />
                  </Link>
                ) : null}

                <div className="lead-kicker" aria-hidden="true">
                  <span className="lead-kicker-num">01</span>
                  <span className="page-kicker-sep">/</span>
                  <span>COVER STORY · 封面文章</span>
                </div>

                <h3 className="lead-title">
                  <Link href={postHref(leadPost.kind, leadPost.slug)}>
                    {leadPost.title}
                  </Link>
                </h3>
                {leadPost.summary ? (
                  <p className="lead-summary">{leadPost.summary}</p>
                ) : null}
                <div className="meta-line">
                  <time dateTime={leadPost.publishedAt ?? leadPost.createdAt}>
                    {formatEditorialDate(
                      leadPost.publishedAt ?? leadPost.createdAt,
                    )}
                  </time>
                  {leadPost.category ? (
                    <>
                      <span className="meta-sep">/</span>
                      <Link
                        href={`/categories/${encodeURIComponent(leadPost.category.slug)}`}
                      >
                        {leadPost.category.name}
                      </Link>
                    </>
                  ) : null}
                  {leadPost.readingTime > 0 ? (
                    <>
                      <span className="meta-sep">/</span>
                      <span>约 {leadPost.readingTime} 分钟</span>
                    </>
                  ) : null}
                </div>
              </article>

              {duoPosts.length > 0 ? (
                <div className="editorial-duo" aria-label="近期精选">
                  {duoPosts.map((item, idx) => (
                    <article
                      key={item.id}
                      className="editorial-pick stagger-item"
                      style={{ "--stagger-i": idx } as CSSProperties}
                    >
                      {item.cover ? (
                        <Link
                          href={postHref(item.kind, item.slug)}
                          className="editorial-pick-cover-wrap"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={item.cover}
                            alt={item.title}
                            className="editorial-pick-cover"
                            loading="lazy"
                            decoding="async"
                          />
                        </Link>
                      ) : null}
                      <div className="editorial-pick-head">
                        <span className="editorial-pick-num" aria-hidden="true">
                          {String(idx + 2).padStart(2, "0")}
                        </span>
                        <time
                          className="editorial-pick-date"
                          dateTime={item.publishedAt ?? item.createdAt}
                        >
                          {formatEditorialDate(
                            item.publishedAt ?? item.createdAt,
                          )}
                        </time>
                      </div>
                      <h3 className="editorial-pick-title">
                        <Link href={postHref(item.kind, item.slug)}>
                          {item.title}
                        </Link>
                      </h3>
                      {item.summary ? (
                        <p className="editorial-pick-summary">{item.summary}</p>
                      ) : null}
                      <div className="meta-line">
                        {item.category ? (
                          <Link
                            href={`/categories/${encodeURIComponent(item.category.slug)}`}
                          >
                            {item.category.name}
                          </Link>
                        ) : null}
                        {item.category && item.readingTime > 0 ? (
                          <span className="meta-sep">/</span>
                        ) : null}
                        {item.readingTime > 0 ? (
                          <span>约 {item.readingTime} 分钟</span>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              ) : null}

              {listPosts.length > 0 ? (
                <ul className="entry-list">
                  {listPosts.map((item, idx) => (
                    <li
                      key={item.id}
                      className="entry-item entry-item-numbered stagger-item"
                      style={{ "--stagger-i": idx + 2 } as CSSProperties}
                    >
                      <span className="entry-num" aria-hidden="true">
                        {String(listStartIndex + idx).padStart(2, "0")}
                      </span>
                      <div>
                        <h3 className="entry-title">
                          <Link href={postHref(item.kind, item.slug)}>
                            {item.title}
                          </Link>
                        </h3>
                        {item.summary ? (
                          <p className="entry-summary">{item.summary}</p>
                        ) : null}
                        <div className="meta-line">
                          {item.category ? (
                            <Link
                              href={`/categories/${encodeURIComponent(item.category.slug)}`}
                            >
                              {item.category.name}
                            </Link>
                          ) : null}
                          {item.category && item.readingTime > 0 ? (
                            <span className="meta-sep">/</span>
                          ) : null}
                          {item.readingTime > 0 ? (
                            <span>约 {item.readingTime} 分钟</span>
                          ) : null}
                        </div>
                      </div>
                      <time
                        className="entry-date"
                        dateTime={item.publishedAt ?? item.createdAt}
                      >
                        {formatEditorialDate(item.publishedAt ?? item.createdAt)}
                      </time>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}

          {recentPhotos.length > 0 ? (
            <section className="home-contact-sheet" aria-label="最近快门胶片条">
              <h2 className="section-heading">
                <span>最近快门</span>
                <Link href="/photos" className="section-more">
                  全部照片 →
                </Link>
              </h2>
              <div className="home-film-strip">
                {recentPhotos.map((photo, idx) => {
                  const href = photo.albumSlug
                    ? `/photos?album=${encodeURIComponent(photo.albumSlug)}`
                    : "/photos";
                  const meta =
                    photo.location ||
                    photo.camera ||
                    photo.albumTitle ||
                    formatEditorialDate(photo.takenAt || photo.createdAt);
                  return (
                    <Link
                      key={photo.id}
                      href={href}
                      className="home-film-frame stagger-item"
                      style={{ "--stagger-i": idx } as CSSProperties}
                    >
                      <span className="home-film-media">
                        {isVideoMedia(photo) ? (
                          <video
                            src={stripVideoHintHash(photo.url)}
                            className="home-film-img"
                            muted
                            playsInline
                            preload="metadata"
                          />
                        ) : (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={photo.url}
                              alt={photo.title || photo.caption || "书房摄影记录"}
                              className="home-film-img"
                              loading="lazy"
                              decoding="async"
                            />
                          </>
                        )}
                      </span>
                      <span className="home-film-meta">
                        <span className="home-film-index" aria-hidden="true">
                          NO.{String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="home-film-caption">
                          {photo.title || photo.caption || meta || "无题光影"}
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>

        {/* Right Sidebar: Now + Memos + Heatmap + Game + Index + Wander */}
        <aside className="spread-sidebar">
          {nowSpotlight ? (
            <section className="now-widget" aria-label="此刻近况">
              <h2 className="section-heading">
                <span>此刻</span>
                <Link href="/now" className="section-more">
                  查看此刻 →
                </Link>
              </h2>
              <div className="now-slip">
                {nowSpotlight.status ? (
                  <p className="now-slip-status">
                    <span className="now-slip-pulse" aria-hidden="true" />
                    <span>{nowSpotlight.status}</span>
                  </p>
                ) : null}
                {nowSpotlight.items.length > 0 ? (
                  <ul className="now-slip-list">
                    {nowSpotlight.items.map((item) => {
                      const isExternal = isExternalHref(item.url);
                      return (
                        <li key={item.id} className="now-slip-item">
                          <span className="now-slip-tag">
                            {item.sectionLabel}
                          </span>
                          {item.url ? (
                            isExternal ? (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="now-slip-link"
                              >
                                {item.title}
                                <span aria-hidden="true"> ↗</span>
                              </a>
                            ) : (
                              <Link href={item.url} className="now-slip-link">
                                {item.title}
                              </Link>
                            )
                          ) : (
                            <Link href="/now" className="now-slip-link">
                              {item.title}
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {nowSpotlight.updatedLabel ? (
                  <div className="now-slip-foot">
                    <span>更新于 {nowSpotlight.updatedLabel}</span>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          <section>
            <h2 className="section-heading">
              <span>最新动态</span>
              <Link href="/memos" className="section-more">
                全部动态 →
              </Link>
            </h2>

            {recentMemos.length === 0 ? (
              <p className="spread-colophon">
                这里用来记录不成篇的灵感切片、生活近况与技术备忘。
              </p>
            ) : (
              <ul className="garden-list">
                {recentMemos.map((memo) => (
                  <li key={memo.id} className="garden-item">
                    <Link href="/memos" className="memo-sidebar-link">
                      <p className="memo-sidebar-excerpt">
                        {memo.isPinned ? (
                          <span className="memo-sidebar-pin">置顶</span>
                        ) : null}
                        {memo.content}
                      </p>
                    </Link>
                    <div className="meta-line">
                      <time dateTime={memo.createdAt}>
                        {formatEditorialDate(memo.createdAt)}
                      </time>
                      {memo.mood ? (
                        <>
                          <span className="meta-sep">/</span>
                          <span>{memo.mood}</span>
                        </>
                      ) : null}
                      {memo.images.length > 0 ? (
                        <>
                          <span className="meta-sep">/</span>
                          <span>{memo.images.length} 张图</span>
                        </>
                      ) : null}
                      {memo.tagList.length > 0 ? (
                        <>
                          <span className="meta-sep">/</span>
                          <span>
                            {memo.tagList
                              .slice(0, 2)
                              .map((t) => `#${t}`)
                              .join(" ")}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <StudyActivityHeatmap data={heatmapData} />

          {spotlightGame ? (
            <section className="home-game-widget" aria-label="最近在玩">
              <h2 className="section-heading">
                <span>最近在玩</span>
                <Link href="/games" className="section-more">
                  游戏馆 →
                </Link>
              </h2>
              <Link href="/games" className="home-game-card">
                <span className="home-game-thumb">
                  {spotlightGame.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={spotlightGame.coverUrl}
                      alt={spotlightGame.title}
                      className="home-game-img"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <span className="home-game-monogram" aria-hidden="true">
                      {spotlightGame.title.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </span>
                <span className="home-game-body">
                  <span className="home-game-title">{spotlightGame.title}</span>
                  <span className="home-game-meta">
                    <span className="home-game-platform">
                      {spotlightGame.platform}
                    </span>
                    <span className="meta-sep">/</span>
                    <span>{spotlightGame.metric}</span>
                  </span>
                  {spotlightGame.subMetric ? (
                    <span className="home-game-sub">
                      {spotlightGame.subMetric}
                    </span>
                  ) : null}
                </span>
              </Link>
            </section>
          ) : null}

          {categories.length > 0 ? (
            <section>
              <h2 className="section-heading">
                <span>分类索引</span>
              </h2>
              <ul className="index-list">
                {categories.map((cat) => (
                  <li key={cat.id} className="index-row">
                    <Link href={`/categories/${encodeURIComponent(cat.slug)}`}>
                      {cat.name}
                    </Link>
                    <span className="index-count">{cat.postCount}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {tags.length > 0 ? (
            <section>
              <h2 className="section-heading">
                <span>主题标签</span>
              </h2>
              <div className="tag-flow">
                {tags.map((t) => (
                  <Link key={t.id} href={`/tags/${encodeURIComponent(t.slug)}`}>
                    #{t.name}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          <RandomWanderCard />
        </aside>
      </div>
    </div>
  );
}
