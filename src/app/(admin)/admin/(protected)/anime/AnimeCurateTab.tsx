"use client";

import { useMemo, useState, type SubmitEvent } from "react";
import { Eye, EyeOff, Pencil, Pin, Save, X } from "lucide-react";
import {
  ANIME_MEDIA_TYPES,
  ANIME_MEDIA_TYPE_SHORT_LABELS,
  ANIME_STATUSES,
  ANIME_STATUS_LABELS,
  getAnimeStatusLabel,
  type AnimeAdminItemDto,
  type AnimeMediaType,
  type AnimeStatus,
  type UpdateAnimeItemAnnotationInput,
} from "@/server/modules/anime/contracts";
import { AdminImageField } from "../../_components/AdminImageField";

export function AnimeCurateTab({
  items,
  onUpdateAnnotation,
}: {
  items: AnimeAdminItemDto[];
  onUpdateAnnotation: (
    subjectId: number,
    patch: UpdateAnimeItemAnnotationInput,
    okMessage?: string,
  ) => Promise<boolean>;
}) {
  const [mediaFilter, setMediaFilter] = useState<"all" | AnimeMediaType>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AnimeStatus>("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [editing, setEditing] = useState<AnimeAdminItemDto | null>(null);

  const [editBadge, setEditBadge] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editCoverUrl, setEditCoverUrl] = useState("");
  const [editPinned, setEditPinned] = useState(false);
  const [editHidden, setEditHidden] = useState(false);

  const filtered = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return items.filter((item) => {
      if (mediaFilter !== "all" && item.mediaType !== mediaFilter) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (kw) {
        const hay = `${item.displayTitle} ${item.name} ${item.badge} ${item.customNote} ${item.userComment}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [items, mediaFilter, statusFilter, query]);

  function openEditor(item: AnimeAdminItemDto) {
    setEditing(item);
    setEditBadge(item.badge);
    setEditNote(item.customNote);
    setEditCoverUrl(item.customCoverUrl);
    setEditPinned(item.pinned);
    setEditHidden(item.hidden);
  }

  async function quickToggle(
    item: AnimeAdminItemDto,
    field: "pinned" | "hidden",
  ) {
    setBusyId(item.subjectId);
    try {
      const nextVal = !item[field];
      await onUpdateAnnotation(
        item.subjectId,
        { [field]: nextVal },
        field === "pinned"
          ? nextVal
            ? `已将《${item.displayTitle}》设为精选置顶`
            : `已取消《${item.displayTitle}》置顶`
          : nextVal
            ? `已在前台隐藏《${item.displayTitle}》`
            : `已恢复前台展示《${item.displayTitle}》`,
      );
    } finally {
      setBusyId(null);
    }
  }

  async function saveEditor(e: SubmitEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusyId(editing.subjectId);
    try {
      const ok = await onUpdateAnnotation(
        editing.subjectId,
        {
          badge: editBadge.trim(),
          customNote: editNote.trim(),
          customCoverUrl: editCoverUrl.trim(),
          pinned: editPinned,
          hidden: editHidden,
        },
        `已更新《${editing.displayTitle}》的站内批注`,
      );
      if (ok) {
        setEditing(null);
      }
    } finally {
      setBusyId(null);
    }
  }

  if (items.length === 0) {
    return (
      <section className="admin-card">
        <h2 className="admin-card-title">本地番剧台账</h2>
        <p className="admin-help">
          SQLite 中暂无同步到的番剧数据。请先在「Bangumi 同步」填写用户名并点击右上角「立即同步 Bangumi」。
        </p>
      </section>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="admin-card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: 14,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`admin-btn admin-btn-sm${mediaFilter === "all" ? " admin-btn-primary" : ""}`}
                onClick={() => setMediaFilter("all")}
              >
                全部分类 ({items.length})
              </button>
              {ANIME_MEDIA_TYPES.map((mt) => {
                const count = items.filter((i) => i.mediaType === mt).length;
                return (
                  <button
                    key={mt}
                    type="button"
                    className={`admin-btn admin-btn-sm${mediaFilter === mt ? " admin-btn-primary" : ""}`}
                    onClick={() => setMediaFilter(mt)}
                  >
                    {ANIME_MEDIA_TYPE_SHORT_LABELS[mt]} ({count})
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`admin-btn admin-btn-sm${statusFilter === "all" ? " admin-btn-primary" : ""}`}
                onClick={() => setStatusFilter("all")}
              >
                全部状态 (
                {mediaFilter === "all"
                  ? items.length
                  : items.filter((i) => i.mediaType === mediaFilter).length}
                )
              </button>
              {ANIME_STATUSES.map((st) => {
                const count = items.filter(
                  (i) =>
                    (mediaFilter === "all" || i.mediaType === mediaFilter) &&
                    i.status === st,
                ).length;
                return (
                  <button
                    key={st}
                    type="button"
                    className={`admin-btn admin-btn-sm${statusFilter === st ? " admin-btn-primary" : ""}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {ANIME_STATUS_LABELS[st]} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          <input
            type="search"
            className="admin-input"
            style={{ width: 220 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索番名或批注…"
          />
        </div>

        <p className="admin-help" style={{ marginBottom: 12 }}>
          以下批注（置顶、隐藏、自定义徽标、站内长评、自定义封面）独立保存在 SQLite，下次同步 Bangumi 不会覆盖。
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filtered.slice(0, 100).map((item) => {
            const busy = busyId === item.subjectId;
            return (
              <div
                key={item.subjectId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "10px 12px",
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                  opacity: item.hidden ? 0.55 : 1,
                  flexWrap: "wrap",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    minWidth: 0,
                    flex: "1 1 260px",
                  }}
                >
                  {item.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.coverUrl}
                      alt={item.displayTitle}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      style={{
                        width: 40,
                        height: 54,
                        objectFit: "cover",
                        borderRadius: 4,
                        flexShrink: 0,
                        border: "1px solid var(--border)",
                      }}
                    />
                  ) : null}
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      <strong style={{ fontSize: 14 }}>
                        {item.displayTitle}
                      </strong>
                      <span className="admin-badge">
                        {ANIME_MEDIA_TYPE_SHORT_LABELS[item.mediaType]}
                      </span>
                      <span className="admin-badge">
                        {getAnimeStatusLabel(item.status, item.mediaType)}
                      </span>
                      {item.pinned ? (
                        <span className="admin-badge">精选置顶</span>
                      ) : null}
                      {item.badge ? (
                        <span className="admin-badge">{item.badge}</span>
                      ) : null}
                      {item.hidden ? (
                        <span className="admin-badge">已隐藏</span>
                      ) : null}
                    </div>
                    <div
                      className="admin-help"
                      style={{ marginTop: 3, fontSize: 12 }}
                    >
                      ID #{item.subjectId}
                      {item.mediaType === "book" &&
                      (item.volumes > 0 || item.volStatus > 0)
                        ? item.volumes > 0
                          ? ` · VOL ${item.volStatus}/${item.volumes}`
                          : ` · VOL ${item.volStatus}`
                        : item.eps > 0
                          ? ` · EP ${item.epStatus}/${item.eps}`
                          : item.epStatus > 0
                            ? ` · EP ${item.epStatus}`
                            : ""}
                      {item.userRate > 0 ? ` · 个人 ★${item.userRate}` : ""}
                      {item.bgmScore > 0 ? ` · BGM ${item.bgmScore}` : ""}
                      {item.effectiveNote
                        ? ` · ${item.effectiveNote.slice(0, 48)}`
                        : ""}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className={`admin-btn admin-btn-sm${item.pinned ? " admin-btn-primary" : ""}`}
                    disabled={busy}
                    onClick={() => void quickToggle(item, "pinned")}
                    title={item.pinned ? "取消置顶" : "设为精选置顶"}
                  >
                    <Pin size={13} />
                    <span>{item.pinned ? "已置顶" : "置顶"}</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    disabled={busy}
                    onClick={() => void quickToggle(item, "hidden")}
                    title={item.hidden ? "恢复显示" : "前台隐藏"}
                  >
                    {item.hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>{item.hidden ? "显示" : "隐藏"}</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    disabled={busy}
                    onClick={() => openEditor(item)}
                  >
                    <Pencil size={13} />
                    <span>批注</span>
                  </button>
                </div>
              </div>
            );
          })}
          {filtered.length > 100 ? (
            <p className="admin-help">
              当前仅渲染前 100 条匹配记录（共 {filtered.length} 条），请使用搜索框精确查找。
            </p>
          ) : null}
        </div>
      </section>

      {/* Inline Annotation Modal */}
      {editing ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="anime-curate-modal-title"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (
              e.key === "Escape" &&
              !(e.target instanceof Element && e.target.closest("dialog[open]"))
            ) {
              setEditing(null);
            }
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "rgba(0,0,0,0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditing(null);
          }}
        >
          <form
            onSubmit={saveEditor}
            className="admin-card"
            style={{ width: "min(540px, 100%)", margin: 0 }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 14,
              }}
            >
              <h3 id="anime-curate-modal-title" style={{ margin: 0, fontSize: 16 }}>
                编辑批注：{editing.displayTitle}
              </h3>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => setEditing(null)}
                aria-label="关闭"
              >
                <X size={14} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="admin-field" style={{ margin: 0 }}>
                <label className="admin-label">自定义角标 / 徽标（可选）</label>
                <input
                  className="admin-input"
                  value={editBadge}
                  maxLength={24}
                  onChange={(e) => setEditBadge(e.target.value)}
                  placeholder="例如：年度十佳、必看、二刷"
                />
              </div>

              <div className="admin-field" style={{ margin: 0 }}>
                <label className="admin-label">
                  站内自定义短评（优先于 Bangumi 原吐槽展示）
                </label>
                <textarea
                  className="admin-input"
                  rows={4}
                  maxLength={500}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder={
                    editing.userComment
                      ? `留空将展示 Bangumi 原吐槽：${editing.userComment}`
                      : "写一段给访客看的个人简评或推荐语…"
                  }
                />
              </div>

              <AdminImageField
                label="自定义封面 URL（可选，留空用 Bangumi 封面）"
                value={editCoverUrl}
                onChange={setEditCoverUrl}
                placeholder="https://... 或站内媒体路径"
              />

              <div style={{ display: "flex", gap: 18 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={editPinned}
                    onChange={(e) => setEditPinned(e.target.checked)}
                  />
                  <span>设为精选置顶</span>
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={editHidden}
                    onChange={(e) => setEditHidden(e.target.checked)}
                  />
                  <span>在前台隐藏</span>
                </label>
              </div>

              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={busyId === editing.subjectId}
                >
                  <Save size={14} />
                  <span>保存批注</span>
                </button>
                <button
                  type="button"
                  className="admin-btn"
                  onClick={() => setEditing(null)}
                >
                  取消
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
