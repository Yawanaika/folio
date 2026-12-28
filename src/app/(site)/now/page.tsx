import Link from "next/link";
import type { Metadata } from "next";
import { getRequestNowConfig } from "@/server/loaders";
import { renderMarkdownCached } from "@/server/markdown";
import { getAnimeService } from "@/server/modules/anime";
import { getBooksService } from "@/server/modules/books";
import { getGamesService } from "@/server/modules/games";
import {
  buildPageMetadata,
  loadSafePublicSettings,
} from "@/server/modules/settings";
import { formatEditorialDate } from "../_components/format";
import { ProseBlurEnhancer } from "../_components/ProseBlurEnhancer";
import { NowAnimeWatchingSection } from "./NowAnimeWatchingSection";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const nowData = getRequestNowConfig();
  return buildPageMetadata({
    title: nowData.title || "此刻 · Now",
    description:
      nowData.subtitle || "记录最近在忙什么、在学什么、在读什么与在玩什么。",
    path: "/now",
  });
}

export default async function NowPage() {
  const nowData = getRequestNowConfig();
  const watchingAnime = getAnimeService().getNowWatchingSnippet({
    allowSync: true,
  });
  const readingBooks = getBooksService().listReadingForNow(4);
  const playingGames = getGamesService().getNowPlayingSnippet(4);
  const settings = loadSafePublicSettings();
  const html = nowData.markdown.trim()
    ? await renderMarkdownCached(
        `now:${nowData.updatedAt}`,
        nowData.markdown,
      )
    : "";
  const nonEmptySections = nowData.sections.filter((s) => s.items.length > 0);
  const locationText = nowData.location.trim() || settings.hero.location.trim();
  const statusText = nowData.status.trim() || settings.hero.status.trim();

  return (
    <article id="folio-now-page" className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">07</span>
          <span className="page-kicker-sep">/</span>
          <span>LIVING INDEX</span>
        </div>
        <div className="now-head-meta">
          <span className="now-live-pill">
            <span className="now-live-dot" aria-hidden="true" />
            <span>NOW</span>
          </span>
          {nowData.updatedAt ? (
            <span className="meta-line">
              最近更新于 {formatEditorialDate(nowData.updatedAt)}
            </span>
          ) : null}
          {locationText ? (
            <span className="meta-line">
              <span className="meta-sep">/</span>
              <span>坐标：{locationText}</span>
            </span>
          ) : null}
        </div>
        <h1 className="page-title">{nowData.title}</h1>
        <p className="page-desc">{nowData.subtitle}</p>
        {statusText ? (
          <div className="now-status-banner">
            <span className="now-status-label">当下状态</span>
            <span className="now-status-text">{statusText}</span>
          </div>
        ) : null}
      </header>

      {nonEmptySections.length > 0 ? (
        <div className="now-sections-grid">
          {nonEmptySections.map((section) => (
            <section key={section.id} className="now-section-card">
              <header className="now-section-head">
                <h2 className="now-section-title">{section.label}</h2>
                {section.subtitle ? (
                  <span className="now-section-sub">{section.subtitle}</span>
                ) : null}
              </header>
              <ul className="now-entry-list">
                {section.items.map((entry) => (
                  <li key={entry.id} className="now-entry-item">
                    <div className="now-entry-head">
                      <span className="now-entry-title">
                        {entry.url ? (
                          <a
                            href={entry.url}
                            target={
                              entry.url.startsWith("http") ? "_blank" : undefined
                            }
                            rel={
                              entry.url.startsWith("http")
                                ? "noopener noreferrer"
                                : undefined
                            }
                          >
                            {entry.title} ↗
                          </a>
                        ) : (
                          entry.title
                        )}
                      </span>
                      {entry.status ? (
                        <span className="now-entry-status">{entry.status}</span>
                      ) : null}
                    </div>
                    {entry.note ? (
                      <p className="now-entry-note">{entry.note}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}

      {readingBooks.length > 0 ? (
        <section className="now-books-section" aria-label="近期在读">
          <div className="section-heading">
            <span>案头在读</span>
            <Link href="/books" className="section-more">
              全部书单 →
            </Link>
          </div>
          <div className="now-books-grid">
            {readingBooks.map((item) => (
              <div key={item.id} className="now-book-pill">
                <div className="now-book-title">
                  {item.noteHref ? (
                    <Link href={item.noteHref}>{item.title}</Link>
                  ) : (
                    item.title
                  )}
                </div>
                <div className="now-book-sub">
                  {[item.author, item.progress].filter(Boolean).join(" · ") ||
                    "正在阅读"}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <NowAnimeWatchingSection snippet={watchingAnime} />

      {playingGames.items.length > 0 ? (
        <section className="now-books-section now-games-section" aria-label="近期在玩">
          <div className="section-heading">
            <span>近期在玩</span>
            <Link href="/games" className="section-more">
              全部游戏档案 →
            </Link>
          </div>
          <div className="now-books-grid">
            {playingGames.items.map((item) => (
              <div key={item.id} className="now-book-pill now-game-pill">
                <div className="now-book-title">
                  {item.url && item.url.startsWith("http") ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {item.title} ↗
                    </a>
                  ) : (
                    <Link href={item.url || "/games"}>{item.title}</Link>
                  )}
                </div>
                <div className="now-book-sub">
                  {[item.platformLabel, item.statusLabel, item.hoursText]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                {item.note ? (
                  <p className="now-entry-note" style={{ marginTop: 6 }}>
                    {item.note}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {html ? (
        <section className="now-markdown-section">
          <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
          <ProseBlurEnhancer containerId="folio-now-page" />
        </section>
      ) : null}

      <footer className="now-colophon">
        这是一张{" "}
        <a
          href="https://nownownow.com/about"
          target="_blank"
          rel="noopener noreferrer"
        >
          /now 页面
        </a>
        —— 不同于静态的「关于」，它记录着我此刻正在专注、学习与享受的事情，随生活节奏不定期更新。
      </footer>
    </article>
  );
}
