"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { NavTabIconSvg } from "@/components/NavTabIconSvg";
import type {
  ExternalLinkDto,
  PublicExternalLinksView,
} from "@/server/modules/external-links/contracts";
import type { NavTabItem } from "@/server/modules/settings/contracts";

interface ExternalLinkGroup {
  name: string;
  items: ExternalLinkDto[];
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
}: {
  title: string;
  navTabs: NavTabItem[];
  externalLinks: PublicExternalLinksView;
}) {
  const pathname = usePathname();
  const visibleTabs = navTabs.filter((tab) => tab.enabled);
  const showExternalMenu =
    externalLinks.config.enabled && externalLinks.items.length > 0;

  const [openPath, setOpenPath] = useState<string | null>(null);
  const [menuPinned, setMenuPinned] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuOpen = openPath === pathname;

  const groupedLinks = useMemo(
    () => groupExternalLinks(externalLinks.items),
    [externalLinks.items],
  );

  // Close menu on outside pointerdown or Escape key
  useEffect(() => {
    if (!menuOpen) return;

    function onPointerDown(e: PointerEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setOpenPath(null);
        setMenuPinned(false);
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenPath(null);
        setMenuPinned(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  function closeMenu() {
    setOpenPath(null);
    setMenuPinned(false);
  }

  function onTriggerClick() {
    if (menuOpen && !menuPinned) {
      setMenuPinned(true);
      return;
    }
    const next = !menuOpen;
    setOpenPath(next ? pathname : null);
    setMenuPinned(next);
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="site-wordmark">
          <span>{title}</span>
          <span className="site-wordmark-dot" aria-hidden="true" />
        </Link>

        <nav className="site-nav" aria-label="主导航">
          {visibleTabs.map((item) => {
            const isExternal =
              item.href.startsWith("http://") ||
              item.href.startsWith("https://");
            const active =
              !isExternal &&
              (pathname === item.href ||
                (item.href !== "/" && pathname.startsWith(`${item.href}/`)));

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
          })}

          {showExternalMenu ? (
            <div
              ref={dropdownRef}
              className={`site-nav-dropdown${menuOpen ? " open" : ""}`}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") {
                  setOpenPath(pathname);
                }
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === "mouse" && !menuPinned) {
                  setOpenPath(null);
                }
              }}
            >
              <button
                ref={triggerRef}
                type="button"
                className={`site-nav-link site-nav-dropdown-trigger${menuOpen ? " active" : ""}`}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={onTriggerClick}
              >
                <NavTabIconSvg icon={externalLinks.config.icon} size={14} />
                <span>{externalLinks.config.label}</span>
                <svg
                  className="site-nav-dropdown-chevron"
                  width={12}
                  height={12}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {menuOpen ? (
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
        </nav>
      </div>
    </header>
  );
}
