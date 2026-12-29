"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { Download, Eye, MailCheck, Send, Sparkles, Trash2 } from "lucide-react";
import {
  adminApi,
  downloadAdminFile,
  formatDateTime,
  getApiErrorMessage,
} from "@/lib/admin-api";
import type {
  NewsletterAdminOverview,
  NewsletterBroadcastDto,
  NewsletterMonthlyDigest,
  NewsletterPreviewResult,
} from "@/server/modules/newsletter/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { AdminModalDialog } from "../../_components/AdminModalDialog";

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
  const [mode, setMode] = useState<"post" | "custom">("post");
  const [postId, setPostId] = useState<string>(
    recentPosts[0] ? String(recentPosts[0].id) : "",
  );
  const [customSubject, setCustomSubject] = useState("");
  const [introNote, setIntroNote] = useState("");
  const [markdownBody, setMarkdownBody] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingDigest, setLoadingDigest] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [previewResult, setPreviewResult] =
    useState<NewsletterPreviewResult | null>(null);
  const [notice, setNotice] = useState<AdminNotice>(null);

  function buildPayload() {
    return mode === "post"
      ? {
          mode: "post" as const,
          postId: Number(postId),
          customSubject: customSubject.trim(),
          introNote: introNote.trim(),
        }
      : {
          mode: "custom" as const,
          customSubject: customSubject.trim(),
          introNote: introNote.trim(),
          markdownBody: markdownBody.trim(),
        };
  }

  const canCompose =
    mode === "post"
      ? Boolean(postId)
      : Boolean(customSubject.trim() && markdownBody.trim());

  async function onInsertMonthlyDigest() {
    if (loadingDigest) return;
    setLoadingDigest(true);
    setNotice(null);
    try {
      const digest = await adminApi.get<NewsletterMonthlyDigest>(
        "/api/admin/newsletter/digest?days=30",
      );
      setMode("custom");
      if (!customSubject.trim()) setCustomSubject(digest.subject);
      setMarkdownBody((prev) =>
        prev.trim() ? `${prev.trim()}\n\n${digest.markdown}` : digest.markdown,
      );
      setNotice({
        type: "ok",
        text: `已插入近 30 天摘要（${digest.counts.posts} 篇文章/笔记、${digest.counts.books} 本书、${digest.counts.albums} 本影集、${digest.counts.memos} 条碎碎念）`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "生成本月摘要失败"),
      });
    } finally {
      setLoadingDigest(false);
    }
  }

  async function onPreview() {
    if (!canCompose || previewing) return;
    setPreviewing(true);
    setNotice(null);
    try {
      const res = await adminApi.post<NewsletterPreviewResult>(
        "/api/admin/newsletter/preview",
        buildPayload(),
      );
      setPreviewResult(res);
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "渲染预览失败"),
      });
    } finally {
      setPreviewing(false);
    }
  }

  async function onSendTest() {
    if (!canCompose || !testEmail.trim() || sendingTest) return;
    setSendingTest(true);
    setNotice(null);
    try {
      const res = await adminApi.post<{ ok: boolean; email: string }>(
        "/api/admin/newsletter/test",
        {
          ...buildPayload(),
          testEmail: testEmail.trim(),
        },
      );
      setNotice({ type: "ok", text: `测试邮件已发送至 ${res.email}` });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "发送测试邮件失败"),
      });
    } finally {
      setSendingTest(false);
    }
  }

  async function reload() {
    const next = await adminApi.get<NewsletterAdminOverview>(
      "/api/admin/newsletter",
    );
    setOverview(next);
  }

  async function onBroadcast(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canCompose || sending) return;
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
        buildPayload(),
      );
      setCustomSubject("");
      setIntroNote("");
      if (mode === "custom") setMarkdownBody("");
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
          <h2 className="admin-card-title">
            <span>撰写与推送期刊</span>
            <div style={{ display: "inline-flex", gap: 4 }}>
              <button
                type="button"
                className={`admin-btn admin-btn-sm${mode === "post" ? " admin-btn-primary" : ""}`}
                onClick={() => setMode("post")}
              >
                单篇文章
              </button>
              <button
                type="button"
                className={`admin-btn admin-btn-sm${mode === "custom" ? " admin-btn-primary" : ""}`}
                onClick={() => setMode("custom")}
              >
                自定义月报 / 合集
              </button>
            </div>
          </h2>
          <form onSubmit={onBroadcast} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {mode === "post" ? (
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
            ) : null}

            <div className="admin-field">
              <label className="admin-label">
                {mode === "custom" ? "期刊邮件主题 *" : "自定义邮件主题（留空自动生成）"}
              </label>
              <input
                className="admin-input"
                value={customSubject}
                required={mode === "custom"}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder={
                  mode === "custom"
                    ? "[站点名] 2026 年 12 月更新月报"
                    : "[站点名] 新文发布：文章标题"
                }
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">卷首寄语（选填）</label>
              <textarea
                className="admin-textarea"
                rows={2}
                value={introNote}
                onChange={(e) => setIntroNote(e.target.value)}
                placeholder="给读者写几句简短问候或写作背景…"
              />
            </div>

            {mode === "custom" ? (
              <div className="admin-field">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    marginBottom: 4,
                  }}
                >
                  <label className="admin-label" style={{ margin: 0 }}>
                    期刊正文（支持 Markdown）*
                  </label>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    disabled={loadingDigest}
                    onClick={() => void onInsertMonthlyDigest()}
                  >
                    <Sparkles size={12} />
                    <span>{loadingDigest ? "汇总中…" : "一键插入本月更新摘要"}</span>
                  </button>
                </div>
                <textarea
                  className="admin-textarea admin-mono"
                  rows={8}
                  required
                  value={markdownBody}
                  onChange={(e) => setMarkdownBody(e.target.value)}
                  placeholder="撰写本期月报、合集推荐或生活近况，支持 Markdown 标题、列表与链接…"
                />
              </div>
            ) : null}

            <div
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                disabled={!canCompose || previewing}
                onClick={() => void onPreview()}
              >
                <Eye size={13} />
                <span>{previewing ? "渲染中…" : "HTML 预览"}</span>
              </button>
            </div>

            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={
                sending ||
                !overview.mailConfigured ||
                overview.stats.active === 0 ||
                !canCompose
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

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onSendTest();
            }}
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              alignItems: "center",
              marginTop: 12,
              paddingTop: 12,
              borderTop: "1px dashed var(--border)",
            }}
          >
            <input
              type="email"
              aria-label="测试收件邮箱"
              className="admin-input admin-mono"
              style={{ flex: "1 1 180px", height: 32 }}
              placeholder="测试收件邮箱…"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
            />
            <button
              type="submit"
              className="admin-btn admin-btn-sm"
              disabled={
                !canCompose ||
                !testEmail.trim() ||
                sendingTest ||
                !overview.mailConfigured
              }
            >
              <MailCheck size={13} />
              <span>{sendingTest ? "发送中…" : "发送测试"}</span>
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
            <span>订阅者名录 ({overview.subscribers.length})</span>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={exportingCsv}
              onClick={async () => {
                if (exportingCsv) return;
                setExportingCsv(true);
                setNotice(null);
                try {
                  await downloadAdminFile(
                    "/api/admin/newsletter/export",
                    "folio-subscribers.csv",
                  );
                } catch (err) {
                  setNotice({
                    type: "error",
                    text: getApiErrorMessage(err, "导出订阅者 CSV 失败"),
                  });
                } finally {
                  setExportingCsv(false);
                }
              }}
            >
              <Download size={13} />
              <span>{exportingCsv ? "导出中…" : "导出 CSV"}</span>
            </button>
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

      <AdminModalDialog
        open={previewResult !== null}
        title={previewResult ? `邮件 HTML 预览：${previewResult.subject}` : "邮件 HTML 预览"}
        subtitle="以下为沙箱隔离渲染效果，退订链接在正式群发时自动替换为每位订阅者的专属令牌"
        size="xl"
        onClose={() => setPreviewResult(null)}
      >
        {previewResult ? (
          <iframe
            title="Newsletter HTML 预览"
            sandbox=""
            srcDoc={previewResult.html}
            style={{
              width: "100%",
              height: "65vh",
              border: "1px solid var(--border)",
              borderRadius: 6,
              background: "#f7f5f0",
            }}
          />
        ) : null}
      </AdminModalDialog>
    </div>
  );
}
