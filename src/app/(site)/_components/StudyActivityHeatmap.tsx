"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import type {
  ActivityDayCell,
  ActivityHeatmapData,
} from "@/lib/activity-heatmap";

function formatCellReadout(cell: ActivityDayCell): string {
  if (cell.total === 0) {
    return `${cell.label} · 安静的一天`;
  }
  const parts: string[] = [];
  if (cell.posts > 0) parts.push(`${cell.posts} 篇文章`);
  if (cell.memos > 0) parts.push(`${cell.memos} 条动态`);
  return `${cell.label} · ${parts.join(" · ")}`;
}

export function StudyActivityHeatmap({ data }: { data: ActivityHeatmapData }) {
  const router = useRouter();
  const [hovered, setHovered] = useState<ActivityDayCell | null>(null);

  const summaryText =
    data.totalPosts + data.totalMemos > 0
      ? `近 ${data.weeks} 周 · ${data.totalPosts} 篇文 · ${data.totalMemos} 条动态`
      : `近 ${data.weeks} 周 · 等待落笔`;

  function handleCellClick(cell: ActivityDayCell) {
    if (cell.isFuture || cell.total <= 0) return;
    if (cell.posts > 0) {
      router.push("/archive");
    } else if (cell.memos > 0) {
      router.push("/memos");
    }
  }

  return (
    <section className="heatmap-widget" aria-label="书房创作印记热力图">
      <h2 className="section-heading">
        <span>书房印记</span>
        <Link href="/archive" className="section-more">
          时光归档 →
        </Link>
      </h2>

      <div
        className="heatmap-card"
        onMouseLeave={() => setHovered(null)}
      >
        <div
          className="heatmap-months"
          style={{ "--hm-cols": data.weeks } as CSSProperties}
          aria-hidden="true"
        >
          {data.monthMarkers.map((marker) => (
            <span
              key={`${marker.colIndex}-${marker.label}`}
              className="heatmap-month-label"
              style={{ gridColumnStart: marker.colIndex + 1 }}
            >
              {marker.label}
            </span>
          ))}
        </div>

        <div
          className="heatmap-grid"
          style={{ "--hm-cols": data.weeks } as CSSProperties}
          role="group"
          aria-label={`近 ${data.weeks} 周文章与动态记录`}
        >
          {data.cells.map((cell) => {
            const readout = formatCellReadout(cell);
            const interactive = !cell.isFuture && cell.total > 0;
            return (
              <button
                key={cell.date}
                type="button"
                className="heatmap-cell"
                data-level={cell.level}
                data-today={cell.isToday ? "true" : undefined}
                data-future={cell.isFuture ? "true" : undefined}
                data-interactive={interactive ? "true" : undefined}
                disabled={cell.isFuture}
                aria-label={readout}
                title={readout}
                onMouseEnter={() => {
                  if (!cell.isFuture) setHovered(cell);
                }}
                onFocus={() => {
                  if (!cell.isFuture) setHovered(cell);
                }}
                onBlur={() => setHovered(null)}
                onClick={() => handleCellClick(cell)}
              />
            );
          })}
        </div>

        <div className="heatmap-footer">
          <span className="heatmap-status" aria-live="polite">
            {hovered ? formatCellReadout(hovered) : summaryText}
          </span>
          <span className="heatmap-legend" aria-hidden="true">
            <span>少</span>
            <span className="heatmap-swatch" data-level="0" />
            <span className="heatmap-swatch" data-level="1" />
            <span className="heatmap-swatch" data-level="2" />
            <span className="heatmap-swatch" data-level="3" />
            <span className="heatmap-swatch" data-level="4" />
            <span>多</span>
          </span>
        </div>
      </div>
    </section>
  );
}
