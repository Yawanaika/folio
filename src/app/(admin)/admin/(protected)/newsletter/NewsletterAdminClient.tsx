"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { Send, Trash2 } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import type {
  NewsletterAdminOverview,
  NewsletterBroadcastDto,
} from "@/server/modules/newsletter/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

interface PostOption {
  id: number;
  title: string;
  slug: string;
  kind: string;
}

const STATUS_LABELS: Record<string, { text: string; cls: string }> = {
  active: { text: "已确认", cls: "admin-badge admin-badge-ok" },
  pending: { text: "待确认", cls: "admin-badge admin-badge-warn" },
  unsubscribed: { text: "已退订", cls: "admin-badge" },
};

export function NewsletterAdminClient({
  initialOverview,
  recentPosts,
}: {
  initialOverview: NewsletterAdminOverview;
  recentPosts: PostOption[];
}) {
  const [overview, setOverview] = useState(initialOverview);
  const [postId, setPostId] = useState<string>(
    recentPosts[0] ? String(recentPosts[0].id) : "",
  );
  const [customSubject, setCustomSubject] = useState("");
  const [introNote, setIntroNote] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  async function reload() {
    const next = await adminApi.get<NewsletterAdminOverview>(
      "/api/admin/newsletter",
    );
    setOverview(next);
  }

  async function onBroadcast(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!postId || sending) return;
    if (
      !window.confirm(
        `确认向全部 ${overview.stats.active} 位已确认订阅者发送本期邮件通讯？`,
      )
    ) {
      return;
    }
    setSending(true);
    setNotice(null);
    try {
      const res = await adminApi.post<NewsletterBroadcastDto>(
        "/api/admin/newsletter/broadcast",
        {
          postId: Number(postId),
          customSubject: customSubject.trim(),
          introNote: introNote.trim(),
        },
      );
      setCustomSubject("");
      setIntroNote("");
      await reload();
      setNotice({
        type: res.failedCount > 0 ? "error" : "ok",
        text: `推送完成：目标 ${res.recipientCount} 人，成功 ${res.sentCount}，失败 ${res.failedCount}。`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "推送通讯失败"),
      });
    } finally {
      setSending(false);
    }
  }

  const [deletingSubId, setDeletingSubId] = useState<number | null>(null);

  async function onDeleteSub(id: number, email: string) {
    if (deletingSubId === id) return;
    if (!window.confirm(`确认删除订阅者 ${email}？`)) return;
    setDeletingSubId(id);
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/newsletter/${id}`);
      await reload();
      setNotice({ type: "ok", text: "订阅记录已删除" });
    } catch (err) {
      setNotice({ type: "error", text: getApiErrorMessage(err, "删除失败") });
    } finally {
      setDeletingSubId(null);
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">邮件订阅 (Newsletter)</h1>
          <p className="admin-subtitle">
            复用评论模块的 Resend / SMTP / Webhook 邮件通道，支持双确认订阅、一键退订与文章推送
          </p>
        </div>
        <Link href="/admin/comments?panel=mail" className="admin-btn admin-btn-sm">
          配置邮件发送通道 →
        </Link>
      </header>

      {!overview.mailConfigured ? (
        <div className="admin-banner admin-banner-error">
          <span>
            尚未配置邮件发送通道。请前往「评论留言 → 高级设置」开启并填写 Resend API Key、SMTP（如 Oracle OCI）或自定义邮件 Webhook。
          </span>
        </div>
      ) : null}

      <AdminNoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <section className="admin-stat-grid">
        <div className="admin-stat-card">
          <div className="admin-stat-label">有效订阅者</div>
          <div className="admin-stat-value">{overview.stats.active}</div>
          <div className="admin-stat-hint">已完成双确认</div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-label">待确认</div>
          <div className="admin-stat-value">{overview.stats.pending}</div>
          <div className="admin-stat-hint">尚未点击验证链接</div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-label">已退订</div>
          <div className="admin-stat-value">{overview.stats.unsubscribed}</div>
          <div className="admin-stat-hint">已从推送名单排除</div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-label">历史推送期数</div>
          <div className="admin-stat-value">{overview.broadcasts.length}</div>
          <div className="admin-stat-hint">每封附带独立退订链接</div>
        </div>
      </section>

      <div className="admin-two-col">
        <section className="admin-card">
          <h2 className="admin-card-title">推送一期文章通讯</h2>
          <form onSubmit={onBroadcast} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="admin-field">
              <label className="admin-label">选择已发布公开文章</label>
              <select
                className="admin-select"
                value={postId}
                onChange={(e) => setPostId(e.target.value)}
              >
                {recentPosts.length === 0 ? (
                  <option value="">暂无已发布公开文章</option>
                ) : (
                  recentPosts.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.title}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="admin-field">
              <label className="admin-label">自定义邮件主题（留空自动生成）</label>
              <input
                className="admin-input"
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder="[站点名] 新文发布：文章标题"
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">卷首寄语（选填）</label>
              <textarea
                className="admin-textarea"
                rows={3}
                value={introNote}
                onChange={(e) => setIntroNote(e.target.value)}
                placeholder="给读者写几句简短问候或写作背景…"
              />
            </div>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={
                sending ||
                !overview.mailConfigured ||
                overview.stats.active === 0 ||
                !postId
              }
            >
              <Send size={14} />
              <span>
                {sending
                  ? "正在推送…"
                  : `发送给 ${overview.stats.active} 位订阅者`}
              </span>
            </button>
          </form>

          {overview.broadcasts.length > 0 ? (
            <div style={{ marginTop: 22 }}>
              <h3 className="admin-label" style={{ marginBottom: 8 }}>
                最近推送记录
              </h3>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>主题</th>
                      <th>成功/总数</th>
                      <th>时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.broadcasts.map((b) => (
                      <tr key={b.id}>
                        <td>{b.subject}</td>
                        <td className="admin-num">
                          {b.sentCount} / {b.recipientCount}
                        </td>
                        <td className="admin-num">
                          {formatDateTime(b.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </section>

        <section className="admin-card">
          <h2 className="admin-card-title">
            订阅者名录 ({overview.subscribers.length})
          </h2>
          {overview.subscribers.length === 0 ? (
            <div className="admin-empty">暂无邮件订阅者。</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>邮箱</th>
                    <th>状态</th>
                    <th>订阅时间</th>
                    <th style={{ textAlign: "right" }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.subscribers.map((sub) => {
                    const meta = STATUS_LABELS[sub.status] ?? {
                      text: sub.status,
                      cls: "admin-badge",
                    };
                    return (
                      <tr key={sub.id}>
                        <td className="admin-mono" style={{ fontSize: 12 }}>
                          {sub.email}
                        </td>
                        <td>
                          <span className={meta.cls}>{meta.text}</span>
                        </td>
                        <td className="admin-num">
                          {formatDateTime(sub.createdAt)}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            aria-label={`移除订阅者 ${sub.email}`}
                            title="移除订阅者"
                            disabled={deletingSubId === sub.id}
                            onClick={() => void onDeleteSub(sub.id, sub.email)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
