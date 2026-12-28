"use client";

import { useRef, useState, type SubmitEvent } from "react";
import { Activity, ImagePlus, Plus, Rss, Trash2 } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type {
  FriendFeedSyncSummary,
  FriendHealthCheckSummary,
  FriendLinkDto,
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
  const [items, setItems] = useState<FriendLinkDto[]>(initialItems);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [avatar, setAvatar] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("友邻");
  const [rssUrl, setRssUrl] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [busy, setBusy] = useState(false);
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
    }
  }

  async function onDelete(item: FriendLinkDto) {
    if (!window.confirm(`确认删除友链「${item.name}」？`)) return;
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
    }
  }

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
          <span>友链名录 ({items.length})</span>
          <div style={{ display: "inline-flex", gap: 6 }}>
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
        {items.length === 0 ? (
          <div className="admin-empty">暂无友链。</div>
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
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.name}</div>
                      <div
                        className="admin-mono"
                        style={{ fontSize: 11, color: "var(--ink-muted)" }}
                      >
                        {item.url}
                      </div>
                    </td>
                    <td className="admin-nowrap">{item.category}</td>
                    <td>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        style={{ padding: 0 }}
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
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        aria-label={`删除友链 ${item.name}`}
                        title="删除友链"
                        onClick={() => void onDelete(item)}
                      >
                        <Trash2 size={13} />
                      </button>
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
