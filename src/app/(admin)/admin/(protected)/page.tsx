import Link from "next/link";
import { PenLine, Settings } from "lucide-react";
import { formatDateTime } from "@/lib/admin-api";
import { getAuditService } from "@/server/modules/audit";
import { getCommentsService } from "@/server/modules/comments";
import { getImagebedService } from "@/server/modules/imagebed";
import { getMediaService } from "@/server/modules/media";
import { getMemosService } from "@/server/modules/memos";
import { getPostsService } from "@/server/modules/posts";
import { getReactionsService } from "@/server/modules/reactions";

export const dynamic = "force-dynamic";

const KIND_LABELS: Record<string, string> = {
  post: "长文",
  note: "笔记",
  page: "独立页",
};

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  published: { label: "已发布", cls: "admin-badge admin-badge-ok" },
  draft: { label: "草稿", cls: "admin-badge" },
  scheduled: { label: "定时", cls: "admin-badge admin-badge-warn" },
  archived: { label: "归档", cls: "admin-badge" },
};

export default function AdminDashboardPage() {
  const postsService = getPostsService();
  const stats = postsService.getDashboardStats();
  const siteViews = getReactionsService().getSiteViewStats();
  const memoTotal = getMemosService().listAdmin({ page: 1, size: 1 }).total;
  const commentsOverview = getCommentsService().listAdmin({ limit: 1 });
  const recentPosts = postsService.listAdmin({ page: 1, size: 8 });
  const mediaTotal = getMediaService().list({ page: 1, size: 1 }).total;
  const imagebed = getImagebedService().getSettings();
  const recentAudits = getAuditService().list({ page: 1, size: 8 });

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">仪表盘</h1>
          <p className="admin-subtitle">内容规模、阅读互动与系统运行状态总览</p>
        </div>
        <div className="admin-actions">
          <Link href="/admin/settings" className="admin-btn">
            <Settings size={14} />
            <span>图床与设置</span>
          </Link>
          <Link href="/admin/posts/new" className="admin-btn admin-btn-primary">
            <PenLine size={14} />
            <span>写新内容</span>
          </Link>
        </div>
      </header>

      {!imagebed.enabled || !imagebed.secretConfigured ? (
        <div className="admin-banner admin-banner-warn">
          <span>
            自建 CloudFlare-ImgBed 图床尚未完成配置，图片上传暂不可用。
          </span>
          <Link href="/admin/settings" className="admin-btn admin-btn-sm">
            前往配置
          </Link>
        </div>
      ) : null}

      <section className="admin-stat-grid">
        <div className="admin-stat-card">
          <div className="admin-stat-label">已发布长文</div>
          <div className="admin-stat-value">{stats.publishedPosts}</div>
          <div className="admin-stat-hint">总计 {stats.totalPosts} 篇内容</div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-label">数字花园笔记</div>
          <div className="admin-stat-value">{stats.publishedNotes}</div>
          <div className="admin-stat-hint">草稿箱 {stats.draftCount} 篇</div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-label">累计字数</div>
          <div className="admin-stat-value">
            {stats.totalWords.toLocaleString()}
          </div>
          <div className="admin-stat-hint">
            {stats.categoryCount} 分类 · {stats.tagCount} 标签
          </div>
        </div>
        <Link href="/admin/analytics" className="admin-stat-card">
          <div className="admin-stat-label">全站访问 PV / UV</div>
          <div className="admin-stat-value">
            {siteViews.totalViews.toLocaleString()}
          </div>
          <div className="admin-stat-hint">
            累计 {siteViews.totalVisitors.toLocaleString()} 访客 · 今日{" "}
            {siteViews.todayViews.toLocaleString()} PV /{" "}
            {siteViews.todayVisitors.toLocaleString()} UV
          </div>
        </Link>
        <Link href="/admin/comments" className="admin-stat-card">
          <div className="admin-stat-label">碎碎念 / 待审评论</div>
          <div className="admin-stat-value">{memoTotal}</div>
          <div className="admin-stat-hint">
            待审评论 {commentsOverview.pendingCount} 条 · 文章赞{" "}
            {stats.totalLikes.toLocaleString()}
          </div>
        </Link>
        <div className="admin-stat-card">
          <div className="admin-stat-label">图床媒体</div>
          <div className="admin-stat-value">{mediaTotal}</div>
          <div className="admin-stat-hint">
            {imagebed.enabled
              ? `已接入 (${imagebed.uploadChannel})`
              : "未启用图床"}
          </div>
        </div>
      </section>

      <div className="admin-two-col">
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>最近更新内容</span>
            <Link href="/admin/posts" className="admin-btn admin-btn-sm">
              查看全部
            </Link>
          </h2>
          {recentPosts.items.length === 0 ? (
            <div className="admin-empty">
              暂无内容，点击右上角「写新内容」开始创作。
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>标题</th>
                    <th>类型</th>
                    <th>状态</th>
                    <th>更新时间</th>
                  </tr>
                </thead>
                <tbody>
                  {recentPosts.items.map((item) => {
                    const st = STATUS_LABELS[item.status] ?? {
                      label: item.status,
                      cls: "admin-badge",
                    };
                    return (
                      <tr key={item.id}>
                        <td>
                          <Link
                            href={`/admin/posts/${item.id}`}
                            style={{ fontWeight: 500 }}
                          >
                            {item.title}
                          </Link>
                        </td>
                        <td className="admin-nowrap">
                          {KIND_LABELS[item.kind] ?? item.kind}
                        </td>
                        <td>
                          <span className={st.cls}>{st.label}</span>
                        </td>
                        <td className="admin-num">
                          {formatDateTime(item.updatedAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>最近后台操作</span>
            <Link href="/admin/audit" className="admin-btn admin-btn-sm">
              审计日志
            </Link>
          </h2>
          {recentAudits.items.length === 0 ? (
            <div className="admin-empty">暂无后台写操作记录。</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>动作</th>
                    <th>资源</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {recentAudits.items.map((entry) => (
                    <tr key={entry.id}>
                      <td className="admin-mono" style={{ fontSize: 12 }}>
                        {entry.action}
                      </td>
                      <td>
                        <span className="admin-badge">{entry.resourceType}</span>
                      </td>
                      <td className="admin-num">
                        {formatDateTime(entry.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
