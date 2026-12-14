"use client";

import Link from "next/link";
import { useRef, useState, type SubmitEvent } from "react";
import { Check, MessageSquareReply, ShieldAlert, Trash2 } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import type { CommentStatus, CommentTargetType } from "@/server/db/schema";
import type {
  AdminCommentDto,
  AdminCommentListResult,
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
}: {
  initialData: AdminCommentListResult;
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
      await adminApi.put("/api/admin/comments/settings", next);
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
    if (!replyContent.trim()) return;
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
            void refresh(statusFilter, v);
          }}
        >
          <option value="">全部来源</option>
          <option value="guestbook">留言板</option>
          <option value="post">文章 / 笔记</option>
          <option value="memo">碎碎念</option>
          <option value="photo">照片墙</option>
        </select>
      </div>

      <section className="admin-card">
        <h2 className="admin-card-title">评论列表 ({items.length})</h2>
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
