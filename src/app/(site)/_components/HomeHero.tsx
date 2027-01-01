"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { HeroSignatureSvg } from "@/components/HeroSignatureSvg";
import { getSignatureAspectRatio } from "@/components/signature-engine";
import { HERO_SOCIAL_META, SocialIconSvg } from "@/components/SocialIconSvg";
import type {
  HeroSocialItem,
  HomeHeroConfig,
} from "@/server/modules/settings/contracts";
import { copyTextToClipboard } from "@/lib/clipboard";
import { useOptionalMusicPlayer } from "./MusicPlayerContext";

export interface HomeHeroProps {
  title: string;
  subtitle: string;
  author: string;
  hero: HomeHeroConfig;
  stats: {
    posts: number;
    memos: number;
    projects: number;
  };
  latestUpdate?: {
    title: string;
    href: string;
    date: string;
  } | null;
  music?: {
    available: boolean;
    playlistTitle: string;
  };
}

const emptySubscribe = () => () => {};

function getEditionBannerText(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const hour = now.getHours();
  const mood =
    hour >= 5 && hour < 11
      ? "晨光初读"
      : hour >= 11 && hour < 14
        ? "午间小憩"
        : hour >= 14 && hour < 18
          ? "午后书房"
          : hour >= 18 && hour < 22
            ? "暮色纸页"
            : "深夜灯火";
  return `VOL. ${year} · NO. ${month} · ${mood}`;
}

function getServerEditionBannerText(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  return `VOL. ${year} · NO. ${month} · DIGITAL STUDY`;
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
  latestUpdate,
  music,
}: HomeHeroProps) {
  const musicPlayer = useOptionalMusicPlayer();
  const shellRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const compactRef = useRef<HTMLDivElement | null>(null);
  const rangeRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const qrCopyTimerRef = useRef<number | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [qrModal, setQrModal] = useState<HeroSocialItem | null>(null);
  const [copiedQrNote, setCopiedQrNote] = useState(false);
  const [copiedSocialId, setCopiedSocialId] = useState<string | null>(null);
  const [sigReplayKey, setSigReplayKey] = useState(0);
  const editionLine = useSyncExternalStore(
    emptySubscribe,
    getEditionBannerText,
    getServerEditionBannerText,
  );

  const focusTags = useMemo(() => splitTags(hero.tags), [hero.tags]);
  const bioText = hero.bio.trim() || subtitle;
  const monogram = (author.trim() || title.trim() || "F").slice(0, 1);
  const sigAspectRatio = useMemo(
    () => getSignatureAspectRatio(title, hero.signature),
    [title, hero.signature],
  );
  const lastSyncRef = useRef<{
    y: number;
    shellHeight: number;
    compactHeight: number;
    headerHeight: number;
  } | null>(null);

  const visibleSocials = useMemo(
    () =>
      (hero.socials ?? []).filter((item) => {
        if (!item.enabled) return false;
        if (item.platform === "wechat") {
          return Boolean(item.qrImage.trim() || item.qrNote.trim());
        }
        return Boolean(item.url.trim());
      }),
    [hero.socials],
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (qrCopyTimerRef.current) window.clearTimeout(qrCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!qrModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setQrModal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [qrModal]);

  async function onCopyQrNote(text: string) {
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedQrNote(true);
    if (qrCopyTimerRef.current) window.clearTimeout(qrCopyTimerRef.current);
    qrCopyTimerRef.current = window.setTimeout(() => {
      setCopiedQrNote(false);
      qrCopyTimerRef.current = null;
    }, 1800);
  }

  async function onCopySocialValue(item: HeroSocialItem) {
    const raw = item.url.trim();
    const copyValue =
      item.platform === "email"
        ? raw.replace(/^mailto:/i, "").trim()
        : raw.startsWith("/")
          ? `${window.location.origin}${raw}`
          : raw;
    if (!copyValue) return;
    const ok = await copyTextToClipboard(copyValue);
    if (!ok) return;
    setCopiedSocialId(item.id);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedSocialId(null);
      copyTimerRef.current = null;
    }, 1800);
  }

  useEffect(() => {
    if (!hero.enabled) return;

    let scrollRafId = 0;
    let resizeRafId = 0;

    // Cache layout metrics in a closure updated ONLY on mount / ResizeObserver / rAF resize,
    // so scroll frames read ONLY `window.scrollY` with zero synchronous reflows.
    let cachedHeaderHeight = 66;
    let cachedShellHeight = 0;
    let cachedCompactHeight = 0;
    let cachedRange = 1;
    let cachedEffectiveRange = 1;
    let lastWrittenHeaderHeight = -1;

    const syncScroll = () => {
      const shell = shellRef.current;
      const stage = stageRef.current;
      if (!shell || !stage || cachedShellHeight <= 0) return;

      const y = Math.max(0, Math.min(window.scrollY, cachedRange));
      const prev = lastSyncRef.current;
      if (
        prev &&
        prev.y === y &&
        prev.shellHeight === cachedShellHeight &&
        prev.compactHeight === cachedCompactHeight &&
        prev.headerHeight === cachedHeaderHeight
      ) {
        return;
      }
      lastSyncRef.current = {
        y,
        shellHeight: cachedShellHeight,
        compactHeight: cachedCompactHeight,
        headerHeight: cachedHeaderHeight,
      };

      const p = Math.min(1, y / cachedEffectiveRange);
      const stageHeight = Math.max(
        cachedCompactHeight,
        cachedShellHeight - Math.round(p * cachedRange),
      );

      shell.style.setProperty("--hero-p", p.toFixed(4));
      stage.style.setProperty("--hero-stage-h", `${stageHeight}px`);

      const nextCollapsed = p > 0.52;
      setCollapsed((prevCollapsed) =>
        prevCollapsed === nextCollapsed ? prevCollapsed : nextCollapsed,
      );
    };

    const headerEl = document.querySelector<HTMLElement>(".site-header");

    const measureLayout = () => {
      const shell = shellRef.current;
      const compact = compactRef.current;
      if (!shell || !compact) return;

      // Batch all layout reads before any style writes to avoid forced reflows.
      const headerHeight = headerEl
        ? Math.round(headerEl.getBoundingClientRect().height)
        : 66;
      const shellHeight = shell.offsetHeight;
      const compactHeight = compact.offsetHeight;
      const docScrollHeight = document.documentElement.scrollHeight;
      const winHeight = window.innerHeight;

      cachedHeaderHeight = headerHeight;
      cachedShellHeight = shellHeight;
      cachedCompactHeight = compactHeight;
      cachedRange = Math.max(1, shellHeight - compactHeight);
      const maxScroll = Math.max(1, docScrollHeight - winHeight);
      cachedEffectiveRange = Math.max(1, Math.min(cachedRange, maxScroll));
      rangeRef.current = cachedEffectiveRange;

      if (lastWrittenHeaderHeight !== headerHeight) {
        lastWrittenHeaderHeight = headerHeight;
        shell.style.setProperty("--site-header-h", `${headerHeight}px`);
      }

      syncScroll();
    };

    const onScroll = () => {
      if (scrollRafId) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = 0;
        syncScroll();
      });
    };

    const onResize = () => {
      if (resizeRafId) return;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = 0;
        measureLayout();
      });
    };

    measureLayout();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(onResize)
        : null;
    if (ro) {
      if (shellRef.current) ro.observe(shellRef.current);
      if (compactRef.current) ro.observe(compactRef.current);
      if (headerEl) ro.observe(headerEl);
    }

    return () => {
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      if (resizeRafId) window.cancelAnimationFrame(resizeRafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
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
    <>
      <section
        ref={shellRef}
        className="home-hero-shell"
        data-collapsed={collapsed ? "true" : "false"}
        aria-label="个人书房封面"
      >
        <div ref={stageRef} className="home-hero-stage">
          <div className="home-hero-grid-bg" aria-hidden="true" />
          {/* Expanded Fullscreen Personal Showcase */}
          <div
            className="home-hero-expanded"
            aria-hidden={collapsed}
            inert={collapsed}
          >
            <div className="home-hero-grid">
              <div className="home-hero-primary">
                <div className="home-hero-edition" aria-hidden="true">
                  <span className="home-hero-edition-dot" />
                  <span>{editionLine}</span>
                </div>
                {hero.signature.enabled ? (
                  <h1
                    className="home-hero-title home-hero-title-signature"
                    aria-label={title}
                    style={
                      {
                        "--hero-sig-scale": hero.signature.heightScale,
                        "--hero-sig-aspect": sigAspectRatio.toFixed(4),
                      } as CSSProperties
                    }
                  >
                    <span className="sr-only">{title}</span>
                    <HeroSignatureSvg
                      text={title}
                      config={hero.signature}
                      className="home-hero-signature-svg"
                      replayKey={sigReplayKey}
                      decorative
                      onClick={() => setSigReplayKey((k) => k + 1)}
                      title="点击重播书写动画"
                    />
                  </h1>
                ) : (
                  <h1 className="home-hero-title">
                    <span>{title}</span>
                    <span className="home-hero-title-dot" aria-hidden="true" />
                  </h1>
                )}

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
                    <span className="home-hero-btn-arrow" aria-hidden="true">
                      ↓
                    </span>
                  </button>

                  <nav className="home-hero-links" aria-label="快捷入口">
                    <Link href="/about" className="home-hero-link">
                      <span>关于我</span>
                      <span className="home-hero-link-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                    <Link href="/projects" className="home-hero-link">
                      <span>项目展示</span>
                      <span className="home-hero-link-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                  </nav>
                </div>
              </div>

              <aside className="home-hero-card-wrap" aria-label="个人信息名片">
                <div className="home-hero-card">
                  <div className="home-hero-exlibris" aria-hidden="true">
                    <span className="home-hero-exlibris-label">
                      EX LIBRIS · 藏书票
                    </span>
                    <span className="home-hero-exlibris-seal">
                      NO. {String(Math.max(1, stats.posts)).padStart(2, "0")}
                    </span>
                  </div>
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
                      <div className="home-hero-card-name">
                        {author || title}
                      </div>
                      <div className="home-hero-card-sub">
                        {hero.role || "书房主理人"}
                      </div>
                    </div>
                  </div>

                  <div className="home-hero-card-body">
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
                          <strong className="home-hero-stat-num">
                            {stats.posts}
                          </strong>{" "}
                          篇文章 ·{" "}
                          <strong className="home-hero-stat-num">
                            {stats.memos}
                          </strong>{" "}
                          条动态
                          {stats.projects > 0 ? (
                            <>
                              {" "}
                              ·{" "}
                              <strong className="home-hero-stat-num">
                                {stats.projects}
                              </strong>{" "}
                              个项目
                            </>
                          ) : null}
                        </dd>
                      </div>
                    </dl>

                    {music?.available && musicPlayer ? (
                      <div className="home-hero-audio-wrap">
                        <button
                          type="button"
                          className="home-hero-audio-btn"
                          data-playing={musicPlayer.playing ? "true" : "false"}
                          disabled={musicPlayer.loading}
                          onClick={() => void musicPlayer.playOrToggle()}
                          aria-label={
                            musicPlayer.playing
                              ? `暂停书房唱片：${musicPlayer.currentSong?.title ?? ""}`
                              : "一键播放书房唱片音乐"
                          }
                        >
                          <span className="home-hero-audio-icon" aria-hidden="true">
                            {musicPlayer.playing ? (
                              <span className="hero-audio-eq">
                                <span />
                                <span />
                                <span />
                              </span>
                            ) : (
                              <svg
                                width={13}
                                height={13}
                                viewBox="0 0 24 24"
                                fill="currentColor"
                              >
                                <polygon points="7 4 20 12 7 20 7 4" />
                              </svg>
                            )}
                          </span>
                          <span className="home-hero-audio-text">
                            <span className="home-hero-audio-label">
                              {musicPlayer.loading
                                ? "装入唱片中…"
                                : musicPlayer.currentSong
                                  ? musicPlayer.currentSong.title
                                  : music.playlistTitle || "放点书房音乐"}
                            </span>
                            <span className="home-hero-audio-sub">
                              {musicPlayer.playing
                                ? musicPlayer.currentSong?.artist || "正在播放"
                                : "书房唱片 · BGM"}
                            </span>
                          </span>
                          <span className="home-hero-audio-action">
                            {musicPlayer.loading
                              ? "…"
                              : musicPlayer.playing
                                ? "暂停"
                                : "播放"}
                          </span>
                        </button>
                      </div>
                    ) : null}

                    {visibleSocials.length > 0 ? (
                      <nav className="home-hero-socials" aria-label="社交地址">
                        {visibleSocials.map((item) => {
                          const meta = HERO_SOCIAL_META[item.platform];
                          const displayLabel = item.label.trim() || meta.label;

                          if (item.platform === "wechat") {
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className="home-hero-social-btn"
                                onClick={() => {
                                  setCopiedQrNote(false);
                                  setQrModal(item);
                                }}
                                aria-label={`${displayLabel}（点击查看二维码）`}
                                title={`${displayLabel}（点击查看二维码）`}
                                data-tip={displayLabel}
                              >
                                <SocialIconSvg platform={item.platform} size={17} />
                              </button>
                            );
                          }

                          if (
                            item.platform === "email" ||
                            item.platform === "rss"
                          ) {
                            const isEmail = item.platform === "email";
                            const displayTarget = isEmail
                              ? item.url.trim().replace(/^mailto:/i, "")
                              : item.url.trim();
                            const isCopied = copiedSocialId === item.id;
                            const copiedTip = isEmail
                              ? "已复制邮箱"
                              : "已复制 RSS";
                            const idleTip = isEmail ? "复制邮箱" : "复制 RSS";

                            return (
                              <button
                                key={item.id}
                                type="button"
                                className="home-hero-social-btn"
                                data-accent={isEmail ? undefined : "vermilion"}
                                data-copied={isCopied ? "true" : undefined}
                                onClick={() => void onCopySocialValue(item)}
                                aria-label={`${displayLabel}：${displayTarget}（点击复制）`}
                                title={`${displayTarget}（点击复制）`}
                                data-tip={isCopied ? copiedTip : idleTip}
                              >
                                {isCopied ? (
                                  <svg
                                    width={16}
                                    height={16}
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth={1.75}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <polyline points="20 6 9 17 4 12" />
                                  </svg>
                                ) : (
                                  <SocialIconSvg
                                    platform={item.platform}
                                    size={17}
                                  />
                                )}
                              </button>
                            );
                          }

                          return (
                            <a
                              key={item.id}
                              href={item.url.trim()}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="home-hero-social-btn"
                              aria-label={displayLabel}
                              title={displayLabel}
                              data-tip={displayLabel}
                            >
                              <SocialIconSvg platform={item.platform} size={17} />
                            </a>
                          );
                        })}
                      </nav>
                    ) : null}
                  </div>
                </div>
              </aside>
            </div>

            <div className="home-hero-bottom-bar">
              {latestUpdate ? (
                <Link
                  href={latestUpdate.href}
                  className="home-hero-latest-link"
                >
                  <span className="home-hero-latest-dot" aria-hidden="true" />
                  <span className="home-hero-latest-meta">
                    最新 · {latestUpdate.date} ·
                  </span>
                  <span className="home-hero-latest-title">
                    《{latestUpdate.title}》
                  </span>
                  <span className="home-hero-latest-arrow" aria-hidden="true">
                    →
                  </span>
                </Link>
              ) : (
                <button
                  type="button"
                  className="home-hero-scroll-cue"
                  onClick={scrollToContent}
                  aria-label="向下浏览书房内容"
                >
                  <span className="home-hero-scroll-line" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Compact Collapsed Index Bar (Eliminates duplication with top-left brand) */}
          <div
            ref={compactRef}
            className="home-hero-compact"
            aria-hidden={!collapsed}
          >
            <div className="home-hero-compact-index">INDEX</div>
            <p className="home-hero-compact-status">
              <span className="home-hero-compact-dot" aria-hidden="true" />
              {stats.posts + stats.memos > 0 ? (
                <span>
                  持续更新 · 共{" "}
                  <strong className="home-hero-compact-count">
                    {stats.posts}
                  </strong>{" "}
                  篇文章
                  {stats.memos > 0 ? (
                    <>
                      {" · "}
                      <strong className="home-hero-compact-count">
                        {stats.memos}
                      </strong>{" "}
                      条动态
                    </>
                  ) : null}
                </span>
              ) : (
                <span>书房整理中 · 持续更新</span>
              )}
            </p>
          </div>
        </div>
      </section>

      {qrModal && typeof document !== "undefined"
        ? createPortal(
            <div
              className="social-qr-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="social-qr-title"
              onClick={() => setQrModal(null)}
            >
              <div
                className="social-qr-dialog"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="social-qr-head">
                  <div className="social-qr-title-wrap">
                    <SocialIconSvg platform={qrModal.platform} size={16} />
                    <h2 id="social-qr-title" className="social-qr-title">
                      {qrModal.label.trim() ||
                        HERO_SOCIAL_META[qrModal.platform].label}
                    </h2>
                  </div>
                  <button
                    type="button"
                    className="social-qr-close"
                    onClick={() => setQrModal(null)}
                    aria-label="关闭二维码弹窗"
                  >
                    关闭
                  </button>
                </div>

                {qrModal.qrImage ? (
                  <div className="social-qr-frame">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrModal.qrImage}
                      alt={`${qrModal.label.trim() || "微信"}二维码`}
                      className="social-qr-img"
                    />
                  </div>
                ) : null}

                {qrModal.qrNote ? (
                  <div className="social-qr-note-row">
                    <p className="social-qr-note">{qrModal.qrNote}</p>
                    <button
                      type="button"
                      className="social-qr-copy"
                      onClick={() => void onCopyQrNote(qrModal.qrNote)}
                    >
                      {copiedQrNote ? "已复制" : "复制"}
                    </button>
                  </div>
                ) : (
                  <p className="social-qr-hint">请使用微信扫一扫添加联系</p>
                )}
              </div>
            </div>,
            document.querySelector(".site-root") ?? document.body,
          )
        : null}
    </>
  );
}
