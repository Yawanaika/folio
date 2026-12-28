import Link from "next/link";
import { PenLine, Settings } from "lucide-react";
import { formatDateTime } from "@/lib/admin-api";
import { getAuditService } from "@/server/modules/audit";
import { getSystemHealthOverview } from "@/server/modules/backup";
import { getCommentsService } from "@/server/modules/comments";
import { getImagebedService } from "@/server/modules/imagebed";
import { getMediaService } from "@/server/modules/media";
import { getMemosService } from "@/server/modules/memos";
import { getDigitalGardenHealth, getPostsService } from "@/server/modules/posts";
import { getReactionsService } from "@/server/modules/reactions";
import { POST_KIND_LABELS, POST_STATUS_META } from "../_lib/constants";
import { SystemHealthPanel } from "./_components/SystemHealthPanel";

export const dynamic = "force-dynamic";

export default function AdminDashboardPage() {
  const postsService = getPostsService();
  const stats = postsService.getDashboardStats();
  const siteViews = getReactionsService().getSiteViewStats();
  const memoTotal = getMemosService().countAll();
  const commentsOverview = getCommentsService().listAdmin({ limit: 1 });
  const recentPosts = postsService.listAdmin({ page: 1, size: 8 });
  const mediaTotal = getMediaService().countAll();
  const imagebed = getImagebedService().getSettings();
  const recentAudits = getAuditService().list({ page: 1, size: 8 });
  const gardenHealth = getDigitalGardenHealth();
  const systemHealth = getSystemHealthOverview();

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
            {stats.totalWords.toLocaleString("zh-CN")}
          </div>
          <div className="admin-stat-hint">
            {stats.categoryCount} 分类 · {stats.tagCount} 标签
          </div>
        </div>
        <Link href="/admin/analytics" className="admin-stat-card">
          <div className="admin-stat-label">全站访问 PV / UV</div>
          <div className="admin-stat-value">
            {siteViews.totalViews.toLocaleString("zh-CN")}
          </div>
          <div className="admin-stat-hint">
            累计 {siteViews.totalVisitors.toLocaleString("zh-CN")} 访客 · 今日{" "}
            {siteViews.todayViews.toLocaleString("zh-CN")} PV /{" "}
            {siteViews.todayVisitors.toLocaleString("zh-CN")} UV
          </div>
        </Link>
        <Link href="/admin/comments" className="admin-stat-card">
          <div className="admin-stat-label">碎碎念 / 待审评论</div>
          <div className="admin-stat-value">{memoTotal}</div>
          <div className="admin-stat-hint">
            待审评论 {commentsOverview.pendingCount} 条 · 文章赞{" "}
            {stats.totalLikes.toLocaleString("zh-CN")}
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
                    const st = POST_STATUS_META[item.status] ?? {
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
                          {POST_KIND_LABELS[item.kind] ?? item.kind}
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

      {/* Digital Garden Health Audit */}
      <section className="admin-card" style={{ marginTop: 20 }}>
        <h2 className="admin-card-title">
          <span>数字花园健康体检</span>
          <span className="admin-help admin-num">
            共 {gardenHealth.summary.totalNotes} 篇笔记 · 萌芽{" "}
            {gardenHealth.summary.seedlingCount} / 成长{" "}
            {gardenHealth.summary.buddingCount} / 常青{" "}
            {gardenHealth.summary.evergreenCount}
          </span>
        </h2>

        <div className="admin-garden-grid">
          <div className="admin-garden-box">
            <div className="admin-garden-box-head">
              <strong>悬空死链 [[slug]]</strong>
              <span
                className={
                  gardenHealth.summary.danglingLinkCount > 0
                    ? "admin-badge admin-badge-warn"
                    : "admin-badge admin-badge-ok"
                }
              >
                {gardenHealth.summary.danglingLinkCount}
              </span>
            </div>
            {gardenHealth.danglingLinks.length === 0 ? (
              <p className="admin-help">所有双向链接均有对应文章或笔记。</p>
            ) : (
              <ul className="admin-garden-list">
                {gardenHealth.danglingLinks.slice(0, 8).map((item) => (
                  <li key={item.slug} className="admin-garden-item">
                    <div style={{ minWidth: 0 }}>
                      <code className="admin-mono">[[{item.slug}]]</code>
                      <div className="admin-help">
                        引用自：{item.sources.map((s) => s.title).join("、")}
                      </div>
                    </div>
                    <Link
                      href={`/admin/posts/new?kind=note&slug=${encodeURIComponent(item.slug)}&title=${encodeURIComponent(item.slug)}`}
                      className="admin-btn admin-btn-sm"
                    >
                      新建笔记
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="admin-garden-box">
            <div className="admin-garden-box-head">
              <strong>零入链孤儿笔记</strong>
              <span className="admin-badge">
                {gardenHealth.summary.orphanNoteCount}
              </span>
            </div>
            {gardenHealth.orphanNotes.length === 0 ? (
              <p className="admin-help">每篇笔记都已融入知识网络。</p>
            ) : (
              <ul className="admin-garden-list">
                {gardenHealth.orphanNotes.slice(0, 8).map((item) => (
                  <li key={item.id} className="admin-garden-item">
                    <Link href={`/admin/posts/${item.id}`}>{item.title}</Link>
                    <span className="admin-help admin-num">
                      出链 {item.outboundCount}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="admin-garden-box">
            <div className="admin-garden-box-head">
              <strong>长期萌芽笔记（≥30 天未打磨）</strong>
              <span className="admin-badge">
                {gardenHealth.summary.staleSeedlingCount}
              </span>
            </div>
            {gardenHealth.staleSeedlings.length === 0 ? (
              <p className="admin-help">暂无长期停滞的萌芽笔记。</p>
            ) : (
              <ul className="admin-garden-list">
                {gardenHealth.staleSeedlings.slice(0, 8).map((item) => (
                  <li key={item.id} className="admin-garden-item">
                    <Link href={`/admin/posts/${item.id}`}>{item.title}</Link>
                    <span className="admin-help admin-num">
                      {item.daysStale} 天前
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* System Health, Online Reconcile & Readable Archive Export */}
      <SystemHealthPanel initialHealth={systemHealth} />
    </div>
  );
}
