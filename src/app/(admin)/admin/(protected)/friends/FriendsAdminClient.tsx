"use client";

import { useRef, useState, type SubmitEvent } from "react";
import {
  Activity,
  Check,
  Download,
  ImagePlus,
  Plus,
  Rss,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type {
  FriendFeedSyncSummary,
  FriendHealthCheckSummary,
  FriendLinkDto,
  FriendOpmlImportSummary,
} from "@/server/modules/friends/contracts";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

export function FriendsAdminClient({
  initialItems,
}: {
  initialItems: FriendLinkDto[];
}) {
  const avatarRef = useRef<HTMLInputElement | null>(null);
  const opmlInputRef = useRef<HTMLInputElement | null>(null);
  const [items, setItems] = useState<FriendLinkDto[]>(initialItems);
  const [statusTab, setStatusTab] = useState<
    "all" | "approved" | "pending" | "rejected"
  >("all");
  const [importingOpml, setImportingOpml] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [avatar, setAvatar] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("友邻");
  const [rssUrl, setRssUrl] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [busy, setBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [syncingFeeds, setSyncingFeeds] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  async function onSyncFeeds() {
    setSyncingFeeds(true);
    setNotice(null);
    try {
      const summary = await adminApi.post<FriendFeedSyncSummary>(
        "/api/admin/friends/sync-feeds",
        {},
      );
      await refresh();
      setNotice({
        type: "ok",
        text: `友链 RSS 同步完成：扫描 ${summary.totalFeeds} 个源，成功 ${summary.succeeded}，失败 ${summary.failed}，更新 ${summary.itemsUpserted} 篇近况。`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "同步友链 RSS 失败"),
      });
    } finally {
      setSyncingFeeds(false);
    }
  }

  async function onCheckHealth() {
    setChecking(true);
    setNotice(null);
    try {
      const summary = await adminApi.post<FriendHealthCheckSummary>(
        "/api/admin/friends/check",
        {},
      );
      setItems(summary.items);
      setNotice({
        type: "ok",
        text: `友链巡检完成：共 ${summary.total} 条，正常 ${summary.healthy} 条，异常 ${summary.unhealthy} 条。`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "友链巡检失败"),
      });
    } finally {
      setChecking(false);
    }
  }

  async function refresh() {
    const res = await adminApi.get<{ items: FriendLinkDto[] }>(
      "/api/admin/friends",
    );
    setItems(res.items);
  }

  async function onUploadAvatar(file: File) {
    setUploading(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setAvatar(uploaded.url);
      setNotice({ type: "ok", text: "头像已上传至自建图床" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "上传失败"),
      });
    } finally {
      setUploading(false);
    }
  }

  async function onCreate(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    setNotice(null);
    setBusy(true);
    try {
      await adminApi.post("/api/admin/friends", {
        name,
        url,
        avatar,
        description,
        category: category.trim() || "友邻",
        rssUrl: rssUrl.trim(),
        sortOrder: Number(sortOrder) || 0,
        isVisible: true,
      });
      setName("");
      setUrl("");
      setAvatar("");
      setDescription("");
      setRssUrl("");
      setSortOrder("0");
      await refresh();
      setNotice({ type: "ok", text: "友链已添加" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "添加友链失败"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function onToggleVisible(item: FriendLinkDto) {
    if (item.status !== "approved" || rowBusyId === item.id) return;
    setRowBusyId(item.id);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/friends/${item.id}`, {
        isVisible: !item.isVisible,
      });
      await refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新失败"),
      });
    } finally {
      setRowBusyId(null);
    }
  }

  async function onDelete(item: FriendLinkDto) {
    if (rowBusyId === item.id) return;
    if (!window.confirm(`确认删除友链「${item.name}」？`)) return;
    setRowBusyId(item.id);
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/friends/${item.id}`);
      await refresh();
      setNotice({ type: "ok", text: `已删除友链「${item.name}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除失败"),
      });
    } finally {
      setRowBusyId(null);
    }
  }

  async function onReview(
    item: FriendLinkDto,
    nextStatus: "approved" | "rejected",
  ) {
    if (rowBusyId === item.id) return;
    setRowBusyId(item.id);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/friends/${item.id}`, {
        status: nextStatus,
        isVisible: nextStatus === "approved",
      });
      await refresh();
      setNotice({
        type: "ok",
        text:
          nextStatus === "approved"
            ? `已通过友链申请「${item.name}」并在前台展示`
            : `已拒绝友链申请「${item.name}」`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "审核操作失败"),
      });
    } finally {
      setRowBusyId(null);
    }
  }

  async function onImportOpmlFile(file: File) {
    if (importingOpml) return;
    setImportingOpml(true);
    setNotice(null);
    try {
      const xml = await file.text();
      const summary = await adminApi.post<FriendOpmlImportSummary>(
        "/api/admin/friends/import-opml",
        { xml },
      );
      await refresh();
      setNotice({
        type: "ok",
        text: `OPML 导入完成：新增 ${summary.imported} 条，跳过重复 ${summary.skipped} 条，无效 ${summary.failed} 条。`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "导入 OPML 失败"),
      });
    } finally {
      setImportingOpml(false);
    }
  }

  const pendingCount = items.filter((i) => i.status === "pending").length;
  const filteredItems =
    statusTab === "all" ? items : items.filter((i) => i.status === statusTab);

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">友链管理</h1>
          <p className="admin-subtitle">维护「邻里书房」展示的独立站点名录</p>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">新增友链</h2>
        <form onSubmit={onCreate} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">站点名称</label>
            <input
              className="admin-input"
              required
              placeholder="如：某位朋友的书房"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">站点链接</label>
            <input
              className="admin-input admin-mono"
              required
              placeholder="https://example.com"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">分组</label>
            <input
              className="admin-input"
              placeholder="如：友邻 / 灵感书单"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">排序值</label>
            <input
              type="number"
              className="admin-input admin-mono"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">头像 URL（可选）</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="admin-input admin-mono"
                placeholder="https://..."
                value={avatar}
                onChange={(e) => setAvatar(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                disabled={uploading}
                onClick={() => avatarRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploading ? "上传中…" : "上传"}</span>
              </button>
              <input
                ref={avatarRef}
                type="file"
                accept={IMAGE_ACCEPT_ATTR}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadAvatar(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">站点简介</label>
            <input
              className="admin-input"
              placeholder="一句话介绍这位朋友…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="admin-field admin-form-span-2">
            <label className="admin-label">RSS / Atom / JSON Feed 地址（选填，用于邻里近况朋友圈）</label>
            <input
              className="admin-input admin-mono"
              placeholder="https://example.com/rss.xml"
              value={rssUrl}
              onChange={(e) => setRssUrl(e.target.value)}
            />
          </div>
          <div className="admin-form-span-2">
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={busy}
            >
              <Plus size={14} />
              <span>{busy ? "添加中…" : "添加友链"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">
          <span>友链名录 ({filteredItems.length})</span>
          <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
            <a
              href="/friends/opml"
              download="folio-friends.opml"
              className="admin-btn admin-btn-sm"
            >
              <Download size={13} />
              <span>导出 OPML</span>
            </a>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={importingOpml}
              onClick={() => opmlInputRef.current?.click()}
            >
              <Upload size={13} />
              <span>{importingOpml ? "导入中…" : "导入 OPML"}</span>
            </button>
            <input
              ref={opmlInputRef}
              type="file"
              accept=".opml,.xml,text/xml,application/xml"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onImportOpmlFile(f);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={syncingFeeds || items.length === 0}
              onClick={() => void onSyncFeeds()}
            >
              <Rss size={13} />
              <span>{syncingFeeds ? "同步中…" : "同步 RSS 朋友圈"}</span>
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={checking || items.length === 0}
              onClick={() => void onCheckHealth()}
            >
              <Activity size={13} />
              <span>{checking ? "巡检中…" : "一键健康巡检"}</span>
            </button>
          </div>
        </h2>

        <div className="admin-toolbar" style={{ marginBottom: 14 }}>
          {(
            [
              { key: "all", label: `全部 (${items.length})` },
              {
                key: "pending",
                label: `待审核 (${pendingCount})`,
              },
              {
                key: "approved",
                label: `已通过 (${items.filter((i) => i.status === "approved").length})`,
              },
              {
                key: "rejected",
                label: `已拒绝 (${items.filter((i) => i.status === "rejected").length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`admin-btn admin-btn-sm${statusTab === tab.key ? " admin-btn-primary" : ""}`}
              onClick={() => setStatusTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {filteredItems.length === 0 ? (
          <div className="admin-empty">当前筛选下暂无友链记录。</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>站点 / 网址</th>
                  <th>分组</th>
                  <th>状态</th>
                  <th>连通性</th>
                  <th>排序</th>
                  <th style={{ textAlign: "right" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {item.name}{" "}
                        {item.status === "pending" ? (
                          <span className="admin-badge admin-badge-warn">
                            待审核
                          </span>
                        ) : item.status === "rejected" ? (
                          <span className="admin-badge">已拒绝</span>
                        ) : null}
                      </div>
                      <div
                        className="admin-mono"
                        style={{ fontSize: 11, color: "var(--ink-muted)" }}
                      >
                        {item.url}
                      </div>
                      {item.applicantEmail ? (
                        <div className="admin-help" style={{ fontSize: 11 }}>
                          申请邮箱：{item.applicantEmail}
                        </div>
                      ) : null}
                    </td>
                    <td className="admin-nowrap">{item.category}</td>
                    <td>
                      {item.status === "approved" ? (
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          style={{ padding: 0 }}
                          disabled={rowBusyId === item.id}
                          onClick={() => void onToggleVisible(item)}
                        >
                          <span
                            className={
                              item.isVisible
                                ? "admin-badge admin-badge-ok"
                                : "admin-badge"
                            }
                          >
                            {item.isVisible ? "展示" : "隐藏"}
                          </span>
                        </button>
                      ) : (
                        <span className="admin-badge" title="审核通过后才会在前台展示">
                          未展示
                        </span>
                      )}
                    </td>
                    <td>
                      {item.lastCheckedAt ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          <span
                            className={
                              item.lastCheckOk
                                ? "admin-badge admin-badge-ok"
                                : "admin-badge admin-badge-warn"
                            }
                            title={item.lastCheckError || undefined}
                          >
                            {item.lastCheckOk
                              ? `正常 (${item.lastStatusCode ?? 200})`
                              : item.lastCheckError || "异常"}
                          </span>
                          <span className="admin-help" style={{ fontSize: 11 }}>
                            {formatDateTime(item.lastCheckedAt)}
                          </span>
                        </div>
                      ) : (
                        <span className="admin-help">未巡检</span>
                      )}
                    </td>
                    <td className="admin-num">{item.sortOrder}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        {item.status !== "approved" ? (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-primary"
                            aria-label={`通过友链 ${item.name}`}
                            title="审核通过并展示"
                            disabled={rowBusyId === item.id}
                            onClick={() => void onReview(item, "approved")}
                          >
                            <Check size={13} />
                          </button>
                        ) : null}
                        {item.status === "pending" ? (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            aria-label={`拒绝友链 ${item.name}`}
                            title="拒绝申请"
                            disabled={rowBusyId === item.id}
                            onClick={() => void onReview(item, "rejected")}
                          >
                            <X size={13} />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          aria-label={`删除友链 ${item.name}`}
                          title="删除友链"
                          disabled={rowBusyId === item.id}
                          onClick={() => void onDelete(item)}
                        >
                          <Trash2 size={13} />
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
