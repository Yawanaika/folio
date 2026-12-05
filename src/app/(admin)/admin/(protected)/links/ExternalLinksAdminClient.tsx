"use client";

import { useState, type FormEvent } from "react";
import { Pencil, Plus, Save, Trash2, X } from "lucide-react";
import {
  NAV_TAB_ICON_LABELS,
  NavTabIconSvg,
} from "@/components/NavTabIconSvg";
import { adminApi, ApiClientError } from "@/lib/admin-api";
import type {
  ExternalLinkDto,
  ExternalLinksMenuConfig,
} from "@/server/modules/external-links/contracts";
import {
  NAV_TAB_ICONS,
  type NavTabIcon,
} from "@/server/modules/settings/contracts";

interface ExternalLinksAdminClientProps {
  initialConfig: ExternalLinksMenuConfig;
  initialItems: ExternalLinkDto[];
}

export function ExternalLinksAdminClient({
  initialConfig,
  initialItems,
}: ExternalLinksAdminClientProps) {
  // Header dropdown config
  const [menuEnabled, setMenuEnabled] = useState(initialConfig.enabled);
  const [menuLabel, setMenuLabel] = useState(initialConfig.label);
  const [menuIcon, setMenuIcon] = useState<NavTabIcon>(initialConfig.icon);
  const [savingConfig, setSavingConfig] = useState(false);

  // Links list & create/edit form
  const [items, setItems] = useState<ExternalLinkDto[]>(initialItems);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState<NavTabIcon>("link");
  const [groupName, setGroupName] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [openInNewTab, setOpenInNewTab] = useState(true);
  const [isVisible, setIsVisible] = useState(true);
  const [busy, setBusy] = useState(false);

  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  async function refresh() {
    const res = await adminApi.get<{
      config: ExternalLinksMenuConfig;
      items: ExternalLinkDto[];
    }>("/api/admin/external-links");
    setMenuEnabled(res.config.enabled);
    setMenuLabel(res.config.label);
    setMenuIcon(res.config.icon);
    setItems(res.items);
  }

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setUrl("");
    setDescription("");
    setIcon("link");
    setGroupName("");
    setSortOrder("0");
    setOpenInNewTab(true);
    setIsVisible(true);
  }

  function startEdit(item: ExternalLinkDto) {
    setNotice(null);
    setEditingId(item.id);
    setTitle(item.title);
    setUrl(item.url);
    setDescription(item.description);
    setIcon(item.icon);
    setGroupName(item.groupName);
    setSortOrder(String(item.sortOrder));
    setOpenInNewTab(item.openInNewTab);
    setIsVisible(item.isVisible);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function onSaveConfig(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setSavingConfig(true);
    try {
      await adminApi.put("/api/admin/external-links", {
        enabled: menuEnabled,
        label: menuLabel.trim() || "外链",
        icon: menuIcon,
      });
      setNotice({ type: "ok", text: "顶部外链下拉导航配置已保存并生效" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存配置失败",
      });
    } finally {
      setSavingConfig(false);
    }
  }

  async function onSubmitLink(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    const payload = {
      title: title.trim(),
      url: url.trim(),
      description: description.trim(),
      icon,
      groupName: groupName.trim(),
      openInNewTab,
      sortOrder: Number(sortOrder) || 0,
      isVisible,
    };

    try {
      if (editingId !== null) {
        await adminApi.patch(`/api/admin/external-links/${editingId}`, payload);
        resetForm();
        await refresh();
        setNotice({ type: "ok", text: "外链已更新" });
      } else {
        await adminApi.post("/api/admin/external-links", payload);
        resetForm();
        await refresh();
        setNotice({ type: "ok", text: "外链已添加，前台导航下拉已同步更新" });
      }
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof ApiClientError
            ? err.message
            : editingId !== null
              ? "更新外链失败"
              : "添加外链失败",
      });
    } finally {
      setBusy(false);
    }
  }

  async function onToggleVisible(item: ExternalLinkDto) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/external-links/${item.id}`, {
        isVisible: !item.isVisible,
      });
      await refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "更新状态失败",
      });
    }
  }

  async function onDelete(item: ExternalLinkDto) {
    if (!window.confirm(`确认删除外链「${item.title}」？`)) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/external-links/${item.id}`);
      if (editingId === item.id) resetForm();
      await refresh();
      setNotice({ type: "ok", text: `已删除外链「${item.title}」` });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "删除失败",
      });
    }
  }

  const visibleCount = items.filter((item) => item.isVisible).length;

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">外链管理</h1>
          <p className="admin-subtitle">
            配置前台顶部导航栏的外链下拉入口，以及下拉面板中展示的外部站点、工具或社交主页
          </p>
        </div>
      </header>

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {/* Dropdown Navigation Entry Config */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>前台导航栏下拉入口设置</span>
            <span className="admin-badge">
              当前可见外链：{visibleCount} 条
            </span>
          </h2>
          <form onSubmit={onSaveConfig} className="admin-form-grid-2">
            <div className="admin-field">
              <label className="admin-label">导航栏入口名称</label>
              <input
                className="admin-input"
                required
                maxLength={20}
                placeholder="如：外链 / 传送门 / 常用"
                value={menuLabel}
                onChange={(e) => setMenuLabel(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">入口图标</label>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    width: 30,
                    height: 30,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "1px solid var(--border)",
                    borderRadius: 3,
                    background: "var(--paper)",
                    flexShrink: 0,
                  }}
                >
                  <NavTabIconSvg icon={menuIcon} size={15} />
                </span>
                <select
                  className="admin-select"
                  value={menuIcon}
                  onChange={(e) => setMenuIcon(e.target.value as NavTabIcon)}
                >
                  {NAV_TAB_ICONS.map((iconKey) => (
                    <option key={iconKey} value={iconKey}>
                      {NAV_TAB_ICON_LABELS[iconKey]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="admin-field admin-form-span-2">
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 13,
                  color: "var(--ink)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={menuEnabled}
                  onChange={(e) => setMenuEnabled(e.target.checked)}
                />
                <span>
                  在前台顶部导航栏展示外链下拉入口（当至少存在 1 条可见外链时自动显示）
                </span>
              </label>
            </div>

            <div className="admin-form-span-2">
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={savingConfig}
              >
                <Save size={14} />
                <span>{savingConfig ? "保存中…" : "保存入口设置"}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Create / Edit External Link */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>{editingId !== null ? `编辑外链 #${editingId}` : "新增外链"}</span>
            {editingId !== null ? (
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={resetForm}
              >
                <X size={12} />
                <span>取消编辑</span>
              </button>
            ) : null}
          </h2>

          <form onSubmit={onSubmitLink} className="admin-form-grid-2">
            <div className="admin-field">
              <label className="admin-label">外链名称</label>
              <input
                className="admin-input"
                required
                maxLength={40}
                placeholder="如：GitHub / 开源项目 / 在线工具"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">链接地址</label>
              <input
                className="admin-input admin-mono"
                required
                placeholder="https://github.com/yourname"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">分组（可选，用于下拉菜单内分区）</label>
              <input
                className="admin-input"
                maxLength={24}
                placeholder="如：常用 / 社交 / 项目（留空则不分组）"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">图标</label>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    width: 30,
                    height: 30,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "1px solid var(--border)",
                    borderRadius: 3,
                    background: "var(--paper)",
                    flexShrink: 0,
                  }}
                >
                  <NavTabIconSvg icon={icon} size={15} />
                </span>
                <select
                  className="admin-select"
                  value={icon}
                  onChange={(e) => setIcon(e.target.value as NavTabIcon)}
                >
                  {NAV_TAB_ICONS.map((iconKey) => (
                    <option key={iconKey} value={iconKey}>
                      {NAV_TAB_ICON_LABELS[iconKey]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="admin-field">
              <label className="admin-label">简短说明（可选）</label>
              <input
                className="admin-input"
                maxLength={120}
                placeholder="下拉菜单中显示在名称下方的副标题"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">排序值（越小越靠前）</label>
              <input
                type="number"
                className="admin-input admin-mono"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
              />
            </div>

            <div
              className="admin-field admin-form-span-2"
              style={{ display: "flex", gap: 20, flexWrap: "wrap" }}
            >
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={openInNewTab}
                  onChange={(e) => setOpenInNewTab(e.target.checked)}
                />
                <span>新标签页打开</span>
              </label>

              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={isVisible}
                  onChange={(e) => setIsVisible(e.target.checked)}
                />
                <span>前台可见</span>
              </label>
            </div>

            <div className="admin-form-span-2" style={{ display: "flex", gap: 8 }}>
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={busy}
              >
                {editingId !== null ? <Save size={14} /> : <Plus size={14} />}
                <span>
                  {busy
                    ? "提交中…"
                    : editingId !== null
                      ? "保存修改"
                      : "添加外链"}
                </span>
              </button>
              {editingId !== null ? (
                <button
                  type="button"
                  className="admin-btn"
                  onClick={resetForm}
                >
                  取消
                </button>
              ) : null}
            </div>
          </form>
        </section>

        {/* External Links List */}
        <section className="admin-card">
          <h2 className="admin-card-title">外链列表 ({items.length})</h2>
          {items.length === 0 ? (
            <div className="admin-empty">
              暂无外链。在上方添加后，前台顶部导航栏会自动展示下拉菜单。
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>名称 / 链接</th>
                    <th>分组</th>
                    <th>打开方式</th>
                    <th>状态</th>
                    <th>排序</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            fontWeight: 600,
                          }}
                        >
                          <NavTabIconSvg icon={item.icon} size={14} />
                          <span>{item.title}</span>
                        </div>
                        {item.description ? (
                          <div
                            style={{
                              fontSize: 12,
                              color: "var(--ink-secondary)",
                              marginTop: 2,
                            }}
                          >
                            {item.description}
                          </div>
                        ) : null}
                        <div
                          className="admin-mono"
                          style={{
                            fontSize: 11,
                            color: "var(--ink-muted)",
                            marginTop: 2,
                            wordBreak: "break-all",
                          }}
                        >
                          {item.url}
                        </div>
                      </td>
                      <td className="admin-nowrap">
                        {item.groupName || (
                          <span style={{ color: "var(--ink-muted)" }}>—</span>
                        )}
                      </td>
                      <td className="admin-nowrap">
                        <span className="admin-badge">
                          {item.openInNewTab ? "新窗口" : "当前页"}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          onClick={() => onToggleVisible(item)}
                        >
                          <span
                            className={`admin-badge ${item.isVisible ? "admin-badge-published" : ""}`}
                          >
                            {item.isVisible ? "显示" : "隐藏"}
                          </span>
                        </button>
                      </td>
                      <td className="admin-mono admin-num">{item.sortOrder}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: 4 }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            onClick={() => startEdit(item)}
                          >
                            <Pencil size={12} />
                            <span>编辑</span>
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            onClick={() => onDelete(item)}
                          >
                            <Trash2 size={12} />
                            <span>删除</span>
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
    </div>
  );
}
