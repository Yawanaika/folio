export const POST_KIND_LABELS: Record<string, string> = {
  post: "长文",
  note: "笔记",
  page: "独立页",
};

export const POST_STATUS_META: Record<string, { label: string; cls: string }> =
  {
    published: { label: "已发布", cls: "admin-badge admin-badge-ok" },
    draft: { label: "草稿", cls: "admin-badge" },
    scheduled: { label: "定时", cls: "admin-badge admin-badge-warn" },
    archived: { label: "归档", cls: "admin-badge" },
  };

export function resolveAdminBrandStrokeWidth(strokeWidth: number): number {
  return Number(Math.max(strokeWidth, 3.6).toFixed(2));
}
