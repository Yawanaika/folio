"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRightLeft, Trash2 } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import type { SiteAnalyticsSummary } from "@/server/modules/reactions/contracts";

const WINDOW_OPTIONS = [7, 14, 30, 90] as const;

const DEVICE_LABELS: Record<string, string> = {
  desktop: "桌面端",
  mobile: "移动端",
  tablet: "平板",
};

function buildSvgPolyline(
  values: number[],
  width: number,
  height: number,
  padX: number,
  padY: number,
  maxVal: number,
): string {
  const n = values.length;
  if (n === 0) return "";
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  return values
    .map((v, i) => {
      const x = n === 1 ? padX + plotW / 2 : padX + (i / (n - 1)) * plotW;
      const y = padY + plotH - (v / maxVal) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function AnalyticsAdminClient({
  initialSummary,
}: {
  initialSummary: SiteAnalyticsSummary;
}) {
  const [summary, setSummary] = useState<SiteAnalyticsSummary>(initialSummary);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function switchWindow(days: number) {
    setLoading(true);
    setError(null);
    setHoveredIdx(null);
    try {
      const next = await adminApi.get<SiteAnalyticsSummary>(
        `/api/admin/analytics?days=${days}`,
      );
      setSummary(next);
    } catch (err) {
      setError(getApiErrorMessage(err, "加载统计失败"));
    } finally {
      setLoading(false);
    }
  }

  async function dismissNotFound(id?: number) {
    if (
      id === undefined &&
      !window.confirm("确认清空全部 404 死链记录？")
    ) {
      return;
    }
    setError(null);
    try {
      await adminApi.delete(
        id !== undefined
          ? `/api/admin/analytics/not-found?id=${id}`
          : "/api/admin/analytics/not-found",
      );
      setSummary((prev) => ({
        ...prev,
        topNotFound:
          id !== undefined
            ? (prev.topNotFound ?? []).filter((item) => item.id !== id)
            : [],
      }));
    } catch (err) {
      setError(getApiErrorMessage(err, "清理 404 记录失败"));
    }
  }

  const maxDailyViews = Math.max(
    1,
    ...summary.daily.map((d) => Math.max(d.views, d.visitors)),
  );
  const totalDeviceViews = Math.max(
    1,
    summary.devices.reduce((acc, item) => acc + item.views, 0),
  );
  const totalReferrerViews = Math.max(
    1,
    summary.topReferrers.reduce((acc, item) => acc + item.views, 0),
  );

  const svgW = 760;
  const svgH = 210;
  const padX = 28;
  const padY = 20;
  const pvPoints = buildSvgPolyline(
    summary.daily.map((d) => d.views),
    svgW,
    svgH,
    padX,
    padY,
    maxDailyViews,
  );
  const uvPoints = buildSvgPolyline(
    summary.daily.map((d) => d.visitors),
    svgW,
    svgH,
    padX,
    padY,
    maxDailyViews,
  );
  const pvAreaPath = pvPoints
    ? `M ${padX},${svgH - padY} L ${pvPoints.replaceAll(" ", " L ")} L ${svgW - padX},${svgH - padY} Z`
    : "";

  const activePoint =
    hoveredIdx !== null ? summary.daily[hoveredIdx] ?? null : null;
  const notFoundItems = summary.topNotFound ?? [];

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">轻量访问统计</h1>
          <p className="admin-subtitle">
            无 Cookie、隐私友好的站内趋势曲线、来源域名占比、热门页面与 404 死链监控
          </p>
        </div>
        <div className="admin-actions">
          {WINDOW_OPTIONS.map((d) => (
            <button
              key={d}
              type="button"
              className={`admin-btn admin-btn-sm${summary.days === d ? " admin-btn-primary" : ""}`}
              disabled={loading}
              onClick={() => void switchWindow(d)}
            >
              近 {d} 天
            </button>
          ))}
        </div>
      </header>

      {error ? (
        <div className="admin-banner admin-banner-error">
          <span>{error}</span>
        </div>
      ) : null}

      <section className="admin-stat-grid">
        <div className="admin-stat-card">
          <div className="admin-stat-label">累计有效访问 (PV)</div>
          <div className="admin-stat-value">
            {summary.totalViews.toLocaleString("zh-CN")}
          </div>
          <div className="admin-stat-hint">
            近 {summary.days} 天 {summary.rangeViews.toLocaleString("zh-CN")} PV
          </div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-label">累计独立访客 (UV)</div>
          <div className="admin-stat-value">
            {summary.totalVisitors.toLocaleString("zh-CN")}
          </div>
          <div className="admin-stat-hint">
            近 {summary.days} 天 {summary.rangeVisitors.toLocaleString("zh-CN")} UV
          </div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-label">今日访问 (PV / UV)</div>
          <div className="admin-stat-value">
            {summary.todayViews.toLocaleString("zh-CN")} /{" "}
            {summary.todayVisitors.toLocaleString("zh-CN")}
          </div>
          <div className="admin-stat-hint">按路径与日访客去重统计</div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-label">已记录 404 路径</div>
          <div className="admin-stat-value">{notFoundItems.length}</div>
          <div className="admin-stat-hint">
            近 {summary.days} 天总命中 {summary.rangeHits.toLocaleString("zh-CN")}
          </div>
        </div>
      </section>

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">
          <span>近 {summary.days} 天访问趋势</span>
          <span className="admin-help">
            {activePoint
              ? `${activePoint.day} · PV ${activePoint.views} · UV ${activePoint.visitors} · 总命中 ${activePoint.hits}`
              : "深墨线：PV · 朱红线：UV（悬停节点查看当日详情）"}
          </span>
        </h2>

        <div style={{ width: "100%", overflowX: "auto" }}>
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            style={{ width: "100%", height: 220, display: "block" }}
            role="img"
            aria-label={`近 ${summary.days} 天 PV 与 UV 访问趋势折线图`}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padY + (svgH - padY * 2) * (1 - ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padX}
                    y1={y}
                    x2={svgW - padX}
                    y2={y}
                    stroke="var(--border)"
                    strokeDasharray={ratio === 0 ? undefined : "3 3"}
                  />
                  {ratio === 1 || ratio === 0.5 ? (
                    <text
                      x={padX - 4}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="10"
                      fill="var(--ink-muted)"
                    >
                      {Math.round(maxDailyViews * ratio)}
                    </text>
                  ) : null}
                </g>
              );
            })}

            {pvAreaPath ? (
              <path d={pvAreaPath} fill="var(--ink)" fillOpacity="0.06" />
            ) : null}
            {pvPoints ? (
              <polyline
                points={pvPoints}
                fill="none"
                stroke="var(--ink)"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            ) : null}
            {uvPoints ? (
              <polyline
                points={uvPoints}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            ) : null}

            {summary.daily.map((pt, idx) => {
              const n = summary.daily.length;
              const x =
                n === 1
                  ? svgW / 2
                  : padX + (idx / (n - 1)) * (svgW - padX * 2);
              const yPv =
                padY +
                (svgH - padY * 2) * (1 - pt.views / maxDailyViews);
              const yUv =
                padY +
                (svgH - padY * 2) * (1 - pt.visitors / maxDailyViews);
              const step = n > 30 ? 10 : n > 14 ? 5 : 2;
              const showLabel = idx === 0 || idx === n - 1 || idx % step === 0;
              return (
                <g key={pt.day} onMouseEnter={() => setHoveredIdx(idx)}>
                  <rect
                    x={x - Math.max(4, (svgW - padX * 2) / Math.max(1, n * 2))}
                    y={padY}
                    width={Math.max(8, (svgW - padX * 2) / Math.max(1, n))}
                    height={svgH - padY * 2}
                    fill="transparent"
                  />
                  {hoveredIdx === idx ? (
                    <line
                      x1={x}
                      y1={padY}
                      x2={x}
                      y2={svgH - padY}
                      stroke="var(--border-strong)"
                    />
                  ) : null}
                  {n <= 31 || hoveredIdx === idx ? (
                    <>
                      <circle
                        cx={x}
                        cy={yPv}
                        r={hoveredIdx === idx ? 4 : 2.3}
                        fill="var(--ink)"
                      />
                      <circle
                        cx={x}
                        cy={yUv}
                        r={hoveredIdx === idx ? 4 : 2.3}
                        fill="var(--accent)"
                      />
                    </>
                  ) : null}
                  {showLabel ? (
                    <text
                      x={x}
                      y={svgH - 4}
                      textAnchor="middle"
                      fontSize="10"
                      fill="var(--ink-muted)"
                    >
                      {pt.day.slice(5)}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      <div className="admin-two-col" style={{ marginBottom: 20 }}>
        <section className="admin-card">
          <h2 className="admin-card-title">热门页面（近 {summary.days} 天）</h2>
          {summary.topPages.length === 0 ? (
            <div className="admin-empty">暂无访问数据。</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>路径</th>
                    <th style={{ textAlign: "right" }}>PV</th>
                    <th style={{ textAlign: "right" }}>UV</th>
                    <th style={{ textAlign: "right" }}>总命中</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.topPages.map((p) => (
                    <tr key={p.path}>
                      <td className="admin-mono" style={{ fontSize: 12 }}>
                        {p.path}
                      </td>
                      <td className="admin-num" style={{ textAlign: "right" }}>
                        {p.views}
                      </td>
                      <td className="admin-num" style={{ textAlign: "right" }}>
                        {p.visitors}
                      </td>
                      <td className="admin-num" style={{ textAlign: "right" }}>
                        {p.hits}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="admin-card">
            <h2 className="admin-card-title">访问来源域名（近 {summary.days} 天）</h2>
            {summary.topReferrers.length === 0 ? (
              <div className="admin-empty">暂无来源数据。</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {summary.topReferrers.map((r) => {
                  const pct = Math.round((r.views / totalReferrerViews) * 100);
                  return (
                    <div key={r.host} className="admin-device-row">
                      <div className="admin-device-head">
                        <span className="admin-mono" style={{ fontSize: 12 }}>
                          {r.host}
                        </span>
                        <span className="admin-mono" style={{ fontSize: 12 }}>
                          {r.views} PV / {r.visitors} UV ({pct}%)
                        </span>
                      </div>
                      <div className="admin-device-track">
                        <div
                          className="admin-device-fill"
                          style={{ width: `${Math.max(pct, r.views > 0 ? 2 : 0)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="admin-card">
            <h2 className="admin-card-title">终端分布（近 {summary.days} 天）</h2>
            {summary.devices.length === 0 ? (
              <div className="admin-empty">暂无终端数据。</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {summary.devices.map((item) => {
                  const pct = Math.round((item.views / totalDeviceViews) * 100);
                  return (
                    <div key={item.device} className="admin-device-row">
                      <div className="admin-device-head">
                        <span>{DEVICE_LABELS[item.device] ?? item.device}</span>
                        <span className="admin-mono">
                          {item.views} PV ({pct}%)
                        </span>
                      </div>
                      <div className="admin-device-track">
                        <div
                          className="admin-device-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <section className="admin-card">
        <h2 className="admin-card-title">
          <span>404 死链排行榜</span>
          {notFoundItems.length > 0 ? (
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-danger"
              onClick={() => void dismissNotFound()}
            >
              清空记录
            </button>
          ) : null}
        </h2>
        {notFoundItems.length === 0 ? (
          <div className="admin-empty">
            暂无 404 死链记录。访客命中不存在的前台页面时会自动汇总于此，便于一键配置 301 重定向。
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>失效路径</th>
                  <th style={{ textAlign: "right" }}>命中次数</th>
                  <th>最近来源</th>
                  <th>最近命中</th>
                  <th style={{ textAlign: "right" }}>修复</th>
                </tr>
              </thead>
              <tbody>
                {notFoundItems.map((item) => (
                  <tr key={item.id}>
                    <td className="admin-mono" style={{ fontSize: 12 }}>
                      {item.path}
                    </td>
                    <td className="admin-num" style={{ textAlign: "right" }}>
                      {item.hitCount}
                    </td>
                    <td className="admin-mono" style={{ fontSize: 12 }}>
                      {item.lastReferrerHost || "直接访问"}
                    </td>
                    <td className="admin-num">
                      {formatDateTime(item.lastSeenAt)}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <Link
                          href={`/admin/redirects?source=${encodeURIComponent(item.path)}`}
                          className="admin-btn admin-btn-sm"
                        >
                          <ArrowRightLeft size={12} />
                          <span>建 301</span>
                        </Link>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          onClick={() => void dismissNotFound(item.id)}
                          aria-label="删除此条记录"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
