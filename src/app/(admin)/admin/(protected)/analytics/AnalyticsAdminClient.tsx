"use client";

import { useState } from "react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import type { SiteAnalyticsSummary } from "@/server/modules/reactions/contracts";

const WINDOW_OPTIONS = [7, 14, 30] as const;

const DEVICE_LABELS: Record<string, string> = {
  desktop: "桌面端",
  mobile: "移动端",
  tablet: "平板",
};

export function AnalyticsAdminClient({
  initialSummary,
}: {
  initialSummary: SiteAnalyticsSummary;
}) {
  const [summary, setSummary] = useState<SiteAnalyticsSummary>(initialSummary);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function switchWindow(days: number) {
    setLoading(true);
    setError(null);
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

  const maxDailyViews = Math.max(
    1,
    ...summary.daily.map((d) => Math.max(d.views, d.visitors)),
  );
  const totalDeviceViews = Math.max(
    1,
    summary.devices.reduce((acc, item) => acc + item.views, 0),
  );

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">轻量访问统计</h1>
          <p className="admin-subtitle">
            无 Cookie、隐私友好的站内访问趋势、热门页面、来源域名与终端分布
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
          <div className="admin-stat-label">近 {summary.days} 天总命中</div>
          <div className="admin-stat-value">
            {summary.rangeHits.toLocaleString("zh-CN")}
          </div>
          <div className="admin-stat-hint">含同日重复刷新页面的请求</div>
        </div>
      </section>

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">
          <span>近 {summary.days} 天访问趋势</span>
          <span className="admin-help">深色柱：PV · 朱红柱：UV</span>
        </h2>

        <div className="admin-analytics-chart">
          {summary.daily.map((point) => {
            const pvPct = Math.round((point.views / maxDailyViews) * 100);
            const uvPct = Math.round((point.visitors / maxDailyViews) * 100);
            return (
              <div
                key={point.day}
                className="admin-analytics-col"
                title={`${point.day}\nPV: ${point.views}\nUV: ${point.visitors}\n总命中: ${point.hits}`}
              >
                <div className="admin-analytics-bars">
                  <span
                    className="admin-analytics-bar pv"
                    style={{ height: `${Math.max(pvPct, point.views > 0 ? 4 : 0)}%` }}
                  />
                  <span
                    className="admin-analytics-bar uv"
                    style={{ height: `${Math.max(uvPct, point.visitors > 0 ? 4 : 0)}%` }}
                  />
                </div>
                <span className="admin-analytics-day">
                  {point.day.slice(5)}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <div className="admin-two-col">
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
            <h2 className="admin-card-title">访问来源（近 {summary.days} 天）</h2>
            {summary.topReferrers.length === 0 ? (
              <div className="admin-empty">暂无来源数据。</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>来源域名</th>
                      <th style={{ textAlign: "right" }}>PV</th>
                      <th style={{ textAlign: "right" }}>UV</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.topReferrers.map((r) => (
                      <tr key={r.host}>
                        <td className="admin-mono" style={{ fontSize: 12 }}>
                          {r.host}
                        </td>
                        <td className="admin-num" style={{ textAlign: "right" }}>
                          {r.views}
                        </td>
                        <td className="admin-num" style={{ textAlign: "right" }}>
                          {r.visitors}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
    </div>
  );
}
