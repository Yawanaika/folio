"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  adminApi,
  downloadAdminFile,
  formatDateTime,
  getApiErrorMessage,
} from "@/lib/admin-api";
import type {
  OnlineReconcileResult,
  SystemHealthOverview,
} from "@/server/modules/backup/contracts";

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function syncStatusMeta(status: "ok" | "error" | "never"): {
  label: string;
  cls: string;
} {
  if (status === "ok") return { label: "正常", cls: "admin-badge admin-badge-ok" };
  if (status === "error") {
    return { label: "异常", cls: "admin-badge admin-badge-warn" };
  }
  return { label: "未同步", cls: "admin-badge" };
}

export function SystemHealthPanel({
  initialHealth,
}: {
  initialHealth: SystemHealthOverview;
}) {
  const [health, setHealth] = useState<SystemHealthOverview>(initialHealth);
  const [reconciling, setReconciling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<
    "json" | "markdown" | null
  >(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshHealth() {
    setRefreshing(true);
    setError(null);
    try {
      const next = await adminApi.get<SystemHealthOverview>(
        "/api/admin/system/health",
      );
      setHealth(next);
    } catch (err) {
      setError(getApiErrorMessage(err, "刷新系统健康状态失败"));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleExport(format: "json" | "markdown") {
    if (exportingFormat) return;
    setExportingFormat(format);
    setError(null);
    try {
      await downloadAdminFile(
        `/api/admin/system/export?format=${format}`,
        format === "json" ? "folio-archive.json" : "folio-archive.tar.gz",
      );
    } catch (err) {
      setError(
        getApiErrorMessage(
          err,
          format === "json" ? "导出全站 JSON 归档失败" : "导出全站 Markdown 归档失败",
        ),
      );
    } finally {
      setExportingFormat(null);
    }
  }

  async function handleReconcile() {
    if (reconciling || health.database.readOnlyMode) return;
    setReconciling(true);
    setNotice(null);
    setError(null);
    try {
      const res = await adminApi.post<OnlineReconcileResult & { ok: boolean }>(
        "/api/admin/system/reconcile",
        {},
      );
      const s = res.summary;
      const fixedTotal =
        s.categoriesFixed +
        s.tagsFixed +
        s.postLikesFixed +
        s.albumsFixed +
        s.memoLikesFixed +
        s.memoCommentsFixed +
        s.visitorsFixed;
      const prunedTotal =
        s.notFoundPruned + s.pendingSubscribersPruned + s.friendFeedItemsPruned;
      setNotice(
        `在线对账完成（耗时 ${res.elapsedMs} ms）：修正计数 ${fixedTotal} 项、重建双链 ${s.linksRebuilt} 条、重建 FTS5 全文索引，清理过期记录 ${prunedTotal} 条。`,
      );
      const next = await adminApi.get<SystemHealthOverview>(
        "/api/admin/system/health",
      );
      setHealth(next);
    } catch (err) {
      setError(getApiErrorMessage(err, "执行在线对账失败"));
    } finally {
      setReconciling(false);
    }
  }

  const animeBadge = syncStatusMeta(health.syncs.anime.status);
  const gamesBadge = syncStatusMeta(health.syncs.games.status);

  return (
    <section className="admin-card" style={{ marginTop: 20 }}>
      <div className="admin-ops-head">
        <div className="admin-ops-title-row">
          <h2 className="admin-card-title" style={{ marginBottom: 0 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Activity size={16} />
              <span>系统健康与运维维护</span>
            </span>
          </h2>
          {health.healthy ? (
            <span className="admin-badge admin-badge-ok">
              <CheckCircle2 size={12} style={{ marginRight: 4 }} />
              运行健康
            </span>
          ) : (
            <span className="admin-badge admin-badge-warn">
              <AlertTriangle size={12} style={{ marginRight: 4 }} />
              需关注 {health.anomalies.length} 项
            </span>
          )}
        </div>

        <div className="admin-actions" style={{ flexWrap: "wrap" }}>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={() => void refreshHealth()}
            disabled={refreshing}
          >
            <RefreshCw size={13} />
            <span>{refreshing ? "刷新中…" : "刷新状态"}</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-primary"
            onClick={() => void handleReconcile()}
            disabled={reconciling || health.database.readOnlyMode}
            title={
              health.database.readOnlyMode
                ? "只读模式下不可执行写对账"
                : "重建计数、post_link、FTS5 索引并清理过期日志"
            }
          >
            <ShieldCheck size={13} />
            <span>{reconciling ? "对账中…" : "一键在线对账"}</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport("json")}
          >
            <Download size={13} />
            <span>
              {exportingFormat === "json" ? "导出中…" : "全站 JSON 归档"}
            </span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport("markdown")}
          >
            <Download size={13} />
            <span>
              {exportingFormat === "markdown" ? "导出中…" : "全站 Markdown 归档"}
            </span>
          </button>
        </div>
      </div>

      {notice ? (
        <div className="admin-banner" style={{ marginTop: 12 }}>
          <span>{notice}</span>
        </div>
      ) : null}

      {error ? (
        <div className="admin-banner admin-banner-warn" style={{ marginTop: 12 }}>
          <span>{error}</span>
        </div>
      ) : null}

      {health.anomalies.length > 0 ? (
        <ul className="admin-ops-anomalies">
          {health.anomalies.map((item, idx) => (
            <li key={idx}>
              <AlertTriangle size={13} />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="admin-ops-grid">
        {/* 1. SQLite Storage */}
        <div className="admin-garden-box">
          <div className="admin-garden-box-head">
            <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Database size={14} />
              SQLite 存储
            </strong>
            <span className="admin-badge admin-mono">
              {health.database.journalMode.toUpperCase()}
            </span>
          </div>
          <dl className="admin-ops-kv">
            <div>
              <dt>主库体积</dt>
              <dd className="admin-num">
                {formatBytes(health.database.dbBytes)}
              </dd>
            </div>
            <div>
              <dt>WAL / SHM</dt>
              <dd className="admin-num">
                {formatBytes(health.database.walBytes)} /{" "}
                {formatBytes(health.database.shmBytes)}
              </dd>
            </div>
            <div>
              <dt>页数 / 空闲页</dt>
              <dd className="admin-num">
                {health.database.pageCount.toLocaleString("zh-CN")} /{" "}
                {health.database.freelistCount.toLocaleString("zh-CN")}
              </dd>
            </div>
            <div>
              <dt>最新迁移</dt>
              <dd className="admin-mono" style={{ fontSize: 11.5 }}>
                {health.database.latestMigration ?? "—"}
              </dd>
            </div>
          </dl>
        </div>

        {/* 2. Backup Status */}
        <div className="admin-garden-box">
          <div className="admin-garden-box-head">
            <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <HardDrive size={14} />
              备份状态
            </strong>
            <Link href="/admin/settings" className="admin-help">
              配置 →
            </Link>
          </div>
          <dl className="admin-ops-kv">
            <div>
              <dt>R2 异地热备</dt>
              <dd>
                {health.backups.r2Enabled ? (
                  <span
                    className={
                      health.backups.r2LastSyncError
                        ? "admin-badge admin-badge-warn"
                        : "admin-badge admin-badge-ok"
                    }
                  >
                    {health.backups.r2LastSyncError
                      ? "同步失败"
                      : `已启用 (${health.backups.r2Bucket || health.backups.r2Source})`}
                  </span>
                ) : (
                  <span className="admin-badge">未启用</span>
                )}
              </dd>
            </div>
            <div>
              <dt>R2 最近同步</dt>
              <dd className="admin-num">
                {health.backups.r2LastSyncedAt
                  ? `${formatDateTime(health.backups.r2LastSyncedAt)} (${formatBytes(health.backups.r2LastSyncBytes)})`
                  : "尚无记录"}
              </dd>
            </div>
            <div>
              <dt>本地备份快照</dt>
              <dd className="admin-num">
                {health.backups.localBackupCount > 0
                  ? `${health.backups.localBackupCount} 份 · ${formatBytes(health.backups.localLatestBytes)}`
                  : "0 份"}
              </dd>
            </div>
            <div>
              <dt>本地最新时间</dt>
              <dd className="admin-num">
                {health.backups.localLatestAt
                  ? formatDateTime(health.backups.localLatestAt)
                  : "—"}
              </dd>
            </div>
          </dl>
        </div>

        {/* 3. External Syncs & Link Check */}
        <div className="admin-garden-box">
          <div className="admin-garden-box-head">
            <strong>外部同步与巡检</strong>
            <span className="admin-help">RSS / 番剧 / Steam / 外链</span>
          </div>
          <dl className="admin-ops-kv">
            <div>
              <dt>
                <Link href="/admin/friends">友链 RSS</Link>
              </dt>
              <dd className="admin-num">
                订阅 {health.syncs.friends.rssSubscribed}
                {health.syncs.friends.rssErrorCount > 0
                  ? ` · 异常 ${health.syncs.friends.rssErrorCount}`
                  : " · 正常"}
                {health.syncs.friends.pendingApplications > 0
                  ? ` · 待审 ${health.syncs.friends.pendingApplications}`
                  : ""}
              </dd>
            </div>
            <div>
              <dt>
                <Link href="/admin/anime">Bangumi 番剧</Link>
              </dt>
              <dd>
                <span className={animeBadge.cls}>{animeBadge.label}</span>{" "}
                <span className="admin-help admin-num">
                  {health.syncs.anime.itemCount} 部
                </span>
              </dd>
            </div>
            <div>
              <dt>
                <Link href="/admin/games">Steam 游戏</Link>
              </dt>
              <dd>
                <span className={gamesBadge.cls}>{gamesBadge.label}</span>{" "}
                <span className="admin-help admin-num">
                  {health.syncs.games.totalGames} 款
                </span>
              </dd>
            </div>
            <div>
              <dt>
                <Link href="/admin/bookmarks">外链死链巡检</Link>
              </dt>
              <dd className="admin-num">
                {health.syncs.deadLinks.lastCheckedAt
                  ? `扫描 ${health.syncs.deadLinks.totalScanned} · 异常 ${health.syncs.deadLinks.brokenCount}`
                  : "尚未巡检"}
              </dd>
            </div>
          </dl>
        </div>

        {/* 4. Reconcile & Export Notes */}
        <div className="admin-garden-box">
          <div className="admin-garden-box-head">
            <strong>在线对账与数据归档</strong>
            <span className="admin-help">仅会话管理员可用</span>
          </div>
          <dl className="admin-ops-kv">
            <div>
              <dt>上次在线对账</dt>
              <dd className="admin-num">
                {health.lastReconcile
                  ? `${formatDateTime(health.lastReconcile.ranAt)} (${health.lastReconcile.elapsedMs} ms)`
                  : "尚未执行"}
              </dd>
            </div>
            <div>
              <dt>最近对账双链</dt>
              <dd className="admin-num">
                {health.lastReconcile
                  ? `重建 ${health.lastReconcile.summary.linksRebuilt} 条 · 清理 404 ${health.lastReconcile.summary.notFoundPruned} 条`
                  : "—"}
              </dd>
            </div>
          </dl>
          <p className="admin-help" style={{ marginTop: 8 }}>
            全站 JSON / Markdown
            归档会自动脱敏，剔除所有密码哈希、图床/R2/邮件/Bot/OAuth
            密钥、私有配置与访客隐私数据，便于长期留存与无锁迁移。
          </p>
        </div>
      </div>
    </section>
  );
}
