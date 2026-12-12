"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import {
  NAV_TAB_ICON_LABELS,
  NavTabIconSvg,
} from "@/components/NavTabIconSvg";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import {
  DEFAULT_NAV_TABS,
  NAV_TAB_GROUP_LABELS,
  NAV_TAB_GROUPS,
  NAV_TAB_ICONS,
  resolveNavTabGroup,
  splitSiteNavTabs,
  type NavTabGroup,
  type NavTabIcon,
  type NavTabItem,
} from "@/server/modules/settings/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

export function NavTabsSettingsCard({
  initialNavTabs,
  onNotice,
}: {
  initialNavTabs: NavTabItem[];
  onNotice: (notice: AdminNotice) => void;
}) {
  const [navTabs, setNavTabs] = useState<NavTabItem[]>(initialNavTabs);
  const [navBusy, setNavBusy] = useState(false);

  function updateTab(index: number, patch: Partial<NavTabItem>) {
    setNavTabs((prev) =>
      prev.map((tab, i) => (i === index ? { ...tab, ...patch } : tab)),
    );
  }

  function moveTab(index: number, delta: -1 | 1) {
    setNavTabs((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const current = copy[index]!;
      copy[index] = copy[target]!;
      copy[target] = current;
      return copy;
    });
  }

  function addCustomTab() {
    setNavTabs((prev) => [
      ...prev,
      {
        id: `custom-${Date.now().toString(36)}`,
        label: "新栏目",
        href: "/",
        icon: "none",
        enabled: true,
        group: "primary",
      },
    ]);
  }

  function removeTab(index: number) {
    setNavTabs((prev) => prev.filter((_, i) => i !== index));
  }

  async function onSaveNavTabs() {
    onNotice(null);
    setNavBusy(true);
    try {
      await adminApi.put("/api/admin/settings", {
        settings: { "site.navTabs": navTabs },
      });
      onNotice({ type: "ok", text: "顶部导航 Tab 配置已保存并生效" });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存导航配置失败"),
      });
    } finally {
      setNavBusy(false);
    }
  }

  const headerItemCount = splitSiteNavTabs(navTabs).headerItems.length;

  return (
    <section className="admin-card">
      <h2 className="admin-card-title">
        <span>全站导航配置（名称 / 分组 / 图标 / 排序 / 显隐）</span>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={() => setNavTabs(DEFAULT_NAV_TABS)}
          >
            <RotateCcw size={12} />
            <span>恢复默认</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={addCustomTab}
          >
            <Plus size={12} />
            <span>新增 Tab</span>
          </button>
        </div>
      </h2>

      <p className="admin-help" style={{ marginBottom: 12 }}>
        归属「顶栏」直接作为一级入口展示；归属「藏馆」自动收拢至顶栏「藏馆 ⌄」下拉菜单（下拉菜单位置随列表中首个藏馆条目决定）；归属「页脚」展示在全站底部；
        <code>/search</code> 固定渲染为顶栏右侧 <code>⌘K</code> 按钮。
        {headerItemCount > 6 ? (
          <span style={{ color: "var(--accent)", marginLeft: 6 }}>
            当前顶栏共 {headerItemCount} 个入口，建议保持在 5–6 个以内以维持克制感。
          </span>
        ) : null}
      </p>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>显示</th>
              <th>名称</th>
              <th>归属分组</th>
              <th>图标</th>
              <th>跳转路径</th>
              <th style={{ textAlign: "right" }}>排序 / 删除</th>
            </tr>
          </thead>
          <tbody>
            {navTabs.map((tab, idx) => {
              const isSearchSlot =
                tab.href === "/search" || tab.id === "search";
              const currentGroup = resolveNavTabGroup(tab);
              return (
                <tr key={tab.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={tab.enabled}
                      onChange={(e) =>
                        updateTab(idx, { enabled: e.target.checked })
                      }
                      aria-label={`启用 ${tab.label}`}
                    />
                  </td>
                  <td style={{ minWidth: 110 }}>
                    <input
                      className="admin-input"
                      value={tab.label}
                      onChange={(e) => updateTab(idx, { label: e.target.value })}
                    />
                  </td>
                  <td style={{ minWidth: 112 }}>
                    {isSearchSlot ? (
                      <span className="admin-badge">搜索 ⌘K</span>
                    ) : (
                      <select
                        className="admin-select"
                        value={currentGroup}
                        onChange={(e) =>
                          updateTab(idx, {
                            group: e.target.value as NavTabGroup,
                          })
                        }
                        aria-label={`${tab.label} 归属分组`}
                      >
                        {NAV_TAB_GROUPS.map((groupKey) => (
                          <option key={groupKey} value={groupKey}>
                            {NAV_TAB_GROUP_LABELS[groupKey]}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td style={{ minWidth: 165 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          border: "1px solid var(--border)",
                          borderRadius: 3,
                          background: "var(--paper)",
                          flexShrink: 0,
                        }}
                      >
                        <NavTabIconSvg icon={tab.icon} size={14} />
                      </span>
                      <select
                        className="admin-select"
                        value={tab.icon}
                        onChange={(e) =>
                          updateTab(idx, { icon: e.target.value as NavTabIcon })
                        }
                      >
                        {NAV_TAB_ICONS.map((iconKey) => (
                          <option key={iconKey} value={iconKey}>
                            {NAV_TAB_ICON_LABELS[iconKey]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </td>
                  <td style={{ minWidth: 150 }}>
                    <input
                      className="admin-input admin-mono"
                      value={tab.href}
                      onChange={(e) => updateTab(idx, { href: e.target.value })}
                    />
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <div style={{ display: "inline-flex", gap: 4 }}>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        disabled={idx === 0}
                        onClick={() => moveTab(idx, -1)}
                        aria-label="上移"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        disabled={idx === navTabs.length - 1}
                        onClick={() => moveTab(idx, 1)}
                        aria-label="下移"
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        onClick={() => removeTab(idx)}
                        aria-label="删除"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ marginTop: 14 }}>
        <button
          type="button"
          className="admin-btn admin-btn-primary"
          disabled={navBusy}
          onClick={() => void onSaveNavTabs()}
        >
          <Save size={14} />
          <span>{navBusy ? "保存中…" : "保存导航 Tab 设置"}</span>
        </button>
      </div>
    </section>
  );
}
