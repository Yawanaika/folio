"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

interface WanderPayload {
  href?: string;
  title?: string;
  label?: string;
}

export function RandomWanderCard() {
  const router = useRouter();
  const pathname = usePathname();
  const [wandering, setWandering] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  async function handleWander() {
    if (wandering) return;
    setWandering(true);
    try {
      const qs = pathname
        ? `?exclude=${encodeURIComponent(pathname)}`
        : "";
      const res = await fetch(`/api/random${qs}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) {
        router.push("/posts");
        return;
      }
      const data = (await res.json()) as WanderPayload;
      if (typeof data.href === "string" && data.href.startsWith("/")) {
        router.push(data.href);
      } else {
        router.push("/posts");
      }
    } catch {
      router.push("/posts");
    } finally {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(() => {
        resetTimerRef.current = null;
        setWandering(false);
      }, 380);
    }
  }

  return (
    <section className="wander-widget" aria-label="随手翻一页随机漫游">
      <div className="wander-card">
        <div className="wander-kicker" aria-hidden="true">
          <span className="wander-dot" />
          <span>SERENDIPITY · 随机漫游</span>
        </div>
        <p className="wander-desc">
          不知道先读什么？随手翻开书房里的一篇旧文、日常切片或光影记录。
        </p>
        <button
          type="button"
          className="wander-btn"
          onClick={() => void handleWander()}
          disabled={wandering}
          data-loading={wandering ? "true" : "false"}
        >
          <svg
            className="wander-icon"
            width={14}
            height={14}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22" />
            <path d="m18 2 4 4-4 4" />
            <path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" />
            <path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" />
            <path d="m18 14 4 4-4 4" />
          </svg>
          <span>{wandering ? "正在翻页…" : "随手翻一页"}</span>
          <span className="wander-arrow" aria-hidden="true">
            →
          </span>
        </button>
      </div>
    </section>
  );
}
