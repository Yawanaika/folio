"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, Plus, Save, Trash2 } from "lucide-react";
import { adminApi, ApiClientError, formatDateTime } from "@/lib/admin-api";
import type {
  NowEntry,
  NowPageConfig,
  NowSection,
} from "@/server/modules/now/contracts";

export function NowAdminClient({
  initialConfig,
}: {
  initialConfig: NowPageConfig;
}) {
  const [title, setTitle] = useState(initialConfig.title);
  const [subtitle, setSubtitle] = useState(initialConfig.subtitle);
  const [location, setLocation] = useState(initialConfig.location);
  const [status, setStatus] = useState(initialConfig.status);
  const [sections, setSections] = useState<NowSection[]>(initialConfig.sections);
  const [markdown, setMarkdown] = useState(initialConfig.markdown);
  const [updatedAt, setUpdatedAt] = useState(initialConfig.updatedAt ?? "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  function addSection() {
    setSections((prev) => [
      ...prev,
      {
        id: `sec-${Date.now().toString(36)}`,
        label: "新栏目",
        subtitle: "",
        items: [],
      },
    ]);
  }

  function updateSection(idx: number, patch: Partial<NowSection>) {
    setSections((prev) =>
      prev.map((sec, i) => (i === idx ? { ...sec, ...patch } : sec)),
    );
  }

  function removeSection(idx: number) {
    setSections((prev) => prev.filter((_, i) => i !== idx));
  }

  function addEntry(secIdx: number) {
    setSections((prev) =>
      prev.map((sec, i) =>
        i === secIdx
          ? {
              ...sec,
              items: [
                ...sec.items,
                {
                  id: `item-${Date.now().toString(36)}-${sec.items.length}`,
                  title: "",
                  note: "",
                  status: "",
                  url: "",
                },
              ],
            }
          : sec,
      ),
    );
  }

  function updateEntry(
    secIdx: number,
    entryIdx: number,
    patch: Partial<NowEntry>,
  ) {
    setSections((prev) =>
      prev.map((sec, i) =>
        i === secIdx
          ? {
              ...sec,
              items: sec.items.map((item, j) =>
                j === entryIdx ? { ...item, ...patch } : item,
              ),
            }
          : sec,
      ),
    );
  }

  function removeEntry(secIdx: number, entryIdx: number) {
    setSections((prev) =>
      prev.map((sec, i) =>
        i === secIdx
          ? { ...sec, items: sec.items.filter((_, j) => j !== entryIdx) }
          : sec,
      ),
    );
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setSaving(true);
    try {
      const cleanedSections = sections.map((sec) => ({
        ...sec,
        label: sec.label.trim() || "未命名",
        subtitle: sec.subtitle.trim(),
        items: sec.items
          .filter((item) => item.title.trim().length > 0)
          .map((item) => ({
            ...item,
            title: item.title.trim(),
            note: item.note.trim(),
            status: item.status.trim(),
            url: item.url.trim(),
          })),
      }));

      const saved = await adminApi.put<NowPageConfig>("/api/admin/now", {
        title: title.trim() || "此刻 · Now",
        subtitle: subtitle.trim(),
        location: location.trim(),
        status: status.trim(),
        sections: cleanedSections,
        markdown,
      });
      setSections(saved.sections);
      setUpdatedAt(saved.updatedAt ?? "");
      setNotice({ type: "ok", text: "Now 页面已保存并更新时间戳" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存失败",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">此刻 · Now 页面</h1>
          <p className="admin-subtitle">
            记录你最近在忙什么、在学什么、在读什么与在玩什么
            {updatedAt ? ` · 上次更新：${formatDateTime(updatedAt)}` : ""}
          </p>
        </div>
        <div className="admin-actions">
          <Link href="/now" target="_blank" className="admin-btn">
            <span>查看 /now 页面</span>
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </header>

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

      <form
        onSubmit={onSave}
        style={{ display: "flex", flexDirection: "column", gap: 20 }}
      >
        <section className="admin-card">
          <h2 className="admin-card-title">页头与当前状态</h2>
          <div className="admin-form-grid-2">
            <div className="admin-field">
              <label className="admin-label">页面标题</label>
              <input
                className="admin-input"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">当前坐标（留空沿用首页名片）</label>
              <input
                className="admin-input"
                placeholder="如：Shanghai / Remote"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
            <div className="admin-field admin-form-span-2">
              <label className="admin-label">一句话简介</label>
              <input
                className="admin-input"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
              />
            </div>
            <div className="admin-field admin-form-span-2">
              <label className="admin-label">当下状态横幅</label>
              <input
                className="admin-input"
                placeholder="如：正在打磨新产品、早睡早起与备战半马"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              />
            </div>
          </div>
        </section>

        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>结构化近况卡片（在忙 / 在学 / 在读 / 在玩）</span>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={sections.length >= 8}
              onClick={addSection}
            >
              <Plus size={12} />
              <span>新增分组</span>
            </button>
          </h2>

          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {sections.map((sec, secIdx) => (
              <div key={sec.id} className="admin-now-sec-box">
                <div className="admin-now-sec-head">
                  <input
                    className="admin-input"
                    style={{ maxWidth: 180 }}
                    placeholder="分组名（如：在忙什么）"
                    value={sec.label}
                    onChange={(e) =>
                      updateSection(secIdx, { label: e.target.value })
                    }
                  />
                  <input
                    className="admin-input admin-mono"
                    style={{ maxWidth: 160 }}
                    placeholder="英文副标（可选）"
                    value={sec.subtitle}
                    onChange={(e) =>
                      updateSection(secIdx, { subtitle: e.target.value })
                    }
                  />
                  <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => addEntry(secIdx)}
                    >
                      <Plus size={12} />
                      <span>添加条目</span>
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-danger"
                      onClick={() => removeSection(secIdx)}
                      aria-label="删除分组"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {sec.items.length === 0 ? (
                  <div className="admin-help" style={{ paddingTop: 8 }}>
                    该分组暂无条目（空白分组不会在前台显示）。
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
                    {sec.items.map((item, entryIdx) => (
                      <div key={item.id} className="admin-now-entry-row">
                        <input
                          className="admin-input"
                          placeholder="标题 *"
                          value={item.title}
                          onChange={(e) =>
                            updateEntry(secIdx, entryIdx, {
                              title: e.target.value,
                            })
                          }
                        />
                        <input
                          className="admin-input"
                          placeholder="状态标签（如：进行中 / 60%）"
                          value={item.status}
                          onChange={(e) =>
                            updateEntry(secIdx, entryIdx, {
                              status: e.target.value,
                            })
                          }
                        />
                        <input
                          className="admin-input admin-mono"
                          placeholder="关联链接（可选 https://）"
                          value={item.url}
                          onChange={(e) =>
                            updateEntry(secIdx, entryIdx, {
                              url: e.target.value,
                            })
                          }
                        />
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-danger"
                          onClick={() => removeEntry(secIdx, entryIdx)}
                          aria-label="删除条目"
                        >
                          <Trash2 size={12} />
                        </button>
                        <input
                          className="admin-input"
                          style={{ gridColumn: "1 / -1" }}
                          placeholder="简短补充说明（可选）"
                          value={item.note}
                          onChange={(e) =>
                            updateEntry(secIdx, entryIdx, {
                              note: e.target.value,
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="admin-card">
          <h2 className="admin-card-title">补充随笔（Markdown，可选）</h2>
          <textarea
            className="admin-textarea admin-mono"
            rows={8}
            placeholder="可以补充这段时间的阶段小结、生活节奏、计划清单等 Markdown 内容…"
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
          />
          <div style={{ marginTop: 14 }}>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={saving}
            >
              <Save size={14} />
              <span>{saving ? "保存中…" : "保存 Now 页面"}</span>
            </button>
          </div>
        </section>
      </form>
    </div>
  );
}
