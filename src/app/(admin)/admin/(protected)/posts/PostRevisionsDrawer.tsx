"use client";

import { useEffect, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import type { PostDetailDto, PostRevisionDto } from "@/server/modules/posts";

export interface PostRevisionsDrawerProps {
  postId: number;
  open: boolean;
  onClose: () => void;
  onRestored: (restored: PostDetailDto) => void;
  onError: (message: string) => void;
}

export function PostRevisionsDrawer({
  open,
  ...rest
}: PostRevisionsDrawerProps) {
  if (!open) return null;
  return <PostRevisionsDrawerContent key={rest.postId} {...rest} />;
}

function PostRevisionsDrawerContent({
  postId,
  onClose,
  onRestored,
  onError,
}: Omit<PostRevisionsDrawerProps, "open">) {
  const [revisions, setRevisions] = useState<PostRevisionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void adminApi
      .get<{ items: PostRevisionDto[] }>(`/api/admin/posts/${postId}/revisions`)
      .then((res) => {
        if (!cancelled) {
          setRevisions(res.items);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          onError(getApiErrorMessage(err, "读取历史版本失败"));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [onError, postId]);

  async function restoreRevision(revisionId: number) {
    if (restoringId !== null) return;
    if (!window.confirm("确认回滚到此历史版本？当前内容会先存为一条新快照。")) {
      return;
    }
    setRestoringId(revisionId);
    try {
      const restored = await adminApi.post<PostDetailDto>(
        `/api/admin/posts/${postId}/revisions/${revisionId}/restore`,
      );
      onRestored(restored);
    } catch (err) {
      onError(getApiErrorMessage(err, "回滚失败"));
    } finally {
      setRestoringId(null);
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="admin-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="revisions-drawer-title"
      onClick={onClose}
    >
      <div className="admin-drawer" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <h2
            id="revisions-drawer-title"
            className="admin-title"
            style={{ fontSize: 17 }}
          >
            版本历史
          </h2>
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-ghost"
            aria-label="关闭版本历史"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        {loading ? (
          <div className="admin-empty">加载中…</div>
        ) : revisions.length === 0 ? (
          <div className="admin-empty">暂无历史快照。</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {revisions.map((rev, idx) => (
              <div
                key={rev.id}
                className="admin-card"
                style={{ padding: 14 }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 6,
                  }}
                >
                  <span className="admin-num">
                    #{rev.id} · {formatDateTime(rev.createdAt)}
                  </span>
                  {idx === 0 ? (
                    <span className="admin-badge admin-badge-ok">当前</span>
                  ) : (
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      disabled={restoringId !== null}
                      onClick={() => void restoreRevision(rev.id)}
                    >
                      <RotateCcw size={12} />
                      <span>{restoringId === rev.id ? "回滚中…" : "回滚"}</span>
                    </button>
                  )}
                </div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {rev.snapshot.title}
                </div>
                <div className="admin-help" style={{ marginTop: 4 }}>
                  状态：{rev.snapshot.status} · 长度：
                  {rev.snapshot.content.length} 字符
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
