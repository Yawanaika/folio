"use client";

import Link from "next/link";
import { useState } from "react";
import type {
  AnimeItemDto,
  AnimeNowWatchingSnippet,
} from "@/server/modules/anime/contracts";

function NowAnimeThumb({ item }: { item: AnimeItemDto }) {
  const [stage, setStage] = useState<0 | 1 | 2>(item.coverUrl ? 0 : 2);
  const src =
    stage === 0
      ? item.coverUrl
      : stage === 1
        ? item.coverFallbackUrl || ""
        : "";

  if (stage === 2 || !src) {
    return (
      <div className="now-anime-thumb is-fallback" aria-hidden="true">
        {item.displayTitle.trim().slice(0, 1).toUpperCase() || "A"}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={item.displayTitle}
      className="now-anime-thumb"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => {
        if (
          stage === 0 &&
          item.coverFallbackUrl &&
          item.coverFallbackUrl !== item.coverUrl
        ) {
          setStage(1);
        } else {
          setStage(2);
        }
      }}
    />
  );
}

export function NowAnimeWatchingSection({
  snippet,
}: {
  snippet: AnimeNowWatchingSnippet;
}) {
  if (!snippet.enabled || snippet.items.length === 0) {
    return null;
  }

  return (
    <section
      className="now-section-card now-anime-card"
      aria-label="正在追番"
    >
      <header className="now-section-head">
        <div className="now-anime-head-left">
          <h2 className="now-section-title">正在追番</h2>
          <span className="now-section-sub">
            BANGUMI · WATCHING ({snippet.totalWatching})
          </span>
        </div>
        <Link href="/anime" className="now-anime-more-link">
          番剧藏馆 →
        </Link>
      </header>

      <div className="now-anime-grid">
        {snippet.items.map((item) => {
          const pct =
            item.eps > 0
              ? Math.max(0, Math.min(100, Math.round((item.epStatus / item.eps) * 100)))
              : null;
          const progressLabel =
            item.eps > 0
              ? `EP ${item.epStatus} / ${item.eps}`
              : item.epStatus > 0
                ? `EP ${item.epStatus}`
                : "追番中";

          return (
            <a
              key={item.subjectId}
              href={item.subjectUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="now-anime-item"
            >
              <NowAnimeThumb item={item} />
              <div className="now-anime-body">
                <div className="now-anime-title-row">
                  <span className="now-anime-title">{item.displayTitle}</span>
                  {item.userRate > 0 ? (
                    <span className="now-anime-rate">★ {item.userRate}</span>
                  ) : null}
                </div>
                <div className="now-anime-meta">
                  <span>{progressLabel}</span>
                  {item.airYear ? <span>· {item.airYear}</span> : null}
                </div>
                {pct !== null ? (
                  <div className="now-anime-bar" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                ) : null}
                {item.effectiveNote ? (
                  <p className="now-anime-note">{item.effectiveNote}</p>
                ) : null}
              </div>
            </a>
          );
        })}
      </div>
    </section>
  );
}
