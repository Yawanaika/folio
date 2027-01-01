"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { BookMarked, Plus, Search, Trash2 } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import {
  BOOK_STATUS_LABELS,
  BOOK_STATUSES,
  type BookStatusKey,
} from "@/lib/books-meta";
import type {
  BookDto,
  BookIsbnLookupResult,
} from "@/server/modules/books/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { AdminImageField } from "../../_components/AdminImageField";

export function BooksAdminClient({ initialItems }: { initialItems: BookDto[] }) {
  const [items, setItems] = useState<BookDto[]>(initialItems);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [isbn, setIsbn] = useState("");
  const [cover, setCover] = useState("");
  const [status, setStatus] = useState<BookStatusKey>("reading");
  const [rating, setRating] = useState("0");
  const [progress, setProgress] = useState("");
  const [category, setCategory] = useState("");
  const [review, setReview] = useState("");
  const [quote, setQuote] = useState("");
  const [noteSlug, setNoteSlug] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [startedAt, setStartedAt] = useState("");
  const [finishedAt, setFinishedAt] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [sortOrder, setSortOrder] = useState("0");

  const [saving, setSaving] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setAuthor("");
    setIsbn("");
    setCover("");
    setStatus("reading");
    setRating("0");
    setProgress("");
    setCategory("");
    setReview("");
    setQuote("");
    setNoteSlug("");
    setExternalUrl("");
    setStartedAt("");
    setFinishedAt("");
    setIsPinned(false);
    setIsVisible(true);
    setSortOrder("0");
  }

  function startEdit(item: BookDto) {
    setEditingId(item.id);
    setTitle(item.title);
    setAuthor(item.author);
    setIsbn(item.isbn);
    setCover(item.cover);
    setStatus(item.status);
    setRating(String(item.rating));
    setProgress(item.progress);
    setCategory(item.category);
    setReview(item.review);
    setQuote(item.quote);
    setNoteSlug(item.noteSlug);
    setExternalUrl(item.externalUrl);
    setStartedAt(item.startedAt);
    setFinishedAt(item.finishedAt);
    setIsPinned(item.isPinned);
    setIsVisible(item.isVisible);
    setSortOrder(String(item.sortOrder));
    setNotice(null);
  }

  async function reload() {
    const res = await adminApi.get<{ items: BookDto[] }>("/api/admin/books");
    setItems(res.items);
  }

  async function onLookupIsbn() {
    if (!isbn.trim() || lookingUp) return;
    setLookingUp(true);
    setNotice(null);
    try {
      const info = await adminApi.post<BookIsbnLookupResult>(
        "/api/admin/books/isbn",
        { isbn: isbn.trim() },
      );
      if (info.title) setTitle(info.title);
      if (info.author) setAuthor(info.author);
      if (info.cover) setCover(info.cover);
      if (info.externalUrl) setExternalUrl(info.externalUrl);
      if (info.category && !category) setCategory(info.category);
      setNotice({ type: "ok", text: `已从 OpenLibrary 补全《${info.title}》信息` });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "ISBN 查询失败") });
    } finally {
      setLookingUp(false);
    }
  }

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const payload = {
        title: title.trim(),
        author: author.trim(),
        isbn: isbn.trim(),
        cover: cover.trim(),
        status,
        rating: Number.parseInt(rating, 10) || 0,
        progress: progress.trim(),
        category: category.trim(),
        review: review.trim(),
        quote: quote.trim(),
        noteSlug: noteSlug.trim(),
        externalUrl: externalUrl.trim(),
        startedAt: startedAt.trim(),
        finishedAt: finishedAt.trim(),
        isPinned,
        isVisible,
        sortOrder: Number.parseInt(sortOrder, 10) || 0,
      };
      if (editingId) {
        await adminApi.patch(`/api/admin/books/${editingId}`, payload);
        setNotice({ type: "ok", text: "书籍记录已更新" });
      } else {
        await adminApi.post("/api/admin/books", payload);
        setNotice({ type: "ok", text: "书籍已加入书架" });
      }
      resetForm();
      await reload();
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "保存失败") });
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(item: BookDto) {
    if (!window.confirm(`确认删除《${item.title}》？`)) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/books/${item.id}`);
      if (editingId === item.id) resetForm();
      await reload();
      setNotice({ type: "ok", text: "书籍已删除" });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "删除失败") });
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">书单与读书笔记</h1>
          <p className="admin-subtitle">
            管理案头书架、阅读进度、摘录与站内读书笔记双链；在读书籍会自动同步展示至 /now
          </p>
        </div>
        <Link
          href="/books"
          target="_blank"
          rel="noopener noreferrer"
          className="admin-btn admin-btn-sm"
        >
          <BookMarked size={14} />
          <span>预览前台书单</span>
        </Link>
      </header>

      <AdminNoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="admin-two-col">
        <section className="admin-card">
          <h2 className="admin-card-title">
            {editingId ? `编辑书籍 #${editingId}` : "添加书籍"}
          </h2>
          <form onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="admin-field">
              <label className="admin-label">ISBN（可选，支持一键抓取书目）</label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="admin-input admin-mono"
                  value={isbn}
                  onChange={(e) => setIsbn(e.target.value)}
                  placeholder="9780143127741"
                />
                <button
                  type="button"
                  className="admin-btn"
                  disabled={lookingUp || !isbn.trim()}
                  onClick={() => void onLookupIsbn()}
                >
                  <Search size={13} />
                  <span>{lookingUp ? "查询中…" : "抓取书目"}</span>
                </button>
              </div>
            </div>

            <div className="admin-grid-2">
              <div className="admin-field">
                <label className="admin-label">书名 *</label>
                <input
                  className="admin-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">作者</label>
                <input
                  className="admin-input"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">阅读状态</label>
                <select
                  className="admin-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as BookStatusKey)}
                >
                  {BOOK_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {BOOK_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="admin-field">
                <label className="admin-label">评分（0–5）</label>
                <input
                  type="number"
                  min={0}
                  max={5}
                  className="admin-input admin-mono"
                  value={rating}
                  onChange={(e) => setRating(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">当前进度</label>
                <input
                  className="admin-input"
                  value={progress}
                  onChange={(e) => setProgress(e.target.value)}
                  placeholder="例如：第 4 章 / 65%"
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">分类标签</label>
                <input
                  className="admin-input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="例如：计算机 / 文学 / 历史"
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">关联站内读书笔记 Slug</label>
                <input
                  className="admin-input admin-mono"
                  value={noteSlug}
                  onChange={(e) => setNoteSlug(e.target.value)}
                  placeholder="例如：ddia-reading-notes"
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">排序权重</label>
                <input
                  type="number"
                  className="admin-input admin-mono"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">开始日期</label>
                <input
                  className="admin-input admin-mono"
                  value={startedAt}
                  onChange={(e) => setStartedAt(e.target.value)}
                  placeholder="2026-04"
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">读完日期</label>
                <input
                  className="admin-input admin-mono"
                  value={finishedAt}
                  onChange={(e) => setFinishedAt(e.target.value)}
                  placeholder="2026-05"
                />
              </div>
            </div>

            <AdminImageField
              label="封面图 URL"
              value={cover}
              onChange={setCover}
              placeholder="https://... 或 /m/..."
              onError={(msg) => setNotice({ type: "error", text: msg })}
            />

            <div className="admin-field">
              <label className="admin-label">豆瓣 / NeoDB / 书籍外链（选填）</label>
              <input
                className="admin-input admin-mono"
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">喜欢的一句摘录（选填）</label>
              <textarea
                className="admin-textarea"
                rows={2}
                value={quote}
                onChange={(e) => setQuote(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">短评 / 感想（选填）</label>
              <textarea
                className="admin-textarea"
                rows={3}
                value={review}
                onChange={(e) => setReview(e.target.value)}
              />
            </div>

            <div style={{ display: "flex", gap: 18 }}>
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                />
                <span>书架置顶</span>
              </label>
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={isVisible}
                  onChange={(e) => setIsVisible(e.target.checked)}
                />
                <span>前台公开展示</span>
              </label>
            </div>

            <div className="admin-actions">
              <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                <Plus size={14} />
                <span>{saving ? "保存中…" : editingId ? "保存修改" : "加入书架"}</span>
              </button>
              {editingId ? (
                <button type="button" className="admin-btn" onClick={resetForm}>
                  取消编辑
                </button>
              ) : null}
            </div>
          </form>
        </section>

        <section className="admin-card">
          <h2 className="admin-card-title">全部书籍 ({items.length})</h2>
          {items.length === 0 ? (
            <div className="admin-empty">书架暂空，在左侧录入第一本书。</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>书名 / 作者</th>
                    <th>状态</th>
                    <th>评分</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.title}</div>
                        <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                          {item.author || "—"}
                          {item.noteSlug ? ` · 笔记:${item.noteSlug}` : ""}
                        </div>
                      </td>
                      <td>
                        <span className="admin-badge">
                          {BOOK_STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td className="admin-num">
                        {item.rating > 0 ? `${item.rating}★` : "—"}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            onClick={() => startEdit(item)}
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            aria-label={`删除书籍 ${item.title}`}
                            title="删除书籍"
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
    </div>
  );
}
