"use client";

import { useRef, useState } from "react";
import { FolderOpen, ImagePlus } from "lucide-react";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type {
  ContentVisibility,
  PostKind,
  PostMaturity,
  PostStatus,
} from "@/server/db/schema";
import type { SeriesDto } from "@/server/modules/series/contracts";
import type { CategoryDto } from "@/server/modules/taxonomy";
import { AdminMediaPickerDialog } from "../../_components/AdminMediaPickerDialog";

export interface PostMetaCardProps {
  title: string;
  slug: string;
  kind: PostKind;
  maturity: PostMaturity | "";
  status: PostStatus;
  categoryId: string;
  seriesId: string;
  seriesOrder: string;
  visibility: ContentVisibility;
  accessPassword: string;
  accessHint: string;
  hasExistingPassword: boolean;
  tagsText: string;
  cover: string;
  summary: string;
  scheduledAt: string;
  isPinned: boolean;
  categories: CategoryDto[];
  seriesList: SeriesDto[];
  uploading: boolean;
  onTitleChange: (next: string) => void;
  onSlugChange: (next: string) => void;
  onKindChange: (next: PostKind) => void;
  onMaturityChange: (next: PostMaturity | "") => void;
  onStatusChange: (next: PostStatus) => void;
  onCategoryIdChange: (next: string) => void;
  onSeriesIdChange: (next: string) => void;
  onSeriesOrderChange: (next: string) => void;
  onVisibilityChange: (next: ContentVisibility) => void;
  onAccessPasswordChange: (next: string) => void;
  onAccessHintChange: (next: string) => void;
  onTagsTextChange: (next: string) => void;
  onCoverChange: (next: string) => void;
  onSummaryChange: (next: string) => void;
  onScheduledAtChange: (next: string) => void;
  onIsPinnedChange: (next: boolean) => void;
  onUploadCover: (file: File) => void;
}

export function PostMetaCard({
  title,
  slug,
  kind,
  maturity,
  status,
  categoryId,
  seriesId,
  seriesOrder,
  visibility,
  accessPassword,
  accessHint,
  hasExistingPassword,
  tagsText,
  cover,
  summary,
  scheduledAt,
  isPinned,
  categories,
  seriesList,
  uploading,
  onTitleChange,
  onSlugChange,
  onKindChange,
  onMaturityChange,
  onStatusChange,
  onCategoryIdChange,
  onSeriesIdChange,
  onSeriesOrderChange,
  onVisibilityChange,
  onAccessPasswordChange,
  onAccessHintChange,
  onTagsTextChange,
  onCoverChange,
  onSummaryChange,
  onScheduledAtChange,
  onIsPinnedChange,
  onUploadCover,
}: PostMetaCardProps) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);

  return (
    <div className="admin-card" style={{ marginBottom: 14 }}>
      <div className="admin-editor-meta">
        <div className="admin-field" style={{ gridColumn: "span 2" }}>
          <label className="admin-label">标题</label>
          <input
            className="admin-input"
            placeholder="输入文章或笔记标题…"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
          />
        </div>

        <div className="admin-field" style={{ gridColumn: "span 2" }}>
          <label className="admin-label">Slug（URL 路径）</label>
          <input
            className="admin-input admin-mono"
            placeholder="e.g. sqlite-wal-notes"
            value={slug}
            onChange={(e) => onSlugChange(e.target.value)}
          />
        </div>

        <div className="admin-field">
          <label className="admin-label">内容类型</label>
          <select
            className="admin-select"
            value={kind}
            onChange={(e) => onKindChange(e.target.value as PostKind)}
          >
            <option value="post">博客长文 (post)</option>
            <option value="note">数字花园笔记 (note)</option>
            <option value="page">独立页面 (page)</option>
          </select>
        </div>

        <div className="admin-field">
          <label className="admin-label">花园成熟度</label>
          <select
            className="admin-select"
            value={maturity}
            onChange={(e) => onMaturityChange(e.target.value as PostMaturity | "")}
          >
            <option value="">不设置</option>
            <option value="seedling">萌芽 (seedling)</option>
            <option value="budding">成长 (budding)</option>
            <option value="evergreen">常青 (evergreen)</option>
          </select>
        </div>

        <div className="admin-field">
          <label className="admin-label">发布状态</label>
          <select
            className="admin-select"
            value={status}
            onChange={(e) => onStatusChange(e.target.value as PostStatus)}
          >
            <option value="draft">草稿 (draft)</option>
            <option value="published">已发布 (published)</option>
            <option value="scheduled">定时发布 (scheduled)</option>
            <option value="archived">归档 (archived)</option>
          </select>
        </div>

        <div className="admin-field">
          <label className="admin-label">分类</label>
          <select
            className="admin-select"
            value={categoryId}
            onChange={(e) => onCategoryIdChange(e.target.value)}
          >
            <option value="">未分类</option>
            {categories.map((cat) => (
              <option key={cat.id} value={String(cat.id)}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div className="admin-field" style={{ gridColumn: "span 2" }}>
          <label className="admin-label">标签（逗号分隔，自动创建新标签）</label>
          <input
            className="admin-input"
            placeholder="TypeScript, SQLite, Architecture"
            value={tagsText}
            onChange={(e) => onTagsTextChange(e.target.value)}
          />
        </div>

        <div className="admin-field" style={{ gridColumn: "span 2" }}>
          <label className="admin-label">封面图 URL</label>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              className="admin-input admin-mono"
              placeholder="https://..."
              value={cover}
              onChange={(e) => onCoverChange(e.target.value)}
            />
            <button
              type="button"
              className="admin-btn"
              disabled={uploading}
              onClick={() => coverInputRef.current?.click()}
            >
              <ImagePlus size={14} />
              <span>上传</span>
            </button>
            <button
              type="button"
              className="admin-btn"
              onClick={() => setCoverPickerOpen(true)}
            >
              <FolderOpen size={14} />
              <span>媒体库</span>
            </button>
            <input
              ref={coverInputRef}
              type="file"
              accept={IMAGE_ACCEPT_ATTR}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadCover(file);
                e.target.value = "";
              }}
            />
          </div>
          <AdminMediaPickerDialog
            open={coverPickerOpen}
            onClose={() => setCoverPickerOpen(false)}
            mediaType="image"
            title="选择文章封面"
            onSelect={(_item, resolvedUrl) => onCoverChange(resolvedUrl)}
          />
        </div>

        <div className="admin-field" style={{ gridColumn: "span 2" }}>
          <label className="admin-label">摘要</label>
          <input
            className="admin-input"
            placeholder="简短概括文章核心内容，用于列表、搜索和 RSS…"
            value={summary}
            onChange={(e) => onSummaryChange(e.target.value)}
          />
        </div>

        {status === "scheduled" ? (
          <div className="admin-field">
            <label className="admin-label">定时发布时间</label>
            <input
              type="datetime-local"
              className="admin-input admin-mono"
              value={scheduledAt}
              onChange={(e) => onScheduledAtChange(e.target.value)}
            />
          </div>
        ) : null}

        <div className="admin-field">
          <label className="admin-label">所属专栏</label>
          <select
            className="admin-select"
            value={seriesId}
            onChange={(e) => onSeriesIdChange(e.target.value)}
          >
            <option value="">不归属专栏</option>
            {seriesList.map((ser) => (
              <option key={ser.id} value={String(ser.id)}>
                {ser.title}
              </option>
            ))}
          </select>
        </div>

        <div className="admin-field">
          <label className="admin-label">专栏章节序号</label>
          <input
            type="number"
            className="admin-input admin-mono"
            value={seriesOrder}
            onChange={(e) => onSeriesOrderChange(e.target.value)}
            placeholder="0"
          />
        </div>

        <div className="admin-field">
          <label className="admin-label">访问权限</label>
          <select
            className="admin-select"
            value={visibility}
            onChange={(e) =>
              onVisibilityChange(e.target.value as ContentVisibility)
            }
          >
            <option value="public">完全公开</option>
            <option value="password">暗号解锁 (password)</option>
            <option value="auth">仅登录访客可见 (auth)</option>
          </select>
        </div>

        {visibility === "password" ? (
          <>
            <div className="admin-field">
              <label className="admin-label">访问暗号</label>
              <input
                type="password"
                className="admin-input"
                value={accessPassword}
                onChange={(e) => onAccessPasswordChange(e.target.value)}
                placeholder={
                  hasExistingPassword
                    ? "已设暗号，留空保持不变"
                    : "输入启封暗号…"
                }
              />
            </div>
            <div className="admin-field" style={{ gridColumn: "span 2" }}>
              <label className="admin-label">暗号提示语（选填，公开显示）</label>
              <input
                className="admin-input"
                value={accessHint}
                onChange={(e) => onAccessHintChange(e.target.value)}
                placeholder="例如：我们常去的那家咖啡馆名字"
              />
            </div>
          </>
        ) : null}

        <div
          className="admin-field"
          style={{ justifyContent: "flex-end", paddingBottom: 6 }}
        >
          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => onIsPinnedChange(e.target.checked)}
            />
            <span>列表置顶</span>
          </label>
        </div>
      </div>
    </div>
  );
}
