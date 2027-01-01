"use client";

import Link from "next/link";
import { useRef, useState, type SubmitEvent } from "react";
import {
  Check,
  MessageSquareReply,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import type { CommentStatus, CommentTargetType } from "@/server/db/schema";
import type {
  AdminCommentDto,
  AdminCommentListResult,
  CommentNotificationConfigView,
  EmailProvider,
  SmtpSecurityMode,
} from "@/server/modules/comments/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";

const TARGET_LABELS: Record<CommentTargetType, string> = {
  guestbook: "留言板",
  post: "文章/笔记",
  memo: "碎碎念",
  photo: "照片墙",
};

const STATUS_META: Record<CommentStatus, { label: string; cls: string }> = {
  approved: { label: "已展示", cls: "admin-badge admin-badge-ok" },
  pending: { label: "待审核", cls: "admin-badge admin-badge-warn" },
  spam: { label: "垃圾", cls: "admin-badge" },
};

export function CommentsAdminClient({
  initialData,
  initialNotificationConfig,
  initialOpenAdvanced = false,
}: {
  initialData: AdminCommentListResult;
  initialNotificationConfig: CommentNotificationConfigView;
  initialOpenAdvanced?: boolean;
}) {
  const [items, setItems] = useState<AdminCommentDto[]>(initialData.items);
  const [pendingCount, setPendingCount] = useState(initialData.pendingCount);
  const [requireApproval, setRequireApproval] = useState(
    initialData.settings.requireApproval,
  );
  const [allowGuestComments, setAllowGuestComments] = useState(
    initialData.settings.allowGuestComments,
  );
  const [statusFilter, setStatusFilter] = useState<"" | CommentStatus>("");
  const [targetFilter, setTargetFilter] = useState<"" | CommentTargetType>("");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(initialOpenAdvanced);
  const [blockedKeywordsText, setBlockedKeywordsText] = useState(
    (initialData.settings.blockedKeywords ?? []).join("\n"),
  );
  const [maxLinks, setMaxLinks] = useState(
    String(initialData.settings.maxLinks ?? 3),
  );
  const [turnstileEnabled, setTurnstileEnabled] = useState(
    Boolean(initialData.settings.turnstileEnabled),
  );
  const [turnstileSiteKey, setTurnstileSiteKey] = useState(
    initialData.settings.turnstileSiteKey ?? "",
  );
  const [turnstileSecretKey, setTurnstileSecretKey] = useState("");
  const [emailEnabled, setEmailEnabled] = useState(
    initialNotificationConfig.emailEnabled,
  );
  const [emailProvider, setEmailProvider] = useState<EmailProvider>(
    initialNotificationConfig.emailProvider,
  );
  const [emailEndpoint, setEmailEndpoint] = useState(
    initialNotificationConfig.emailEndpoint,
  );
  const [emailApiKey, setEmailApiKey] = useState("");
  const [emailApiKeyConfigured, setEmailApiKeyConfigured] = useState(
    initialNotificationConfig.emailApiKeyConfigured,
  );
  const [emailFrom, setEmailFrom] = useState(initialNotificationConfig.emailFrom);
  const [emailFromName, setEmailFromName] = useState(
    initialNotificationConfig.emailFromName,
  );
  const [emailReplyTo, setEmailReplyTo] = useState(
    initialNotificationConfig.emailReplyTo,
  );
  const [smtpHost, setSmtpHost] = useState(initialNotificationConfig.smtpHost);
  const [smtpPort, setSmtpPort] = useState(
    String(initialNotificationConfig.smtpPort || 587),
  );
  const [smtpSecurity, setSmtpSecurity] = useState<SmtpSecurityMode>(
    initialNotificationConfig.smtpSecurity,
  );
  const [smtpUser, setSmtpUser] = useState(initialNotificationConfig.smtpUser);
  const [mailDirty, setMailDirty] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState(
    initialNotificationConfig.emailReplyTo || "",
  );
  const [testingEmail, setTestingEmail] = useState(false);
  const [testNotice, setTestNotice] = useState<AdminNotice>(null);
  const [savingAdvanced, setSavingAdvanced] = useState(false);
  const [replyingId, setReplyingId] = useState<number | null>(null);
  const [replyContent, setReplyContent] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);
  const refreshReqIdRef = useRef(0);

  async function refresh(
    nextStatus: "" | CommentStatus = statusFilter,
    nextTarget: "" | CommentTargetType = targetFilter,
  ) {
    const reqId = ++refreshReqIdRef.current;
    const qs = new URLSearchParams();
    if (nextStatus) qs.set("status", nextStatus);
    if (nextTarget) qs.set("targetType", nextTarget);
    const url = qs.toString()
      ? `/api/admin/comments?${qs.toString()}`
      : "/api/admin/comments";
    try {
      const res = await adminApi.get<AdminCommentListResult>(url);
      if (reqId === refreshReqIdRef.current) {
        setItems(res.items);
        setPendingCount(res.pendingCount);
        setRequireApproval(res.settings.requireApproval);
        setAllowGuestComments(res.settings.allowGuestComments);
        const visibleIds = new Set(res.items.map((item) => item.id));
        setSelectedIds((prev) => {
          if (prev.size === 0) return prev;
          const next = new Set<number>();
          for (const id of prev) {
            if (visibleIds.has(id)) next.add(id);
          }
          return next.size === prev.size ? prev : next;
        });
      }
    } catch (err) {
      if (reqId === refreshReqIdRef.current) {
        setNotice({
          type: "error",
          text: getApiErrorMessage(err, "加载评论列表失败"),
        });
      }
    }
  }

  async function onSaveModerationSettings(next: {
    requireApproval: boolean;
    allowGuestComments: boolean;
  }) {
    setNotice(null);
    try {
      const blockedKeywords = blockedKeywordsText
        .split(/[\n,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await adminApi.put("/api/admin/comments/settings", {
        ...next,
        blockedKeywords,
        maxLinks: Number.parseInt(maxLinks, 10) || 0,
        turnstileEnabled,
        turnstileSiteKey: turnstileSiteKey.trim(),
      });
      setRequireApproval(next.requireApproval);
      setAllowGuestComments(next.allowGuestComments);
      setNotice({
        type: "ok",
        text: "评论审核与游客开关设置已保存",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存评论设置失败"),
      });
    }
  }

  async function onSetStatus(item: AdminCommentDto, status: CommentStatus) {
    setNotice(null);
    try {
      await adminApi.patch(`/api/admin/comments/${item.id}`, { status });
      await refresh();
      setNotice({ type: "ok", text: "评论状态已更新" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新失败"),
      });
    }
  }

  async function onDelete(item: AdminCommentDto) {
    if (!window.confirm(`确认删除来自「${item.authorName}」的评论？`)) return;
    setNotice(null);
    try {
      await adminApi.delete(`/api/admin/comments/${item.id}`);
      await refresh();
      setNotice({ type: "ok", text: "评论已删除" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "删除失败"),
      });
    }
  }

  async function onSubmitReply(e: SubmitEvent, parentId: number) {
    e.preventDefault();
    if (replyBusy || !replyContent.trim()) return;
    setReplyBusy(true);
    setNotice(null);
    try {
      await adminApi.post("/api/admin/comments", {
        parentId,
        content: replyContent.trim(),
      });
      setReplyingId(null);
      setReplyContent("");
      await refresh();
      setNotice({ type: "ok", text: "博主回复已发布" });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "回复失败"),
      });
    } finally {
      setReplyBusy(false);
    }
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selectedIds.size === items.length && items.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((item) => item.id)));
    }
  }

  async function onBatchAction(
    action: "approve" | "spam" | "delete" | "purge_spam",
  ) {
    if (batchBusy) return;
    const ids = Array.from(selectedIds);
    if (action !== "purge_spam" && ids.length === 0) return;

    if (action === "delete" && !window.confirm(`确认批量删除选中的 ${ids.length} 条评论？`)) {
      return;
    }
    if (action === "purge_spam" && !window.confirm("确认永久清空全部垃圾评论？此操作不可撤销。")) {
      return;
    }

    setBatchBusy(true);
    setNotice(null);
    try {
      const payload =
        action === "purge_spam" ? { action } : { action, ids };
      const res = await adminApi.post<{ affected: number }>(
        "/api/admin/comments/batch",
        payload,
      );
      setSelectedIds(new Set());
      await refresh();
      setNotice({
        type: "ok",
        text:
          action === "purge_spam"
            ? `已清空 ${res.affected} 条垃圾评论`
            : `批量操作完成，共处理 ${res.affected} 条评论`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "批量操作失败"),
      });
    } finally {
      setBatchBusy(false);
    }
  }

  function toggleAdvancedPanel() {
    setAdvancedOpen((prev) => !prev);
  }

  function onSmtpSecurityChange(nextSec: SmtpSecurityMode) {
    setSmtpSecurity(nextSec);
    setMailDirty(true);
    const trimmedPort = smtpPort.trim();
    if (
      !trimmedPort ||
      trimmedPort === "587" ||
      trimmedPort === "465" ||
      trimmedPort === "25"
    ) {
      setSmtpPort(nextSec === "tls" ? "465" : nextSec === "none" ? "25" : "587");
    }
  }

  async function onSendTestEmail() {
    const recipient = testEmailTo.trim();
    if (!recipient) {
      setTestNotice({ type: "error", text: "请先填写测试收件邮箱" });
      return;
    }
    setTestingEmail(true);
    setTestNotice(null);
    try {
      const res = await adminApi.post<{
        ok: boolean;
        provider: EmailProvider;
        to: string;
      }>("/api/admin/comments/notifications/test", { to: recipient });
      setTestNotice({
        type: "ok",
        text: `测试邮件已通过 ${res.provider.toUpperCase()} 发往 ${res.to}，请检查收件箱（及垃圾箱）。`,
      });
    } catch (err) {
      setTestNotice({
        type: "error",
        text: getApiErrorMessage(err, "发送测试邮件失败"),
      });
    } finally {
      setTestingEmail(false);
    }
  }

  async function onSaveAdvanced(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingAdvanced(true);
    setNotice(null);
    setTestNotice(null);
    try {
      const blockedKeywords = blockedKeywordsText
        .split(/[\n,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      await adminApi.put("/api/admin/comments/settings", {
        requireApproval,
        allowGuestComments,
        blockedKeywords,
        maxLinks: Number.parseInt(maxLinks, 10) || 0,
        turnstileEnabled,
        turnstileSiteKey: turnstileSiteKey.trim(),
      });

      const parsedSmtpPort = Number.parseInt(smtpPort, 10);
      const savedMail = await adminApi.put<CommentNotificationConfigView>(
        "/api/admin/comments/notifications",
        {
          emailEnabled,
          emailProvider,
          emailEndpoint: emailEndpoint.trim(),
          ...(emailApiKey.trim() ? { emailApiKey: emailApiKey.trim() } : {}),
          emailFrom: emailFrom.trim(),
          emailFromName: emailFromName.trim(),
          emailReplyTo: emailReplyTo.trim(),
          smtpHost: smtpHost.trim(),
          smtpPort:
            Number.isInteger(parsedSmtpPort) &&
            parsedSmtpPort >= 1 &&
            parsedSmtpPort <= 65535
              ? parsedSmtpPort
              : 587,
          smtpSecurity,
          smtpUser: smtpUser.trim(),
          ...(turnstileSecretKey.trim()
            ? { turnstileSecretKey: turnstileSecretKey.trim() }
            : {}),
        },
      );

      setEmailApiKey("");
      setTurnstileSecretKey("");
      setEmailApiKeyConfigured(savedMail.emailApiKeyConfigured);
      setSmtpPort(String(savedMail.smtpPort || 587));
      setMailDirty(false);
      setNotice({
        type: "ok",
        text: "反垃圾策略与邮件发送通道配置已保存",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存高级评论设置失败"),
      });
    } finally {
      setSavingAdvanced(false);
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">评论与留言管理</h1>
          <p className="admin-subtitle">
            统一审核与回复留言板、文章/笔记、碎碎念与照片墙的全部访客评论
            {pendingCount > 0 ? ` · 待审 ${pendingCount} 条` : ""}
          </p>
        </div>
        <div className="admin-actions">
          <Link href="/admin/settings#oauth" className="admin-btn admin-btn-sm">
            第三方登录设置
          </Link>
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={allowGuestComments}
              onChange={(e) =>
                void onSaveModerationSettings({
                  requireApproval,
                  allowGuestComments: e.target.checked,
                })
              }
            />
            <span>允许匿名/表单游客评论</span>
          </label>
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={(e) =>
                void onSaveModerationSettings({
                  requireApproval: e.target.checked,
                  allowGuestComments,
                })
              }
            />
            <span>开启先审后发</span>
          </label>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      <div className="admin-toolbar">
        <select
          className="admin-select"
          style={{ width: "auto" }}
          value={statusFilter}
          onChange={(e) => {
            const v = e.target.value as "" | CommentStatus;
            setStatusFilter(v);
            setSelectedIds(new Set());
            void refresh(v, targetFilter);
          }}
        >
          <option value="">全部状态</option>
          <option value="approved">已展示</option>
          <option value="pending">待审核</option>
          <option value="spam">垃圾评论</option>
        </select>

        <select
          className="admin-select"
          style={{ width: "auto" }}
          value={targetFilter}
          onChange={(e) => {
            const v = e.target.value as "" | CommentTargetType;
            setTargetFilter(v);
            setSelectedIds(new Set());
            void refresh(statusFilter, v);
          }}
        >
          <option value="">全部来源</option>
          <option value="guestbook">留言板</option>
          <option value="post">文章 / 笔记</option>
          <option value="memo">碎碎念</option>
          <option value="photo">照片墙</option>
        </select>

        <button
          type="button"
          className="admin-btn admin-btn-sm"
          onClick={() => void toggleAdvancedPanel()}
        >
          {advancedOpen ? "收起反垃圾与邮件通知设置" : "反垃圾与邮件回复通知"}
        </button>

        <button
          type="button"
          className="admin-btn admin-btn-sm admin-btn-danger"
          disabled={batchBusy}
          onClick={() => void onBatchAction("purge_spam")}
        >
          一键清空垃圾评论
        </button>

        {selectedIds.size > 0 ? (
          <div style={{ display: "inline-flex", gap: 6, marginLeft: "auto", flexWrap: "wrap" }}>
            <span className="admin-help" style={{ alignSelf: "center" }}>
              已选 {selectedIds.size} 条
            </span>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={batchBusy}
              onClick={() => void onBatchAction("approve")}
            >
              批量通过
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={batchBusy}
              onClick={() => void onBatchAction("spam")}
            >
              批量标垃圾
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-danger"
              disabled={batchBusy}
              onClick={() => void onBatchAction("delete")}
            >
              批量删除
            </button>
          </div>
        ) : null}
      </div>

      {advancedOpen ? (
        <section className="admin-card" style={{ marginBottom: 16 }}>
          <h2 className="admin-card-title">反垃圾策略、Turnstile 与回复邮件通知</h2>
          <form
            onSubmit={onSaveAdvanced}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="admin-grid-2">
              <div className="admin-field">
                <label className="admin-label">敏感词黑名单（每行或逗号分隔，命中自动标垃圾）</label>
                <textarea
                  className="admin-textarea"
                  rows={3}
                  value={blockedKeywordsText}
                  onChange={(e) => setBlockedKeywordsText(e.target.value)}
                  placeholder="例如：博彩&#10;代开发票"
                />
              </div>
              <div className="admin-field">
                <label className="admin-label">单条评论允许的最大外链数（0=不限，超限自动待审）</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  className="admin-input"
                  value={maxLinks}
                  onChange={(e) => setMaxLinks(e.target.value)}
                />
                <label className="admin-checkbox" style={{ marginTop: 10 }}>
                  <input
                    type="checkbox"
                    checked={turnstileEnabled}
                    onChange={(e) => setTurnstileEnabled(e.target.checked)}
                  />
                  <span>启用 Cloudflare Turnstile 人机验证</span>
                </label>
                {turnstileEnabled ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                    <input
                      className="admin-input"
                      placeholder="Turnstile Site Key"
                      value={turnstileSiteKey}
                      onChange={(e) => setTurnstileSiteKey(e.target.value)}
                    />
                    <input
                      type="password"
                      className="admin-input"
                      placeholder="Turnstile Secret Key（留空保持原密钥）"
                      value={turnstileSecretKey}
                      onChange={(e) => setTurnstileSecretKey(e.target.value)}
                    />
                  </div>
                ) : null}
              </div>
            </div>

            <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
              <label className="admin-checkbox" style={{ marginBottom: 10 }}>
                <input
                  type="checkbox"
                  checked={emailEnabled}
                  onChange={(e) => {
                    setEmailEnabled(e.target.checked);
                    setMailDirty(true);
                  }}
                />
                <span>
                  开启邮件发送通道（同时用于评论回复提醒与 Newsletter 邮件订阅）
                </span>
              </label>
              <div className="admin-grid-2">
                <div className="admin-field">
                  <label className="admin-label">发送通道</label>
                  <select
                    className="admin-select"
                    value={emailProvider}
                    onChange={(e) => {
                      setEmailProvider(e.target.value as EmailProvider);
                      setMailDirty(true);
                    }}
                  >
                    <option value="resend">Resend API</option>
                    <option value="smtp">SMTP（Oracle OCI / 通用邮局）</option>
                    <option value="webhook">自定义邮件网关 Webhook</option>
                  </select>
                </div>

                {emailProvider === "smtp" ? (
                  <>
                    <div className="admin-field">
                      <label className="admin-label">SMTP 主机</label>
                      <input
                        className="admin-input"
                        value={smtpHost}
                        onChange={(e) => {
                          setSmtpHost(e.target.value);
                          setMailDirty(true);
                        }}
                        placeholder="smtp.email.ap-tokyo-1.oci.oraclecloud.com"
                      />
                    </div>
                    <div className="admin-field">
                      <label className="admin-label">加密方式</label>
                      <select
                        className="admin-select"
                        value={smtpSecurity}
                        onChange={(e) =>
                          onSmtpSecurityChange(e.target.value as SmtpSecurityMode)
                        }
                      >
                        <option value="starttls">
                          STARTTLS（端口 587，Oracle OCI 推荐）
                        </option>
                        <option value="tls">SSL/TLS（端口 465）</option>
                        <option value="none">无加密（仅限内网中继）</option>
                      </select>
                    </div>
                    <div className="admin-field">
                      <label className="admin-label">SMTP 端口</label>
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        className="admin-input"
                        value={smtpPort}
                        onChange={(e) => {
                          setSmtpPort(e.target.value);
                          setMailDirty(true);
                        }}
                        placeholder="587"
                      />
                    </div>
                    <div className="admin-field">
                      <label className="admin-label">SMTP 用户名</label>
                      <input
                        className="admin-input"
                        value={smtpUser}
                        onChange={(e) => {
                          setSmtpUser(e.target.value);
                          setMailDirty(true);
                        }}
                        placeholder="ocid1.user.oc1..xxxx 或邮局账号"
                      />
                    </div>
                    <div className="admin-field">
                      <label className="admin-label">SMTP 密码</label>
                      <input
                        type="password"
                        className="admin-input"
                        value={emailApiKey}
                        onChange={(e) => {
                          setEmailApiKey(e.target.value);
                          setMailDirty(true);
                        }}
                        placeholder={
                          emailApiKeyConfigured
                            ? "已加密保存，留空保持不变"
                            : "填入 OCI SMTP Password"
                        }
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="admin-field">
                      <label className="admin-label">API Key / Bearer Token</label>
                      <input
                        type="password"
                        className="admin-input"
                        value={emailApiKey}
                        onChange={(e) => {
                          setEmailApiKey(e.target.value);
                          setMailDirty(true);
                        }}
                        placeholder={
                          emailApiKeyConfigured
                            ? "已加密保存，留空保持不变"
                            : "填入 API Key / Bearer Token"
                        }
                      />
                    </div>
                    {emailProvider === "webhook" ? (
                      <div className="admin-field">
                        <label className="admin-label">自定义 Webhook URL</label>
                        <input
                          className="admin-input"
                          value={emailEndpoint}
                          onChange={(e) => {
                            setEmailEndpoint(e.target.value);
                            setMailDirty(true);
                          }}
                          placeholder="https://mail-relay.example.com/send"
                        />
                      </div>
                    ) : null}
                  </>
                )}

                <div className="admin-field">
                  <label className="admin-label">发件人邮箱</label>
                  <input
                    className="admin-input"
                    value={emailFrom}
                    onChange={(e) => {
                      setEmailFrom(e.target.value);
                      setMailDirty(true);
                    }}
                    placeholder="noreply@yourdomain.com"
                  />
                </div>
                <div className="admin-field">
                  <label className="admin-label">发件人名称（选填）</label>
                  <input
                    className="admin-input"
                    value={emailFromName}
                    onChange={(e) => {
                      setEmailFromName(e.target.value);
                      setMailDirty(true);
                    }}
                    placeholder="Folio 书房"
                  />
                </div>
                <div className="admin-field">
                  <label className="admin-label">Reply-To（选填）</label>
                  <input
                    className="admin-input"
                    value={emailReplyTo}
                    onChange={(e) => {
                      setEmailReplyTo(e.target.value);
                      setMailDirty(true);
                    }}
                    placeholder="Cloudflare 路由收信邮箱，如 me@yourdomain.com"
                  />
                </div>
              </div>

              {emailProvider === "smtp" ? (
                <p className="admin-help" style={{ marginTop: 8 }}>
                  Oracle Cloud (OCI) Email Delivery 提示：请先在 OCI 控制台的{" "}
                  <strong>Email Delivery → Approved Senders</strong> 添加上方发件人邮箱，
                  用户名与密码取自用户设置中的 <strong>SMTP Credentials</strong>；
                  搭配 Cloudflare Email Routing 收信时，将 Reply-To 设为 CF 转发邮箱即可。
                </p>
              ) : null}
            </div>

            <div className="admin-actions">
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={savingAdvanced}
              >
                {savingAdvanced ? "保存中…" : "保存高级策略与邮件设置"}
              </button>
            </div>

            <div
              style={{
                borderTop: "1px dashed var(--border)",
                paddingTop: 12,
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-end",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div className="admin-field" style={{ flex: "1 1 240px", margin: 0 }}>
                  <label className="admin-label">发送测试邮件（验证已保存配置）</label>
                  <input
                    type="email"
                    className="admin-input"
                    value={testEmailTo}
                    onChange={(e) => setTestEmailTo(e.target.value)}
                    placeholder={emailReplyTo || "输入你的收件邮箱，如 you@example.com"}
                  />
                </div>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={testingEmail || savingAdvanced || mailDirty}
                  onClick={onSendTestEmail}
                >
                  <Send size={14} />
                  <span>{testingEmail ? "发送中…" : "发送测试邮件"}</span>
                </button>
              </div>
              {mailDirty ? (
                <p className="admin-help" style={{ margin: 0 }}>
                  检测到邮件配置有未保存修改，请先点击「保存高级策略与邮件设置」后再发送测试邮件。
                </p>
              ) : null}
              <AdminNoticeBanner
                notice={testNotice}
                onDismiss={() => setTestNotice(null)}
              />
            </div>
          </form>
        </section>
      ) : null}

      <section className="admin-card">
        <h2 className="admin-card-title">
          <label className="admin-checkbox" style={{ cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={items.length > 0 && selectedIds.size === items.length}
              onChange={toggleSelectAll}
            />
            <span>评论列表 ({items.length})</span>
          </label>
        </h2>
        {items.length === 0 ? (
          <div className="admin-empty">当前筛选条件下暂无评论。</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {items.map((item) => {
              const st = STATUS_META[item.status];
              return (
                <div key={item.id} className="admin-comment-card">
                  <div className="admin-comment-head">
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <input
                        type="checkbox"
                        aria-label={`选择评论 #${item.id}`}
                        checked={selectedIds.has(item.id)}
                        onChange={() => toggleSelect(item.id)}
                      />
                      <strong>{item.authorName}</strong>
                      {item.isAdmin ? (
                        <span className="admin-badge admin-badge-ok">博主</span>
                      ) : null}
                      <span className={st.cls}>{st.label}</span>
                      <span className="admin-badge">
                        {TARGET_LABELS[item.targetType]}
                      </span>
                      <Link
                        href={item.targetHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="admin-help"
                        style={{ textDecoration: "underline" }}
                      >
                        {item.targetLabel}
                      </Link>
                    </div>
                    <span className="admin-num admin-help">
                      {formatDateTime(item.createdAt)}
                    </span>
                  </div>

                  <p className="admin-comment-content">{item.content}</p>

                  <div className="admin-comment-foot">
                    <div className="admin-help">
                      {[item.authorEmail, item.authorUrl]
                        .filter(Boolean)
                        .join(" · ") || "未留联系方式"}
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {item.status !== "approved" ? (
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => void onSetStatus(item, "approved")}
                        >
                          <Check size={12} />
                          <span>通过</span>
                        </button>
                      ) : null}
                      {item.status !== "spam" ? (
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => void onSetStatus(item, "spam")}
                        >
                          <ShieldAlert size={12} />
                          <span>标为垃圾</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        onClick={() => {
                          setReplyingId(replyingId === item.id ? null : item.id);
                          setReplyContent("");
                        }}
                      >
                        <MessageSquareReply size={12} />
                        <span>回复</span>
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-danger"
                        aria-label={`删除 ${item.authorName} 的评论`}
                        title="删除评论"
                        onClick={() => void onDelete(item)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {replyingId === item.id ? (
                    <form
                      className="admin-comment-reply-form"
                      onSubmit={(e) => void onSubmitReply(e, item.id)}
                    >
                      <textarea
                        className="admin-textarea"
                        rows={2}
                        required
                        placeholder={`以博主身份回复 @${item.authorName}…`}
                        value={replyContent}
                        onChange={(e) => setReplyContent(e.target.value)}
                      />
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="submit"
                          className="admin-btn admin-btn-sm admin-btn-primary"
                          disabled={replyBusy}
                        >
                          {replyBusy ? "发送中…" : "发送回复"}
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm"
                          onClick={() => setReplyingId(null)}
                        >
                          取消
                        </button>
                      </div>
                    </form>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
