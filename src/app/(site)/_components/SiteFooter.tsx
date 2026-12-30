"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { splitSiteNavTabs } from "@/lib/nav-tabs";
import type { NavTabItem } from "@/server/modules/settings/contracts";
import { isExternalHref } from "./format";
import { StudyAmbienceSwitcher } from "./StudyAmbienceSwitcher";

const SHANGHAI_YEAR_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
});

export function SiteFooter({
  title,
  author,
  navTabs,
  initialTotalViews,
  initialTotalVisitors = 0,
}: {
  title: string;
  author: string;
  navTabs: NavTabItem[];
  initialTotalViews: number;
  initialTotalVisitors?: number;
}) {
  const pathname = usePathname();
  const [totalViews, setTotalViews] = useState(initialTotalViews);
  const [totalVisitors, setTotalVisitors] = useState(initialTotalVisitors);
  const trackedPathsRef = useRef<Set<string>>(new Set());
  const sentReferrerRef = useRef(false);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    if (trackedPathsRef.current.has(pathname)) return;
    trackedPathsRef.current.add(pathname);

    const referrer =
      !sentReferrerRef.current && typeof document !== "undefined"
        ? document.referrer || ""
        : "";
    sentReferrerRef.current = true;

    let cancelled = false;
    const sendBeaconView = () => {
      if (cancelled) return;
      void fetch("/api/stats/views", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: pathname, referrer }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            payload: {
              totalViews?: number;
              totalVisitors?: number;
              data?: { totalViews?: number; totalVisitors?: number };
            } | null,
          ) => {
            const nextTotal =
              typeof payload?.totalViews === "number"
                ? payload.totalViews
                : payload?.data?.totalViews;
            const nextVisitors =
              typeof payload?.totalVisitors === "number"
                ? payload.totalVisitors
                : payload?.data?.totalVisitors;
            if (!cancelled && typeof nextTotal === "number") {
              setTotalViews(nextTotal);
            }
            if (!cancelled && typeof nextVisitors === "number") {
              setTotalVisitors(nextVisitors);
            }
          },
        )
        .catch(() => {
          // Ignore transient network errors for passive analytics
        });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | null = null;
    let timeoutId: number | null = null;
    if (typeof win.requestIdleCallback === "function") {
      idleId = win.requestIdleCallback(sendBeaconView, { timeout: 1500 });
    } else {
      timeoutId = window.setTimeout(sendBeaconView, 800);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [pathname]);

  const year = Number(SHANGHAI_YEAR_FMT.format(new Date()));
  const displayOwner = author.trim() || title.trim() || "Folio";
  const { footerTabs } = splitSiteNavTabs(navTabs);
  const hasRss = footerTabs.some((t) => t.href === "/rss.xml");
  const hasAdmin = footerTabs.some((t) => t.href === "/admin");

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
            访问{" "}
            <span className="site-footer-views-num">
              {totalViews.toLocaleString("zh-CN")}
            </span>
            {totalVisitors > 0 ? (
              <>
                {" · "}访客{" "}
                <span className="site-footer-views-num">
                  {totalVisitors.toLocaleString("zh-CN")}
                </span>
              </>
            ) : null}
          </span>
        </div>
        <div className="site-footer-links">
          <StudyAmbienceSwitcher />
          <span className="site-footer-ambience-sep" aria-hidden="true" />
          {footerTabs.map((item) => {
            const isExternal = isExternalHref(item.href);
            if (isExternal || item.href === "/rss.xml" || item.href === "/sitemap.xml") {
              return (
                <a
                  key={item.id}
                  href={item.href}
                  target={isExternal ? "_blank" : undefined}
                  rel={isExternal ? "noopener noreferrer" : undefined}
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
          {!hasRss ? <a href="/rss.xml">RSS</a> : null}
          {!hasAdmin ? <Link href="/admin">编辑部</Link> : null}
        </div>
      </div>
    </footer>
  );
}
