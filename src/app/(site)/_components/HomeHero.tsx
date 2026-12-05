"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { HomeHeroConfig } from "@/server/modules/settings/contracts";

export interface HomeHeroProps {
  title: string;
  subtitle: string;
  author: string;
  hero: HomeHeroConfig;
  stats: {
    posts: number;
    notes: number;
    projects: number;
  };
}

function splitTags(raw: string): string[] {
  return raw
    .split(/[,，、/]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
}

export function HomeHero({
  title,
  subtitle,
  author,
  hero,
  stats,
}: HomeHeroProps) {
  const shellRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const compactRef = useRef<HTMLDivElement | null>(null);
  const rangeRef = useRef(0);
  const [collapsed, setCollapsed] = useState(false);

  const focusTags = useMemo(() => splitTags(hero.tags), [hero.tags]);
  const bioText = hero.bio.trim() || subtitle;
  const monogram = (author.trim() || title.trim() || "F").slice(0, 1);

  useEffect(() => {
    if (!hero.enabled) return;

    let rafId = 0;

    const measureAndSync = () => {
      const shell = shellRef.current;
      const stage = stageRef.current;
      const compact = compactRef.current;
      if (!shell || !stage || !compact) return;

      const headerEl = document.querySelector<HTMLElement>(".site-header");
      const headerHeight = headerEl
        ? Math.round(headerEl.getBoundingClientRect().height)
        : 66;
      shell.style.setProperty("--site-header-h", `${headerHeight}px`);

      const shellHeight = shell.offsetHeight;
      const compactHeight = compact.offsetHeight;
      const range = Math.max(1, shellHeight - compactHeight);
      rangeRef.current = range;

      const y = Math.max(0, Math.min(window.scrollY, range));
      const p = y / range;
      const stageHeight = Math.max(compactHeight, shellHeight - y);

      shell.style.setProperty("--hero-p", p.toFixed(4));
      stage.style.setProperty("--hero-stage-h", `${stageHeight}px`);

      const nextCollapsed = p > 0.52;
      setCollapsed((prev) => (prev === nextCollapsed ? prev : nextCollapsed));
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        measureAndSync();
      });
    };

    measureAndSync();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measureAndSync);

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => measureAndSync())
        : null;
    if (ro) {
      if (shellRef.current) ro.observe(shellRef.current);
      if (compactRef.current) ro.observe(compactRef.current);
      const headerEl = document.querySelector<HTMLElement>(".site-header");
      if (headerEl) ro.observe(headerEl);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measureAndSync);
      ro?.disconnect();
    };
  }, [hero.enabled]);

  if (!hero.enabled) {
    return (
      <section className="spread-intro">
        <h1 className="spread-title">{title}</h1>
        <p className="spread-colophon">{subtitle}</p>
      </section>
    );
  }

  function scrollToContent() {
    const target =
      rangeRef.current > 1 ? rangeRef.current : window.innerHeight * 0.75;
    window.scrollTo({
      top: Math.ceil(target),
      behavior: "smooth",
    });
  }

  return (
    <section
      ref={shellRef}
      className="home-hero-shell"
      data-collapsed={collapsed ? "true" : "false"}
      aria-label="个人书房封面"
    >
      <div ref={stageRef} className="home-hero-stage">
        {/* Expanded Fullscreen Personal Showcase */}
        <div className="home-hero-expanded" aria-hidden={collapsed}>
          <div className="home-hero-grid">
            <div className="home-hero-primary">
              <h1 className="home-hero-title">
                <span>{title}</span>
                <span className="home-hero-title-dot" aria-hidden="true" />
              </h1>

              {hero.role ? (
                <p className="home-hero-role">{hero.role}</p>
              ) : null}

              <p className="home-hero-bio">{bioText}</p>

              {focusTags.length > 0 ? (
                <p className="home-hero-tags" aria-label="关注方向">
                  {focusTags.join(" · ")}
                </p>
              ) : null}

              <div className="home-hero-actions">
                <button
                  type="button"
                  className="home-hero-enter-btn"
                  onClick={scrollToContent}
                >
                  <span>进入书房阅读</span>
                  <span aria-hidden="true">↓</span>
                </button>

                <nav className="home-hero-links" aria-label="快捷入口">
                  <Link href="/about" className="home-hero-link">
                    关于我 →
                  </Link>
                  <Link href="/projects" className="home-hero-link">
                    项目展示 →
                  </Link>
                  {hero.email ? (
                    <a href={`mailto:${hero.email}`} className="home-hero-link">
                      联系邮箱 ↗
                    </a>
                  ) : null}
                </nav>
              </div>
            </div>

            <aside className="home-hero-card-wrap" aria-label="个人信息名片">
              <div className="home-hero-card">
                <div className="home-hero-card-head">
                  <div className="home-hero-avatar-box">
                    {hero.avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={hero.avatar}
                        alt={author || title}
                        className="home-hero-avatar-img"
                      />
                    ) : (
                      <span className="home-hero-monogram" aria-hidden="true">
                        {monogram}
                      </span>
                    )}
                  </div>
                  <div className="home-hero-card-ident">
                    <div className="home-hero-card-name">{author || title}</div>
                    <div className="home-hero-card-sub">
                      {hero.role || "书房主理人"}
                    </div>
                  </div>
                </div>

                <dl className="home-hero-ledger">
                  {hero.location ? (
                    <div className="home-hero-ledger-row">
                      <dt>坐标</dt>
                      <dd>{hero.location}</dd>
                    </div>
                  ) : null}
                  {hero.status ? (
                    <div className="home-hero-ledger-row">
                      <dt>近况</dt>
                      <dd>{hero.status}</dd>
                    </div>
                  ) : null}
                  <div className="home-hero-ledger-row">
                    <dt>馆藏</dt>
                    <dd className="home-hero-ledger-nums">
                      {stats.posts} 篇长文 · {stats.notes} 篇花园
                      {stats.projects > 0 ? ` · ${stats.projects} 个项目` : ""}
                    </dd>
                  </div>
                </dl>
              </div>
            </aside>
          </div>
        </div>

        {/* Compact Collapsed Masthead (Matches exact .spread-intro layout) */}
        <div
          ref={compactRef}
          className="home-hero-compact"
          aria-hidden={!collapsed}
        >
          <div className="spread-title">{title}</div>
          <p className="spread-colophon">{subtitle}</p>
        </div>
      </div>
    </section>
  );
}
