"use client";

import { useEffect, useMemo, useState } from "react";
import { GitCompare, RotateCcw, X } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import { computeLineDiff } from "@/lib/text-diff";
import type { PostDetailDto, PostRevisionDto } from "@/server/modules/posts";

export interface PostRevisionsDrawerProps {
  postId: number;
  currentTitle: string;
  currentContent: string;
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
  currentTitle,
  currentContent,
  onClose,
  onRestored,
  onError,
}: Omit<PostRevisionsDrawerProps, "open">) {
  const [revisions, setRevisions] = useState<PostRevisionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [diffRevisionId, setDiffRevisionId] = useState<number | null>(null);

  const selectedDiffRev = useMemo(
    () => revisions.find((r) => r.id === diffRevisionId) ?? null,
    [revisions, diffRevisionId],
  );
  const diffResult = useMemo(() => {
    if (!selectedDiffRev) return null;
    return computeLineDiff(selectedDiffRev.snapshot.content, currentContent);
  }, [selectedDiffRev, currentContent]);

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
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="admin-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="revisions-drawer-title"
      onClick={onClose}
    >
      <div
        className={`admin-drawer${selectedDiffRev ? " admin-drawer-wide" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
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
                  <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                    <button
                      type="button"
                      className={`admin-btn admin-btn-sm${diffRevisionId === rev.id ? " admin-btn-primary" : ""}`}
                      onClick={() =>
                        setDiffRevisionId((prev) =>
                          prev === rev.id ? null : rev.id,
                        )
                      }
                    >
                      <GitCompare size={12} />
                      <span>{diffRevisionId === rev.id ? "收起对比" : "对比当前"}</span>
                    </button>
                    {idx === 0 ? (
                      <span className="admin-badge admin-badge-ok">最新</span>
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
                </div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {rev.snapshot.title}
                </div>
                <div className="admin-help" style={{ marginTop: 4 }}>
                  状态：{rev.snapshot.status} · 长度：
                  {rev.snapshot.content.length} 字符
                </div>

                {diffRevisionId === rev.id && diffResult ? (
                  <div className="admin-diff-panel">
                    <div className="admin-diff-head">
                      <span>
                        快照 #{rev.id} → 当前编辑器正文
                      </span>
                      <span className="admin-num">
                        <span className="admin-diff-stat-add">
                          +{diffResult.added}
                        </span>{" "}
                        /{" "}
                        <span className="admin-diff-stat-del">
                          -{diffResult.removed}
                        </span>
                      </span>
                    </div>
                    {rev.snapshot.title !== currentTitle ? (
                      <div className="admin-diff-title-change">
                        <div className="admin-diff-line is-del">
                          - 标题：{rev.snapshot.title}
                        </div>
                        <div className="admin-diff-line is-add">
                          + 标题：{currentTitle}
                        </div>
                      </div>
                    ) : null}
                    {diffResult.added === 0 && diffResult.removed === 0 ? (
                      <div className="admin-help" style={{ padding: "8px 10px" }}>
                        正文内容与当前编辑器完全一致。
                      </div>
                    ) : (
                      <div className="admin-diff-code">
                        {diffResult.lines.map((line, lineIdx) => (
                          <div
                            key={lineIdx}
                            className={`admin-diff-line is-${line.type}`}
                          >
                            <span className="admin-diff-gutter">
                              {line.type === "add"
                                ? "+"
                                : line.type === "del"
                                  ? "-"
                                  : " "}
                            </span>
                            <span className="admin-diff-text">
                              {line.text || " "}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
