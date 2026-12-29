"use client";

import { useState, type SubmitEvent } from "react";
import { Check, Copy, Pencil, Plus, Trash2, X } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import { copyTextToClipboard } from "@/lib/clipboard";
import type { RedirectRuleDto } from "@/server/modules/redirects/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

export function RedirectsAdminClient({
  initialItems,
  initialSource = "",
}: {
  initialItems: RedirectRuleDto[];
  initialSource?: string;
}) {
  const [items, setItems] = useState<RedirectRuleDto[]>(initialItems);
  const [sourcePath, setSourcePath] = useState(initialSource);
  const [targetUrl, setTargetUrl] = useState("");
  const [statusCode, setStatusCode] = useState<"301" | "302">("301");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  // Inline edit state (preserves hitCount & lastHitAt)
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editSource, setEditSource] = useState("");
  const [editTarget, setEditTarget] = useState("");
  const [editStatus, setEditStatus] = useState<"301" | "302">("301");
  const [editNote, setEditNote] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  function startEdit(item: RedirectRuleDto) {
    setEditingId(item.id);
    setEditSource(item.sourcePath);
    setEditTarget(item.targetUrl);
    setEditStatus(String(item.statusCode) as "301" | "302");
    setEditNote(item.note);
  }

  async function onSaveEdit(id: number) {
    if (editSaving) return;
    setEditSaving(true);
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/redirects/${id}`, {
        sourcePath: editSource.trim(),
        targetUrl: editTarget.trim(),
        statusCode: Number(editStatus),
        note: editNote.trim(),
      });
      setEditingId(null);
      await reload();
      setNotice({ type: "ok", text: "规则已更新（保留原有命中统计）" });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "更新规则失败") });
    } finally {
      setEditSaving(false);
    }
  }

  async function reload() {
    const res = await adminApi.get<{ items: RedirectRuleDto[] }>(
      "/api/admin/redirects",
    );
    setItems(res.items);
  }

  async function onCreate(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!sourcePath.trim() || !targetUrl.trim() || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      await adminApi.post("/api/admin/redirects", {
        sourcePath: sourcePath.trim(),
        targetUrl: targetUrl.trim(),
        statusCode: Number(statusCode),
        note: note.trim(),
      });
      setSourcePath("");
      setTargetUrl("");
      setNote("");
      await reload();
      setNotice({ type: "ok", text: "重定向 / 短链规则已生效" });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "创建规则失败") });
    } finally {
      setSaving(false);
    }
  }

  async function onToggle(item: RedirectRuleDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/redirects/${item.id}`, {
        isEnabled: !item.isEnabled,
      });
      await reload();
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "更新失败") });
    }
  }

  async function onDelete(item: RedirectRuleDto) {
    if (!window.confirm(`确认删除规则 ${item.sourcePath} → ${item.targetUrl}？`)) {
      return;
    }
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/redirects/${item.id}`);
      await reload();
      setNotice({ type: "ok", text: "规则已删除" });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "删除失败") });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">重定向与短链</h1>
          <p className="admin-subtitle">
            支持旧文章路径 301 永久重定向（保 SEO 权重）与 /go/xxx 个人短链，命中全部走内存 O(1) 缓存
          </p>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <section className="admin-card" style={{ marginBottom: 20 }}>
        <h2 className="admin-card-title">新增规则</h2>
        <form onSubmit={onCreate} className="admin-form-grid-2">
          <div className="admin-field">
            <label className="admin-label">源路径（如 /go/github 或 /posts/old-slug）*</label>
            <input
              className="admin-input admin-mono"
              value={sourcePath}
              onChange={(e) => setSourcePath(e.target.value)}
              placeholder="/go/github"
              required
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">目标地址（站内 / 路径或 https://）*</label>
            <input
              className="admin-input admin-mono"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://github.com/..."
              required
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">HTTP 状态码</label>
            <select
              className="admin-select"
              value={statusCode}
              onChange={(e) => setStatusCode(e.target.value as "301" | "302")}
            >
              <option value="301">301 永久重定向（推荐用于改名/SEO）</option>
              <option value="302">302 临时跳转（推荐用于可变短链）</option>
            </select>
          </div>
          <div className="admin-field">
            <label className="admin-label">备注（选填）</label>
            <input
              className="admin-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：旧文改名迁移 / 个人主页短链"
            />
          </div>
          <div className="admin-form-span-2">
            <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
              <Plus size={14} />
              <span>{saving ? "保存中…" : "添加规则"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">全部规则 ({items.length})</h2>
        {items.length === 0 ? (
          <div className="admin-empty">暂无重定向或短链规则。</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>源路径</th>
                  <th>目标地址</th>
                  <th>码</th>
                  <th style={{ textAlign: "right" }}>点击</th>
                  <th>状态</th>
                  <th>最近命中</th>
                  <th style={{ textAlign: "right" }}>操作</th>
                </tr>
              </thead>
                <tbody>
                  {items.map((item) =>
                    editingId === item.id ? (
                      <tr key={item.id}>
                        <td colSpan={7}>
                          <div className="admin-inline-edit-grid">
                            <input
                              className="admin-input admin-mono"
                              placeholder="/go/xxx"
                              value={editSource}
                              onChange={(e) => setEditSource(e.target.value)}
                            />
                            <input
                              className="admin-input admin-mono"
                              placeholder="https://... 或 /path"
                              value={editTarget}
                              onChange={(e) => setEditTarget(e.target.value)}
                            />
                            <select
                              className="admin-select"
                              value={editStatus}
                              onChange={(e) =>
                                setEditStatus(e.target.value as "301" | "302")
                              }
                            >
                              <option value="301">301 永久</option>
                              <option value="302">302 临时</option>
                            </select>
                            <input
                              className="admin-input"
                              placeholder="备注（可选）"
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                            />
                          </div>
                          <div style={{ display: "flex", gap: 6, marginTop: 8, justifyContent: "flex-end" }}>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm"
                              onClick={() => setEditingId(null)}
                            >
                              <X size={12} />
                              <span>取消</span>
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-primary"
                              disabled={editSaving}
                              onClick={() => void onSaveEdit(item.id)}
                            >
                              <Check size={12} />
                              <span>{editSaving ? "保存中…" : "保存"}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      <tr key={item.id}>
                        <td className="admin-mono" style={{ fontSize: 12 }}>
                          {item.sourcePath}
                          {item.note ? (
                            <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                              {item.note}
                            </div>
                          ) : null}
                        </td>
                        <td
                          className="admin-mono"
                          style={{ fontSize: 12, maxWidth: 280, wordBreak: "break-all" }}
                        >
                          {item.targetUrl}
                        </td>
                        <td className="admin-mono">{item.statusCode}</td>
                        <td className="admin-num" style={{ textAlign: "right" }}>
                          {item.hitCount}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`admin-badge${item.isEnabled ? " admin-badge-ok" : ""}`}
                            style={{ cursor: "pointer", border: 0 }}
                            onClick={() => void onToggle(item)}
                          >
                            {item.isEnabled ? "启用中" : "已停用"}
                          </button>
                        </td>
                        <td className="admin-num">
                          {item.lastHitAt ? formatDateTime(item.lastHitAt) : "—"}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", gap: 6 }}>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm"
                              title="编辑规则"
                              aria-label={`编辑重定向 ${item.sourcePath}`}
                              onClick={() => startEdit(item)}
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm"
                              title="复制完整短链"
                              aria-label={`复制短链 ${item.sourcePath}`}
                              onClick={() => {
                                const full = `${window.location.origin}${item.sourcePath}`;
                                void copyTextToClipboard(full).then((ok) =>
                                  setNotice(
                                    ok
                                      ? { type: "ok", text: `已复制 ${full}` }
                                      : {
                                          type: "error",
                                          text: "复制失败，请手动复制短链",
                                        },
                                  ),
                                );
                              }}
                            >
                              <Copy size={12} />
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-danger"
                              aria-label={`删除重定向 ${item.sourcePath}`}
                              title="删除重定向"
                              onClick={() => void onDelete(item)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
