"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HeroSignatureSvg } from "@/components/HeroSignatureSvg";
import { NavTabIconSvg } from "@/components/NavTabIconSvg";
import type {
  ExternalLinkDto,
  PublicExternalLinksView,
} from "@/server/modules/external-links/contracts";
import { splitSiteNavTabs } from "@/lib/nav-tabs";
import type {
  HeroSignatureConfig,
  NavTabItem,
} from "@/server/modules/settings/contracts";
import { isExternalHref } from "./format";

const CommandPalette = dynamic(
  () => import("./CommandPalette").then((m) => m.CommandPalette),
  { ssr: false },
);

interface ViewTransitionLike {
  ready: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (update: () => void) => ViewTransitionLike;
};

interface ExternalLinkGroup {
  name: string;
  items: ExternalLinkDto[];
}

type DropdownKey = "collection" | "external";

function isTabActive(pathname: string, href: string): boolean {
  if (isExternalHref(href)) return false;
  if (
    href === "/posts" &&
    (pathname === "/archive" ||
      pathname === "/notes" ||
      pathname.startsWith("/notes/"))
  ) {
    return true;
  }
  return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

function groupExternalLinks(items: ExternalLinkDto[]): {
  hasGroups: boolean;
  groups: ExternalLinkGroup[];
} {
  const hasGroups = items.some((item) => item.groupName.trim().length > 0);
  if (!hasGroups) {
    return { hasGroups: false, groups: [{ name: "", items }] };
  }

  const map = new Map<string, ExternalLinkDto[]>();
  for (const item of items) {
    const key = item.groupName.trim() || "其他";
    const list = map.get(key);
    if (list) {
      list.push(item);
    } else {
      map.set(key, [item]);
    }
  }

  return {
    hasGroups: true,
    groups: Array.from(map.entries()).map(([name, groupItems]) => ({
      name,
      items: groupItems,
    })),
  };
}

export function SiteHeader({
  title,
  navTabs,
  externalLinks,
  heroEnabled,
  signature,
}: {
  title: string;
  navTabs: NavTabItem[];
  externalLinks: PublicExternalLinksView;
  heroEnabled: boolean;
  signature: HeroSignatureConfig;
}) {
  const pathname = usePathname();
  const isHomeHeroPage = pathname === "/" && heroEnabled;
  const [isScrolled, setIsScrolled] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const { headerItems, collectionTabs, searchTab } = useMemo(
    () => splitSiteNavTabs(navTabs),
    [navTabs],
  );

  // Track scroll depth to transition header from transparent hero overlay to frosted paper
  useEffect(() => {
    let rafId = 0;

    const syncScroll = () => {
      const next = window.scrollY > 18;
      setIsScrolled((prev) => (prev === next ? prev : next));
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncScroll();
      });
    };

    syncScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
    };
  }, [pathname]);

  // On homepage with fullscreen hero, keep Y. monogram until the main hero signature completely leaves the viewport
  const [revealedPath, setRevealedPath] = useState<string | null>(null);
  const heroRevealed = isHomeHeroPage && revealedPath === pathname;

  useEffect(() => {
    if (!isHomeHeroPage) {
      return;
    }

    let rafId = 0;
    const heroShell = document.querySelector<HTMLElement>(".home-hero-shell");
    const heroHeading = heroShell?.querySelector<HTMLElement>(".home-hero-title") ?? null;

    const syncReveal = () => {
      // Short-circuit at or above page top (prevents macOS rubber-band overscroll thrashing)
      if (window.scrollY <= 0) {
        setRevealedPath((prev) => (prev === pathname ? null : prev));
        return;
      }

      let shouldReveal = false;
      if (heroShell) {
        if (heroShell.getAttribute("data-collapsed") === "true") {
          shouldReveal = true;
        } else if (heroHeading) {
          const rect = heroHeading.getBoundingClientRect();
          shouldReveal = rect.bottom <= 0;
        }
      } else {
        shouldReveal = window.scrollY > 360;
      }

      setRevealedPath((prev) =>
        shouldReveal ? pathname : prev === pathname ? null : prev,
      );
    };

    const onScrollOrResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncReveal();
      });
    };

    syncReveal();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });

    const mo =
      heroShell && typeof MutationObserver !== "undefined"
        ? new MutationObserver(syncReveal)
        : null;
    if (mo && heroShell) {
      mo.observe(heroShell, {
        attributes: true,
        attributeFilter: ["data-collapsed"],
      });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
      mo?.disconnect();
    };
  }, [isHomeHeroPage, pathname]);

  const closePalette = useCallback(() => setPaletteOpen(false), []);

  const showMonogram = isHomeHeroPage && !heroRevealed;
  // Use the exact same stroke weight on both monogram and expanded signature at navbar height
  const headerStrokeWidth = Number(
    Math.max(signature.strokeWidth, 3.6).toFixed(2),
  );
  const titleInitial = title.trim().slice(0, 1) || "F";

  const showExternalMenu =
    externalLinks.config.enabled && externalLinks.items.length > 0;

  const [openState, setOpenState] = useState<{
    key: DropdownKey;
    path: string;
    pinned: boolean;
  } | null>(null);

  const collectionDropdownRef = useRef<HTMLDivElement | null>(null);
  const collectionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const extDropdownRef = useRef<HTMLDivElement | null>(null);
  const extTriggerRef = useRef<HTMLButtonElement | null>(null);

  const activeDropdown: DropdownKey | null =
    openState && openState.path === pathname ? openState.key : null;
  const collectionOpen = activeDropdown === "collection";
  const extOpen = activeDropdown === "external";
  const collectionHasActive = collectionTabs.some((tab) =>
    isTabActive(pathname, tab.href),
  );
  const searchActive = searchTab ? isTabActive(pathname, searchTab.href) : false;

  const groupedLinks = useMemo(
    () => groupExternalLinks(externalLinks.items),
    [externalLinks.items],
  );

  // Global Cmd+K / Ctrl+K shortcut -> open floating paper Command Palette
  useEffect(() => {
    if (!searchTab) return;

    function onGlobalKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      const target = e.target as HTMLElement | null;
      if (
        !paletteOpen &&
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      setOpenState(null);
      setPaletteOpen((prev) => !prev);
    }

    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [paletteOpen, searchTab]);

  // Close active dropdown on outside pointerdown or Escape key
  useEffect(() => {
    if (!activeDropdown) return;

    function onPointerDown(e: PointerEvent) {
      const container =
        activeDropdown === "collection"
          ? collectionDropdownRef.current
          : extDropdownRef.current;
      if (container && !container.contains(e.target as Node)) {
        setOpenState(null);
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        const trigger =
          activeDropdown === "collection"
            ? collectionTriggerRef.current
            : extTriggerRef.current;
        setOpenState(null);
        trigger?.focus();
      }
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [activeDropdown]);

  // Sync with OS prefers-color-scheme changes if user hasn't manually pinned a theme
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => {
      try {
        const stored = window.localStorage.getItem("folio-theme");
        if (stored === "light" || stored === "dark") return;
      } catch {
        // Ignore storage read errors
      }
      document.documentElement.dataset.theme = e.matches ? "dark" : "light";
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const toggleTheme = useCallback(
    (origin?: { clientX: number; clientY: number }) => {
      const current = document.documentElement.dataset.theme;
      const isDark =
        current === "dark" ||
        (!current &&
          window.matchMedia?.("(prefers-color-scheme: dark)").matches);
      const next = isDark ? "light" : "dark";

      const applyNextTheme = () => {
        document.documentElement.dataset.theme = next;
        try {
          window.localStorage.setItem("folio-theme", next);
        } catch {
          // Ignore storage write errors
        }
      };

      const prefersReduced = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      const doc = document as DocumentWithViewTransition;

      if (!doc.startViewTransition || prefersReduced) {
        applyNextTheme();
        return;
      }

      const x =
        typeof origin?.clientX === "number" && origin.clientX > 0
          ? origin.clientX
          : window.innerWidth - 48;
      const y =
        typeof origin?.clientY === "number" && origin.clientY > 0
          ? origin.clientY
          : 32;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
      );

      const transition = doc.startViewTransition(() => {
        applyNextTheme();
      });

      void transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 520,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              pseudoElement: "::view-transition-new(root)",
            },
          );
        })
        .catch(() => {
          // Ignore animation interruption on rapid clicks
        });
    },
    [],
  );

  function openHover(key: DropdownKey) {
    setOpenState((prev) => {
      if (prev && prev.key === key && prev.path === pathname && prev.pinned) {
        return prev;
      }
      return { key, path: pathname, pinned: false };
    });
  }

  function leaveHover(key: DropdownKey) {
    setOpenState((prev) => {
      if (!prev || prev.key !== key || prev.pinned) return prev;
      return null;
    });
  }

  function toggleDropdown(key: DropdownKey) {
    setOpenState((prev) => {
      const isCurrentlyOpen = prev && prev.key === key && prev.path === pathname;
      if (isCurrentlyOpen && !prev.pinned) {
        return { key, path: pathname, pinned: true };
      }
      if (isCurrentlyOpen && prev.pinned) {
        return null;
      }
      return { key, path: pathname, pinned: true };
    });
  }

  function closeMenu() {
    setOpenState(null);
  }

  return (
    <>
    <header
      className="site-header"
      data-scrolled={isScrolled ? "true" : "false"}
      data-hero={isHomeHeroPage ? "true" : "false"}
    >
      <div className="site-header-inner">
        <Link
          href="/"
          className="site-wordmark"
          data-brand-mode={showMonogram ? "monogram" : "full"}
          aria-label={`${title} — 返回首页`}
        >
          <span className="site-wordmark-full" aria-hidden={showMonogram}>
            {signature.enabled ? (
              <HeroSignatureSvg
                text={title}
                config={signature}
                mode="full"
                strokeWidthOverride={headerStrokeWidth}
                animateOverride={false}
                decorative
                className="site-wordmark-sig-svg"
              />
            ) : (
              <>
                <span>{title}</span>
                <span className="site-wordmark-dot" aria-hidden="true" />
              </>
            )}
          </span>
          {isHomeHeroPage ? (
            <span className="site-wordmark-monogram" aria-hidden={!showMonogram}>
              {signature.enabled ? (
                <HeroSignatureSvg
                  text={title}
                  config={signature}
                  mode="monogram"
                  strokeWidthOverride={headerStrokeWidth}
                  className="site-wordmark-sig-svg"
                />
              ) : (
                <span className="site-wordmark-monogram-letter">
                  <span>{titleInitial}</span>
                  <span className="site-wordmark-dot" aria-hidden="true" />
                </span>
              )}
            </span>
          ) : null}
        </Link>

        <nav className="site-nav" aria-label="主导航">
          {headerItems.map((entry) => {
            if (entry.kind === "link") {
              const item = entry.tab;
              const isExternal = isExternalHref(item.href);
              const active = isTabActive(pathname, item.href);

              if (isExternal) {
                return (
                  <a
                    key={item.id}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="site-nav-link"
                  >
                    <NavTabIconSvg icon={item.icon} size={14} />
                    <span>{item.label}</span>
                  </a>
                );
              }

              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={`site-nav-link${active ? " active" : ""}`}
                >
                  <NavTabIconSvg icon={item.icon} size={14} />
                  <span>{item.label}</span>
                </Link>
              );
            }

            return (
              <div
                key="nav-collection"
                ref={collectionDropdownRef}
                className={`site-nav-dropdown${collectionOpen ? " open" : ""}`}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") openHover("collection");
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") leaveHover("collection");
                }}
              >
                <button
                  ref={collectionTriggerRef}
                  type="button"
                  className={`site-nav-link site-nav-dropdown-trigger${collectionHasActive || collectionOpen ? " active" : ""}`}
                  aria-expanded={collectionOpen}
                  aria-haspopup="menu"
                  onClick={() => toggleDropdown("collection")}
                >
                  <span>{entry.label}</span>
                  <svg
                    className="site-nav-dropdown-chevron"
                    width={11}
                    height={11}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                {collectionOpen ? (
                  <div className="site-nav-dropdown-menu-wrap">
                    <div
                      className="site-nav-dropdown-panel site-nav-more-panel"
                      role="menu"
                      aria-label={`${entry.label}栏目`}
                    >
                      <div className="site-nav-dropdown-list">
                        {entry.tabs.map((item) => {
                          const isExternal = isExternalHref(item.href);
                          const active = isTabActive(pathname, item.href);

                          if (isExternal) {
                            return (
                              <a
                                key={item.id}
                                role="menuitem"
                                href={item.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="site-nav-more-item"
                                onClick={closeMenu}
                              >
                                <span className="site-nav-more-item-main">
                                  <NavTabIconSvg icon={item.icon} size={14} />
                                  <span>{item.label}</span>
                                </span>
                              </a>
                            );
                          }

                          return (
                            <Link
                              key={item.id}
                              role="menuitem"
                              href={item.href}
                              className={`site-nav-more-item${active ? " active" : ""}`}
                              onClick={closeMenu}
                            >
                              <span className="site-nav-more-item-main">
                                <NavTabIconSvg icon={item.icon} size={14} />
                                <span>{item.label}</span>
                              </span>
                              {active ? (
                                <span
                                  className="site-nav-more-dot"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}

          {showExternalMenu ? (
            <div
              ref={extDropdownRef}
              className={`site-nav-dropdown${extOpen ? " open" : ""}`}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") openHover("external");
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === "mouse") leaveHover("external");
              }}
            >
              <button
                ref={extTriggerRef}
                type="button"
                className={`site-nav-link site-nav-dropdown-trigger${extOpen ? " active" : ""}`}
                aria-expanded={extOpen}
                aria-haspopup="menu"
                onClick={() => toggleDropdown("external")}
              >
                <NavTabIconSvg icon={externalLinks.config.icon} size={14} />
                <span>{externalLinks.config.label}</span>
                <svg
                  className="site-nav-dropdown-chevron"
                  width={11}
                  height={11}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {extOpen ? (
                <div className="site-nav-dropdown-menu-wrap">
                  <div
                    className="site-nav-dropdown-panel"
                    role="menu"
                    aria-label={externalLinks.config.label}
                  >
                    {groupedLinks.groups.map((group, groupIndex) => (
                      <div
                        key={group.name || `group-${groupIndex}`}
                        className="site-nav-dropdown-group"
                      >
                        {groupedLinks.hasGroups ? (
                          <div className="site-nav-dropdown-group-label">
                            {group.name}
                          </div>
                        ) : null}

                        <div className="site-nav-dropdown-list">
                          {group.items.map((link) => (
                            <a
                              key={link.id}
                              role="menuitem"
                              href={link.url}
                              target={link.openInNewTab ? "_blank" : undefined}
                              rel={
                                link.openInNewTab
                                  ? "noopener noreferrer"
                                  : undefined
                              }
                              className="site-nav-dropdown-item"
                              onClick={closeMenu}
                            >
                              {link.icon !== "none" ? (
                                <span className="site-nav-dropdown-item-icon">
                                  <NavTabIconSvg icon={link.icon} size={14} />
                                </span>
                              ) : null}
                              <span className="site-nav-dropdown-item-body">
                                <span className="site-nav-dropdown-item-title">
                                  {link.title}
                                </span>
                                {link.description ? (
                                  <span className="site-nav-dropdown-item-desc">
                                    {link.description}
                                  </span>
                                ) : null}
                              </span>
                              {link.openInNewTab ? (
                                <svg
                                  className="site-nav-dropdown-item-arrow"
                                  width={12}
                                  height={12}
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth={1.75}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M7 17 17 7" />
                                  <path d="M7 7h10v10" />
                                </svg>
                              ) : null}
                            </a>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="site-nav-tools">
            {searchTab ? (
              <button
                type="button"
                className={`site-nav-search-btn${searchActive || paletteOpen ? " active" : ""}`}
                onClick={() => {
                  setOpenState(null);
                  setPaletteOpen(true);
                }}
                aria-label="打开快捷检索（⌘K）"
                aria-haspopup="dialog"
                aria-expanded={paletteOpen}
                title="快捷检索与导航（⌘K）"
              >
                <svg
                  width={15}
                  height={15}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.8-3.8" />
                </svg>
                <kbd className="site-nav-kbd">⌘K</kbd>
              </button>
            ) : null}

            <button
              type="button"
              className="site-nav-theme-btn"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                toggleTheme({
                  clientX: Math.round(rect.left + rect.width / 2),
                  clientY: Math.round(rect.top + rect.height / 2),
                });
              }}
              aria-label="切换亮色或暗色模式"
              title="切换亮色 / 暗色模式"
            >
              <svg
                className="theme-icon-moon"
                width={15}
                height={15}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
              <svg
                className="theme-icon-sun"
                width={15}
                height={15}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2" />
                <path d="M12 20v2" />
                <path d="m4.93 4.93 1.41 1.41" />
                <path d="m17.66 17.66 1.41 1.41" />
                <path d="M2 12h2" />
                <path d="M20 12h2" />
                <path d="m6.34 17.66-1.41 1.41" />
                <path d="m19.07 4.93-1.41 1.41" />
              </svg>
            </button>
          </div>
        </nav>
      </div>
    </header>
    {searchTab && paletteOpen ? (
      <CommandPalette
        open={paletteOpen}
        onClose={closePalette}
        navTabs={navTabs}
        onToggleTheme={toggleTheme}
      />
    ) : null}
    </>
  );
}
