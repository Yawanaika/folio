"use client";

import { useRef, useState } from "react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import type { PaginatedAuditDto } from "@/server/modules/audit";

const RESOURCE_TYPES = [
  { value: "", label: "全部资源" },
  { value: "posts", label: "内容 (posts)" },
  { value: "categories", label: "分类 (categories)" },
  { value: "tags", label: "标签 (tags)" },
  { value: "media", label: "媒体 (media)" },
  { value: "imagebed", label: "图床 (imagebed)" },
  { value: "settings", label: "设置 (settings)" },
];

export function AuditClient({
  initialData,
}: {
  initialData: PaginatedAuditDto;
}) {
  const [data, setData] = useState<PaginatedAuditDto>(initialData);
  const [resourceType, setResourceType] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  async function load(nextPage: number, nextResource: string) {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(nextPage),
      size: "30",
    });
    if (nextResource) params.set("resourceType", nextResource);
    try {
      const res = await adminApi.get<PaginatedAuditDto>(
        `/api/admin/audit?${params.toString()}`,
      );
      if (reqId === reqIdRef.current) {
        setData(res);
        setPage(nextPage);
      }
    } catch (err) {
      if (reqId === reqIdRef.current) {
        setError(getApiErrorMessage(err, "加载审计日志失败"));
      }
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">审计日志</h1>
          <p className="admin-subtitle">
            所有管理后台写操作均由 HTTP 统一层自动记录
          </p>
        </div>
      </header>

      {error ? (
        <div className="admin-banner admin-banner-error">
          <span>{error}</span>
        </div>
      ) : null}

      <div className="admin-card">
        <div className="admin-toolbar">
          <select
            className="admin-select"
            style={{ width: 180 }}
            value={resourceType}
            onChange={(e) => {
              const next = e.target.value;
              setResourceType(next);
              void load(1, next);
            }}
          >
            {RESOURCE_TYPES.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <span className="admin-help" style={{ marginLeft: "auto" }}>
            {loading ? "加载中…" : `共 ${data.total} 条记录`}
          </span>
        </div>

        {data.items.length === 0 ? (
          <div className="admin-empty">暂无审计日志记录。</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>操作者</th>
                  <th>动作</th>
                  <th>资源类型</th>
                  <th>资源 ID</th>
                  <th>时间</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td className="admin-num">#{item.id}</td>
                    <td className="admin-mono" style={{ fontSize: 12 }}>
                      {item.actorUsername ?? "system"}
                    </td>
                    <td className="admin-mono" style={{ fontSize: 12 }}>
                      {item.action}
                    </td>
                    <td>
                      <span className="admin-badge">{item.resourceType}</span>
                    </td>
                    <td className="admin-mono" style={{ fontSize: 12 }}>
                      {item.resourceId || "—"}
                    </td>
                    <td className="admin-num">
                      {formatDateTime(item.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data.totalPages > 1 ? (
          <div className="admin-pagination">
            <span>
              第 {data.page} / {data.totalPages} 页
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={page <= 1 || loading}
                onClick={() => void load(page - 1, resourceType)}
              >
                上一页
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={page >= data.totalPages || loading}
                onClick={() => void load(page + 1, resourceType)}
              >
                下一页
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
