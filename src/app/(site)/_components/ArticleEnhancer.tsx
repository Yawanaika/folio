"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import type { TocEntry } from "@/server/markdown";
import type { PostHoverPreviewDto } from "@/server/modules/posts/graph";
import { copyTextToClipboard } from "@/lib/clipboard";
import { maturityText } from "./format";
import { useProseBlurEnhancer } from "./ProseBlurEnhancer";
import { QuoteCardDialog } from "./QuoteCardDialog";
import { useVisitorAuth } from "./VisitorAuthContext";

const previewCache = new Map<string, PostHoverPreviewDto | null>();

interface WikiPopoverState {
  preview: PostHoverPreviewDto;
  left: number;
  top: number;
}

const emptySubscribe = () => () => {};
function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

type ReaderFontSize = "sm" | "md" | "lg" | "xl";
type ReaderFontFamily = "serif" | "sans";

const READER_PREFS_KEY = "folio-reader-prefs";
const READER_SIZES: readonly ReaderFontSize[] = ["sm", "md", "lg", "xl"];

interface ReaderPrefs {
  size: ReaderFontSize;
  font: ReaderFontFamily;
}

const DEFAULT_READER_PREFS: ReaderPrefs = { size: "md", font: "serif" };
let cachedPrefsRaw: string | null = null;
let cachedPrefsObj: ReaderPrefs = DEFAULT_READER_PREFS;
const readerPrefListeners = new Set<() => void>();

function subscribeReaderPrefs(cb: () => void) {
  readerPrefListeners.add(cb);
  return () => {
    readerPrefListeners.delete(cb);
  };
}

function getReaderPrefsSnapshot(): ReaderPrefs {
  if (typeof window === "undefined") return DEFAULT_READER_PREFS;
  try {
    const raw = window.localStorage.getItem(READER_PREFS_KEY);
    if (raw === cachedPrefsRaw) return cachedPrefsObj;
    cachedPrefsRaw = raw;
    if (!raw) {
      cachedPrefsObj = DEFAULT_READER_PREFS;
      return cachedPrefsObj;
    }
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    cachedPrefsObj = {
      size:
        parsed.size && READER_SIZES.includes(parsed.size) ? parsed.size : "md",
      font: parsed.font === "sans" ? "sans" : "serif",
    };
    return cachedPrefsObj;
  } catch {
    return DEFAULT_READER_PREFS;
  }
}

function updateReaderPrefs(patch: Partial<ReaderPrefs>) {
  const next: ReaderPrefs = { ...getReaderPrefsSnapshot(), ...patch };
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(READER_PREFS_KEY, serialized);
    cachedPrefsRaw = serialized;
    cachedPrefsObj = next;
  } catch {
    cachedPrefsObj = next;
  }
  readerPrefListeners.forEach((cb) => cb());
}

interface ArticleEnhancerProps {
  toc: TocEntry[];
  containerId: string;
  postSlug?: string;
  postTitle?: string;
  postSummary?: string;
  wordCount?: number;
}

interface LightboxImage {
  src: string;
  alt: string;
}

export function ArticleEnhancer({
  toc,
  containerId,
  postSlug = "",
  postTitle = "",
  postSummary = "",
  wordCount = 0,
}: ArticleEnhancerProps) {
  const isClient = useIsClient();
  const hasToc = toc.length > 0;
  const tocListRef = useRef<HTMLUListElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const progressLabelRef = useRef<HTMLSpanElement | null>(null);
  const activeBarRef = useRef<HTMLSpanElement | null>(null);

  const [activeId, setActiveId] = useState<string>(toc[0]?.id ?? "");
  const [showBackTop, setShowBackTop] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null);
  const [wikiPopover, setWikiPopover] = useState<WikiPopoverState | null>(null);
  const [quoteCardState, setQuoteCardState] = useState<{
    open: boolean;
    seed: number;
    text: string;
  }>({ open: false, seed: 0, text: "" });
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const readerPrefs = useSyncExternalStore(
    subscribeReaderPrefs,
    getReaderPrefsSnapshot,
    () => DEFAULT_READER_PREFS,
  );
  const [savedResumeRatio] = useState<number | null>(() => {
    if (typeof window === "undefined" || !postSlug || wordCount < 350) {
      return null;
    }
    try {
      const raw = window.localStorage.getItem(`folio-read-pos:${postSlug}`);
      const val = raw ? Number.parseFloat(raw) : Number.NaN;
      return Number.isFinite(val) && val >= 0.12 && val <= 0.94 ? val : null;
    } catch {
      return null;
    }
  });
  const { isSignedIn } = useVisitorAuth();

  useProseBlurEnhancer(containerId);

  // Sync reader comfort typography preferences onto article container
  useEffect(() => {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.dataset.readerSize = readerPrefs.size;
    el.dataset.readerFont = readerPrefs.font;
  }, [containerId, readerPrefs.font, readerPrefs.size]);

  // Invalidate hover-preview cache whenever visitor auth state changes
  useEffect(() => {
    previewCache.clear();
  }, [isSignedIn]);

  // Sync reading focus mode attribute on <html> and always clear on unmount
  useEffect(() => {
    if (focusMode) {
      document.documentElement.dataset.readingFocus = "true";
    } else {
      delete document.documentElement.dataset.readingFocus;
    }
    return () => {
      delete document.documentElement.dataset.readingFocus;
    };
  }, [focusMode]);

  // Reading progress hairline + scroll-spy active heading tracking (DOM-only progress updates: 0 React re-renders per scroll)
  useEffect(() => {
    let rafId = 0;
    let lastPct = -1;
    const articleEl = document.getElementById(containerId);
    const headingPairs = toc
      .map((entry) => ({ id: entry.id, el: document.getElementById(entry.id) }))
      .filter((pair): pair is { id: string; el: HTMLElement } => Boolean(pair.el));

    let cachedArticleTop = 0;
    let cachedTotalScrollable = 1;
    let cachedHeadingTops: Array<{ id: string; top: number }> = [];

    const measureGeometry = () => {
      const scrollY = window.scrollY;
      if (articleEl) {
        const rect = articleEl.getBoundingClientRect();
        cachedArticleTop = rect.top + scrollY;
        cachedTotalScrollable = Math.max(
          1,
          articleEl.offsetHeight - window.innerHeight * 0.65,
        );
      }
      cachedHeadingTops = headingPairs.map((pair) => ({
        id: pair.id,
        top: pair.el.getBoundingClientRect().top + scrollY,
      }));
    };

    const syncScroll = (persist: boolean) => {
      const scrollY = window.scrollY;
      if (articleEl) {
        const passed = Math.max(0, scrollY - cachedArticleTop + 88);
        const ratio = Math.max(0, Math.min(1, passed / cachedTotalScrollable));

        if (progressBarRef.current) {
          progressBarRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
        }
        const pct = Math.round(ratio * 100);
        if (pct !== lastPct) {
          lastPct = pct;
          const label = progressLabelRef.current;
          if (label) {
            label.textContent = `${String(pct).padStart(2, "0")}%`;
            label.setAttribute("aria-label", `已阅读 ${pct}%`);
          }
          if (persist && postSlug && wordCount >= 350) {
            try {
              if (ratio >= 0.96 || ratio < 0.05) {
                window.localStorage.removeItem(`folio-read-pos:${postSlug}`);
              } else if (ratio >= 0.12) {
                window.localStorage.setItem(
                  `folio-read-pos:${postSlug}`,
                  ratio.toFixed(3),
                );
              }
            } catch {
              // ignore storage quota errors
            }
          }
        }
      }

      const scrolledEnough = scrollY > 420;
      setShowBackTop((prev) => (prev === scrolledEnough ? prev : scrolledEnough));

      if (cachedHeadingTops.length > 0) {
        const thresholdY = scrollY + 132;
        let current = cachedHeadingTops[0]!.id;
        for (const item of cachedHeadingTops) {
          if (item.top <= thresholdY) {
            current = item.id;
          } else {
            break;
          }
        }
        setActiveId((prev) => (prev === current ? prev : current));
      }
    };

    let needsMeasure = false;

    const scheduleFrame = (measure: boolean) => {
      if (measure) needsMeasure = true;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const shouldMeasure = needsMeasure;
        needsMeasure = false;
        if (shouldMeasure) {
          measureGeometry();
          syncScroll(false);
        } else {
          syncScroll(true);
        }
      });
    };

    const onScroll = () => scheduleFrame(false);
    const onResize = () => scheduleFrame(true);

    measureGeometry();
    syncScroll(false);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    const ro =
      articleEl && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(onResize)
        : null;
    if (ro && articleEl) ro.observe(articleEl);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
    };
  }, [containerId, postSlug, toc, wordCount]);

  // Update sliding vermilion indicator position directly on DOM ref (zero extra re-render)
  useEffect(() => {
    if (!hasToc || !tocListRef.current || !activeBarRef.current || !activeId) {
      return;
    }
    const listEl = tocListRef.current;
    const barEl = activeBarRef.current;
    const activeLink = listEl.querySelector<HTMLElement>(
      `[data-toc-id="${CSS.escape(activeId)}"]`,
    );
    if (!activeLink) {
      barEl.style.opacity = "0";
      return;
    }
    const top = activeLink.offsetTop + 2;
    const height = Math.max(16, activeLink.offsetHeight - 4);
    barEl.style.opacity = "1";
    barEl.style.transform = `translateY(${top}px)`;
    barEl.style.height = `${height}px`;
  }, [activeId, hasToc]);

  // Enhance prose code blocks (language badge + copy button) and images (Fig. captions + lightbox)
  useEffect(() => {
    const articleEl = document.getElementById(containerId);
    const proseEl = articleEl?.querySelector<HTMLElement>(".prose");
    if (!articleEl || !proseEl) return;

    const cleanups: Array<() => void> = [];

    // 1. Code block toolbar + one-click copy
    const preBlocks = proseEl.querySelectorAll<HTMLPreElement>("pre");
    preBlocks.forEach((pre) => {
      if (pre.dataset.folioEnhanced === "1") return;
      pre.dataset.folioEnhanced = "1";
      pre.classList.add("prose-pre-enhanced");

      const codeEl = pre.querySelector("code");
      const langMatch = codeEl?.className.match(/language-([a-z0-9#+-]+)/i);
      const langLabel = langMatch?.[1] ? langMatch[1].toUpperCase() : "";

      const toolbar = document.createElement("div");
      toolbar.className = "prose-code-toolbar";

      if (langLabel) {
        const badge = document.createElement("span");
        badge.className = "prose-code-lang";
        badge.textContent = langLabel;
        toolbar.appendChild(badge);
      }

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "prose-code-copy";
      copyBtn.textContent = "复制";
      copyBtn.setAttribute("aria-label", "复制代码");

      let resetTimer: number | null = null;
      const onCopy = () => {
        const text = codeEl?.textContent ?? pre.textContent ?? "";
        void copyTextToClipboard(text).then((ok) => {
          if (!ok) return;
          copyBtn.textContent = "已复制 ✓";
          copyBtn.dataset.copied = "true";
          if (resetTimer) window.clearTimeout(resetTimer);
          resetTimer = window.setTimeout(() => {
            copyBtn.textContent = "复制";
            delete copyBtn.dataset.copied;
            resetTimer = null;
          }, 1800);
        });
      };

      copyBtn.addEventListener("click", onCopy);
      toolbar.appendChild(copyBtn);
      pre.insertBefore(toolbar, pre.firstChild);

      cleanups.push(() => {
        if (resetTimer) window.clearTimeout(resetTimer);
        copyBtn.removeEventListener("click", onCopy);
        toolbar.remove();
        pre.classList.remove("prose-pre-enhanced");
        delete pre.dataset.folioEnhanced;
      });
    });

    // 2. Prose image zoom lightbox & numbered editorial figure captions
    const images = proseEl.querySelectorAll<HTMLImageElement>("img");
    let figIndex = 0;
    images.forEach((img) => {
      if (img.dataset.folioEnhanced === "1") return;
      img.dataset.folioEnhanced = "1";
      img.classList.add("prose-zoomable");

      const onImgClick = () => {
        if (img.dataset.folioBlur === "1" && img.dataset.folioRevealed !== "1") {
          return;
        }
        setLightbox({
          src: img.currentSrc || img.src,
          alt: img.alt.trim(),
        });
      };
      img.addEventListener("click", onImgClick);

      let captionEl: HTMLSpanElement | null = null;
      const cleanAlt = img.alt.trim();
      const blurFrame = img.closest<HTMLElement>(".folio-blur-frame");
      const anchorEl = blurFrame ?? img;
      const parent = anchorEl.parentElement;
      if (cleanAlt && parent && parent.tagName !== "FIGURE") {
        figIndex += 1;
        captionEl = document.createElement("span");
        captionEl.className = "prose-img-caption";

        const numSpan = document.createElement("span");
        numSpan.className = "prose-fig-num";
        numSpan.textContent = `Fig. ${String(figIndex).padStart(2, "0")}`;

        const sepSpan = document.createElement("span");
        sepSpan.className = "prose-fig-sep";
        sepSpan.textContent = "—";

        const textSpan = document.createElement("span");
        textSpan.textContent = cleanAlt;

        captionEl.appendChild(numSpan);
        captionEl.appendChild(sepSpan);
        captionEl.appendChild(textSpan);
        anchorEl.insertAdjacentElement("afterend", captionEl);
      }

      cleanups.push(() => {
        img.removeEventListener("click", onImgClick);
        img.classList.remove("prose-zoomable");
        captionEl?.remove();
        delete img.dataset.folioEnhanced;
      });
    });

    // 3. Heading anchor click-to-copy link
    const headings = proseEl.querySelectorAll<HTMLElement>("h2[id], h3[id], h4[id]");
    headings.forEach((heading) => {
      if (heading.dataset.folioAnchor === "1") return;
      const id = heading.id;
      if (!id) return;
      heading.dataset.folioAnchor = "1";

      const anchorBtn = document.createElement("button");
      anchorBtn.type = "button";
      anchorBtn.className = "prose-heading-anchor";
      anchorBtn.setAttribute("aria-label", "复制章节锚点链接");
      anchorBtn.title = "复制章节链接";
      anchorBtn.textContent = "#";

      let resetTimer: number | null = null;
      const onAnchorClick = () => {
        const shareUrl = `${window.location.origin}${window.location.pathname}#${encodeURIComponent(id)}`;
        void copyTextToClipboard(shareUrl).then((ok) => {
          if (!ok) return;
          anchorBtn.textContent = "✓";
          anchorBtn.classList.add("copied");
          if (resetTimer) window.clearTimeout(resetTimer);
          resetTimer = window.setTimeout(() => {
            anchorBtn.textContent = "#";
            anchorBtn.classList.remove("copied");
            resetTimer = null;
          }, 1400);
        });
      };

      anchorBtn.addEventListener("click", onAnchorClick);
      heading.appendChild(anchorBtn);

      cleanups.push(() => {
        if (resetTimer) window.clearTimeout(resetTimer);
        anchorBtn.removeEventListener("click", onAnchorClick);
        anchorBtn.remove();
        delete heading.dataset.folioAnchor;
      });
    });

    // 4. Tufte sidenote tap-to-toggle on narrow viewports
    const sidenoteTriggers = proseEl.querySelectorAll<HTMLAnchorElement>(
      "a[data-sidenote-trigger]",
    );
    sidenoteTriggers.forEach((trigger) => {
      const onTriggerClick = (event: MouseEvent) => {
        if (window.innerWidth >= 1320) return;
        const wrap = trigger.closest<HTMLElement>(".prose-sidenote-wrap");
        if (!wrap) return;
        event.preventDefault();
        wrap.classList.toggle("is-open");
      };
      trigger.addEventListener("click", onTriggerClick);
      cleanups.push(() => trigger.removeEventListener("click", onTriggerClick));
    });

    // 5. Wiki-link hover preview card (delegated on article prose & backlinks)
    let hoverTimer: number | null = null;
    let hideTimer: number | null = null;
    let activeSlug = "";
    const internalLinkRegex = /^\/(?:posts|notes)\/([a-z0-9][a-z0-9-]*)$/i;

    const resolveAnchorSlug = (target: EventTarget | null): {
      anchor: HTMLAnchorElement;
      slug: string;
    } | null => {
      if (!(target instanceof HTMLElement)) return null;
      const anchor = target.closest<HTMLAnchorElement>(
        "a[data-wiki-slug], .backlinks-list a",
      );
      if (!anchor) return null;
      const attrSlug = anchor.dataset.wikiSlug?.trim().toLowerCase();
      if (attrSlug) return { anchor, slug: attrSlug };
      const href = anchor.getAttribute("href") ?? "";
      const match = internalLinkRegex.exec(href);
      return match?.[1] ? { anchor, slug: match[1].toLowerCase() } : null;
    };

    const showPopoverFor = (anchor: HTMLAnchorElement, preview: PostHoverPreviewDto) => {
      const rect = anchor.getBoundingClientRect();
      const cardWidth = 310;
      const left = Math.max(
        12,
        Math.min(window.innerWidth - cardWidth - 12, rect.left),
      );
      const preferAbove = rect.bottom + 180 > window.innerHeight && rect.top > 180;
      const top = preferAbove ? Math.max(12, rect.top - 156) : rect.bottom + 8;
      setWikiPopover({ preview, left, top });
    };

    let previewController: AbortController | null = null;

    const onEnter = (event: Event) => {
      const resolved = resolveAnchorSlug(event.target);
      if (!resolved) return;
      if (hideTimer) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (hoverTimer) window.clearTimeout(hoverTimer);
      const { anchor, slug } = resolved;
      activeSlug = slug;
      hoverTimer = window.setTimeout(() => {
        hoverTimer = null;
        if (previewCache.has(slug)) {
          const cached = previewCache.get(slug);
          if (cached && activeSlug === slug) {
            showPopoverFor(anchor, cached);
          }
          return;
        }
        previewController?.abort();
        const controller = new AbortController();
        previewController = controller;
        void fetch(`/api/posts/preview/${encodeURIComponent(slug)}`, {
          signal: controller.signal,
        })
          .then((res) => (res.ok ? (res.json() as Promise<PostHoverPreviewDto>) : null))
          .then((data) => {
            if (controller.signal.aborted) return;
            previewCache.set(slug, data);
            if (data && activeSlug === slug) {
              showPopoverFor(anchor, data);
            }
          })
          .catch(() => {});
      }, 170);
    };

    const onLeave = (event: Event) => {
      const resolved = resolveAnchorSlug(event.target);
      if (!resolved) return;
      if (hoverTimer) {
        window.clearTimeout(hoverTimer);
        hoverTimer = null;
      }
      activeSlug = "";
      previewController?.abort();
      previewController = null;
      if (hideTimer) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        hideTimer = null;
        setWikiPopover(null);
      }, 140);
    };

    articleEl.addEventListener("mouseover", onEnter);
    articleEl.addEventListener("mouseout", onLeave);
    articleEl.addEventListener("focusin", onEnter);
    articleEl.addEventListener("focusout", onLeave);
    cleanups.push(() => {
      activeSlug = "";
      previewController?.abort();
      previewController = null;
      if (hoverTimer) window.clearTimeout(hoverTimer);
      if (hideTimer) window.clearTimeout(hideTimer);
      articleEl.removeEventListener("mouseover", onEnter);
      articleEl.removeEventListener("mouseout", onLeave);
      articleEl.removeEventListener("focusin", onEnter);
      articleEl.removeEventListener("focusout", onLeave);
      setWikiPopover(null);
    });

    return () => {
      for (const fn of cleanups) {
        fn();
      }
    };
  }, [containerId]);

  // Escape key to close prose image lightbox
  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const portalTarget = isClient
    ? document.querySelector(".site-root") ?? document.body
    : null;

  const progressPortal = portalTarget
    ? createPortal(
        <div className="reading-progress-track" aria-hidden="true">
          <div ref={progressBarRef} className="reading-progress-bar" />
        </div>,
        portalTarget,
      )
    : null;

  const lightboxPortal =
    portalTarget && lightbox
      ? createPortal(
          <div
            className="prose-lightbox-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={lightbox.alt || "文章插图预览"}
            onClick={() => setLightbox(null)}
          >
            <div
              className="prose-lightbox-frame"
              onClick={(e) => e.stopPropagation()}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.src}
                alt={lightbox.alt || "文章插图"}
                className="prose-lightbox-img"
              />
              <div className="prose-lightbox-bar">
                <span className="prose-lightbox-caption">
                  {lightbox.alt || "点击空白处或按 ESC 关闭"}
                </span>
                <button
                  type="button"
                  className="prose-lightbox-close"
                  onClick={() => setLightbox(null)}
                >
                  关闭
                </button>
              </div>
            </div>
          </div>,
          portalTarget,
        )
      : null;

  const wikiPopoverPortal =
    portalTarget && wikiPopover
      ? createPortal(
          <div
            className="wiki-hover-card"
            role="tooltip"
            style={{
              left: `${wikiPopover.left}px`,
              top: `${wikiPopover.top}px`,
            }}
          >
            <div className="wiki-hover-kicker">
              <span>{wikiPopover.preview.kind === "note" ? "NOTE" : "ESSAY"}</span>
              {wikiPopover.preview.maturity ? (
                <>
                  <span aria-hidden="true">/</span>
                  <span className={`maturity-label maturity-${wikiPopover.preview.maturity}`}>
                    <span className="maturity-dot" aria-hidden="true" />
                    <span>{maturityText(wikiPopover.preview.maturity)}</span>
                  </span>
                </>
              ) : null}
              {wikiPopover.preview.categoryName ? (
                <>
                  <span aria-hidden="true">/</span>
                  <span>{wikiPopover.preview.categoryName}</span>
                </>
              ) : null}
            </div>
            <div className="wiki-hover-title">{wikiPopover.preview.title}</div>
            {wikiPopover.preview.locked ? (
              <p className="wiki-hover-excerpt">
                此篇内容已设置访问权限，点击进入验证后阅读。
              </p>
            ) : wikiPopover.preview.excerpt ? (
              <p className="wiki-hover-excerpt">{wikiPopover.preview.excerpt}</p>
            ) : null}
            {!wikiPopover.preview.locked && wikiPopover.preview.wordCount > 0 ? (
              <div className="wiki-hover-meta">
                {wikiPopover.preview.wordCount.toLocaleString("zh-CN")} 字 · 约{" "}
                {wikiPopover.preview.readingTime} 分钟
              </div>
            ) : null}
          </div>,
          portalTarget,
        )
      : null;

  const sizeIndex = READER_SIZES.indexOf(readerPrefs.size);
  const showResumeBanner =
    isClient && savedResumeRatio !== null && !resumeDismissed;

  function openQuoteCard() {
    const selected =
      typeof window !== "undefined"
        ? window.getSelection()?.toString().trim() ?? ""
        : "";
    const text = (selected || postSummary || postTitle).slice(0, 260);
    setQuoteCardState((prev) => ({
      open: true,
      seed: prev.seed + 1,
      text,
    }));
  }

  function resumeLastPosition() {
    if (savedResumeRatio === null) return;
    const articleEl = document.getElementById(containerId);
    if (!articleEl) return;
    const rect = articleEl.getBoundingClientRect();
    const articleTop = rect.top + window.scrollY;
    const totalScrollable = Math.max(
      1,
      articleEl.offsetHeight - window.innerHeight * 0.65,
    );
    const targetY = Math.max(
      0,
      Math.round(articleTop + savedResumeRatio * totalScrollable - 88),
    );
    window.scrollTo({ top: targetY, behavior: "smooth" });
    setResumeDismissed(true);
  }

  const resumeToastPortal =
    showResumeBanner && portalTarget
      ? createPortal(
          <div className="reader-resume-toast" role="status">
            <span>上次读到 {Math.round(savedResumeRatio * 100)}%</span>
            <button
              type="button"
              className="reader-resume-btn"
              onClick={resumeLastPosition}
            >
              继续阅读
            </button>
            <button
              type="button"
              className="reader-resume-dismiss"
              aria-label="忽略阅读进度提示"
              onClick={() => setResumeDismissed(true)}
            >
              ×
            </button>
          </div>,
          portalTarget,
        )
      : null;

  const readingToolButtons = (
    <>
      <div className="reader-comfort-row" role="group" aria-label="阅读舒适度设置">
        <button
          type="button"
          className="toc-tool-btn"
          disabled={sizeIndex <= 0}
          aria-label="缩小正文字号"
          title="缩小字号"
          onClick={() => {
            const next = READER_SIZES[Math.max(0, sizeIndex - 1)];
            if (next) updateReaderPrefs({ size: next });
          }}
        >
          A-
        </button>
        <button
          type="button"
          className="toc-tool-btn"
          disabled={sizeIndex >= READER_SIZES.length - 1}
          aria-label="放大正文字号"
          title="放大字号"
          onClick={() => {
            const next =
              READER_SIZES[Math.min(READER_SIZES.length - 1, sizeIndex + 1)];
            if (next) updateReaderPrefs({ size: next });
          }}
        >
          A+
        </button>
        <button
          type="button"
          className={`toc-tool-btn${readerPrefs.font === "sans" ? " is-active" : ""}`}
          aria-pressed={readerPrefs.font === "sans"}
          title="切换衬线 / 无衬线字体"
          onClick={() =>
            updateReaderPrefs({
              font: readerPrefs.font === "serif" ? "sans" : "serif",
            })
          }
        >
          {readerPrefs.font === "serif" ? "衬线" : "无衬线"}
        </button>
      </div>
      <button
        type="button"
        className={`toc-tool-btn${focusMode ? " is-active" : ""}`}
        onClick={() => setFocusMode((v) => !v)}
        aria-pressed={focusMode}
      >
        {focusMode ? "退出专注" : "专注阅读"}
      </button>
      {postTitle ? (
        <button
          type="button"
          className="toc-tool-btn"
          onClick={openQuoteCard}
          title="划选正文或直接生成精美引用卡片 PNG"
        >
          引用卡片
        </button>
      ) : null}
      {showBackTop ? (
        <button
          type="button"
          className="toc-tool-btn"
          onClick={scrollToTop}
          aria-label="回到顶部"
        >
          顶部 ↑
        </button>
      ) : null}
    </>
  );

  return (
    <>
      {progressPortal}
      {lightboxPortal}
      {wikiPopoverPortal}
      {resumeToastPortal}
      {postTitle ? (
        <QuoteCardDialog
          key={quoteCardState.seed}
          open={quoteCardState.open}
          initialQuote={quoteCardState.text}
          postTitle={postTitle}
          onClose={() =>
            setQuoteCardState((prev) => ({ ...prev, open: false }))
          }
        />
      ) : null}

      {hasToc ? (
        <aside className="toc-aside" aria-label="文章目录与伴读工具">
          <div className="toc-head-row">
            <h2 className="toc-heading">目录</h2>
            <span
              ref={progressLabelRef}
              className="toc-progress-num"
              aria-label="已阅读 0%"
            >
              00%
            </span>
          </div>

          <div className="toc-list-wrap">
            <span
              ref={activeBarRef}
              className="toc-active-bar"
              aria-hidden="true"
            />
            <ul ref={tocListRef} className="toc-list">
              {toc.map((entry) => {
                const isActive = entry.id === activeId;
                return (
                  <li
                    key={entry.id}
                    className={entry.level === 3 ? "toc-level-3" : undefined}
                  >
                    <a
                      href={`#${entry.id}`}
                      data-toc-id={entry.id}
                      className={`toc-link${isActive ? " is-active" : ""}`}
                      aria-current={isActive ? "location" : undefined}
                    >
                      {entry.text}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="toc-tools">{readingToolButtons}</div>
        </aside>
      ) : (
        <div className="reader-floating-tools" aria-label="阅读辅助">
          {readingToolButtons}
        </div>
      )}
    </>
  );
}
