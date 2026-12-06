"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  splitSiteNavTabs,
  type NavTabItem,
} from "@/server/modules/settings/contracts";

export function SiteFooter({
  title,
  author,
  navTabs,
  initialTotalViews,
}: {
  title: string;
  author: string;
  navTabs: NavTabItem[];
  initialTotalViews: number;
}) {
  const pathname = usePathname();
  const [totalViews, setTotalViews] = useState(initialTotalViews);
  const trackedPathsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    if (trackedPathsRef.current.has(pathname)) return;
    trackedPathsRef.current.add(pathname);

    let cancelled = false;
    void fetch("/api/stats/views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pathname }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          payload: {
            totalViews?: number;
            data?: { totalViews?: number };
          } | null,
        ) => {
          const nextTotal =
            typeof payload?.totalViews === "number"
              ? payload.totalViews
              : payload?.data?.totalViews;
          if (!cancelled && typeof nextTotal === "number") {
            setTotalViews(nextTotal);
          }
        },
      )
      .catch(() => {
        // Ignore transient network errors for passive analytics
      });

    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const year = new Date().getFullYear();
  const displayOwner = author.trim() || title.trim() || "Folio";
  const { moreTabs } = splitSiteNavTabs(navTabs);
  const hasRss = moreTabs.some((t) => t.href === "/rss.xml");
  const hasAdmin = moreTabs.some((t) => t.href === "/admin");

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-meta">
          <span>
            © {year} {displayOwner}
          </span>
          <span className="site-footer-sep" aria-hidden="true">
            ·
          </span>
          <span className="site-footer-views">
            浏览量{" "}
            <span className="site-footer-views-num">
              {totalViews.toLocaleString()}
            </span>
          </span>
        </div>
        <div className="site-footer-links">
          {moreTabs.map((item) => {
            const isExternal =
              item.href.startsWith("http://") ||
              item.href.startsWith("https://");
            if (isExternal) {
              return (
                <a
                  key={item.id}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {item.label}
                </a>
              );
            }
            return (
              <Link key={item.id} href={item.href}>
                {item.label}
              </Link>
            );
          })}
          {!hasRss ? <Link href="/rss.xml">RSS</Link> : null}
          {!hasAdmin ? <Link href="/admin">编辑部</Link> : null}
        </div>
      </div>
    </footer>
  );
}
