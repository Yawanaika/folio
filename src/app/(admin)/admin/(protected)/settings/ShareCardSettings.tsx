"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type SubmitEvent } from "react";
import { ImagePlus, Save } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  normalizeTwitterHandle,
  type HeroSocialItem,
  type PublicSiteSettings,
  type TwitterCardType,
} from "@/server/modules/settings/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

export function ShareCardSettings({
  initialSite,
  siteUrl,
  siteTitle,
  tabTitle,
  siteSubtitle,
  favicon,
  heroBio,
  heroAvatar,
  heroSocials,
  onNotice,
}: {
  initialSite: PublicSiteSettings;
  siteUrl: string;
  siteTitle: string;
  tabTitle: string;
  siteSubtitle: string;
  favicon: string;
  heroBio: string;
  heroAvatar: string;
  heroSocials: HeroSocialItem[];
  onNotice: (notice: AdminNotice) => void;
}) {
  const router = useRouter();
  const ogImageInputRef = useRef<HTMLInputElement | null>(null);

  const [ogImage, setOgImage] = useState(initialSite.ogImage);
  const [twitterCard, setTwitterCard] = useState<TwitterCardType>(
    initialSite.twitterCard,
  );
  const [twitterHandle, setTwitterHandle] = useState(initialSite.twitterHandle);
  const [shareBusy, setShareBusy] = useState(false);
  const [uploadingOgImage, setUploadingOgImage] = useState(false);

  async function onUploadOgImage(file: File) {
    setUploadingOgImage(true);
    onNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setOgImage(uploaded.url);
      onNotice({
        type: "ok",
        text: "默认分享封面图已上传至图床，请点击下方保存分享卡片设置生效",
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "封面图上传失败"),
      });
    } finally {
      setUploadingOgImage(false);
    }
  }

  async function onSaveShare(e: SubmitEvent) {
    e.preventDefault();
    onNotice(null);
    setShareBusy(true);
    try {
      const normalizedHandle = twitterHandle.trim()
        ? normalizeTwitterHandle(twitterHandle)
        : "";
      if (twitterHandle.trim() && !normalizedHandle) {
        onNotice({
          type: "error",
          text: "X 账号格式不正确，请填写如 @username 或 https://x.com/username",
        });
        return;
      }
      await adminApi.put("/api/admin/settings", {
        settings: {
          "site.ogImage": ogImage.trim(),
          "site.twitterCard": twitterCard,
          "site.twitterHandle": normalizedHandle,
        },
      });
      setTwitterHandle(normalizedHandle);
      onNotice({
        type: "ok",
        text: "社交分享卡片（Open Graph / X）设置已保存",
      });
      router.refresh();
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存分享卡片设置失败"),
      });
    } finally {
      setShareBusy(false);
    }
  }

  const autoSocialXHandle = (() => {
    for (const item of heroSocials) {
      if (!item.enabled || item.platform !== "x" || !item.url.trim()) continue;
      const parsed = normalizeTwitterHandle(item.url);
      if (parsed) return parsed;
    }
    return "";
  })();

  const effectiveShareImage =
    ogImage.trim() || heroAvatar.trim() || favicon.trim();
  const shareImageSourceLabel = ogImage.trim()
    ? "自定义默认封面"
    : heroAvatar.trim()
      ? "回退个人头像"
      : favicon.trim()
        ? "回退 Favicon"
        : "未设置图片";
  const effectiveXHandle =
    normalizeTwitterHandle(twitterHandle) || autoSocialXHandle;
  const previewHost = (() => {
    try {
      return new URL(siteUrl).hostname.replace(/^www\./, "");
    } catch {
      return siteUrl || "example.com";
    }
  })();

  return (
    <section className="admin-card">
      <h2 className="admin-card-title">
        <span>社交分享卡片（Open Graph / X）</span>
      </h2>
      <div className="admin-share-layout">
        <form
          onSubmit={onSaveShare}
          style={{ display: "flex", flexDirection: "column", gap: 14 }}
        >
          <div className="admin-field">
            <label className="admin-label">
              默认分享封面图（og:image，推荐 1200×630 横版）
            </label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="admin-input admin-mono"
                placeholder="https://... 或上传 1200×630 横版封面图"
                value={ogImage}
                onChange={(e) => setOgImage(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                disabled={uploadingOgImage}
                onClick={() => ogImageInputRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploadingOgImage ? "上传中…" : "上传"}</span>
              </button>
              <input
                ref={ogImageInputRef}
                type="file"
                accept={IMAGE_ACCEPT_ATTR}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadOgImage(f);
                  e.target.value = "";
                }}
              />
            </div>
            <span className="admin-help">
              文章或笔记设置了封面图时优先展示文章封面；未单独设置时使用此图，留空则依次回退至个人头像 / Favicon。
            </span>
          </div>

          <div className="admin-form-grid-2">
            <div className="admin-field">
              <label className="admin-label">
                X (Twitter) 卡片类型（twitter:card）
              </label>
              <select
                className="admin-select"
                value={twitterCard}
                onChange={(e) =>
                  setTwitterCard(e.target.value as TwitterCardType)
                }
              >
                <option value="summary_large_image">
                  大图卡片（summary_large_image · 推荐）
                </option>
                <option value="summary">小方图卡片（summary）</option>
              </select>
              <span className="admin-help">
                在 X 上显示大图卡片需声明 <code>summary_large_image</code>
                ，标题与图片自动与 Open Graph 保持同步。
              </span>
            </div>

            <div className="admin-field">
              <label className="admin-label">
                X 账号（可选，twitter:site / creator）
              </label>
              <input
                className="admin-input admin-mono"
                placeholder={autoSocialXHandle || "@username"}
                value={twitterHandle}
                onChange={(e) => setTwitterHandle(e.target.value)}
              />
              <span className="admin-help">
                {autoSocialXHandle
                  ? `留空时将自动使用首页名片中的 X 账号：${autoSocialXHandle}`
                  : "支持填写 @username 或 https://x.com/username"}
              </span>
            </div>
          </div>

          <div>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={shareBusy}
            >
              <Save size={14} />
              <span>{shareBusy ? "保存中…" : "保存分享卡片设置"}</span>
            </button>
          </div>
        </form>

        {/* Live X / Open Graph Preview */}
        <div className="admin-share-preview-wrap">
          <div className="admin-share-preview-head">
            <span>X / 社交平台分享预览</span>
            <span className="admin-mono">{previewHost}</span>
          </div>

          {twitterCard === "summary_large_image" ? (
            <div className="admin-share-card-large">
              <div className="admin-share-card-media-large">
                {effectiveShareImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={effectiveShareImage} alt="分享封面预览" />
                ) : (
                  <div className="admin-share-card-placeholder">
                    <span className="admin-share-placeholder-mark">
                      {(siteTitle || "F").slice(0, 1)}
                    </span>
                    <span>建议上传 1200×630 默认封面图</span>
                  </div>
                )}
                <span className="admin-share-card-domain-pill">
                  {previewHost}
                </span>
              </div>
              <div className="admin-share-card-meta">
                <div className="admin-share-card-title">
                  {tabTitle || siteTitle || "Folio"}
                </div>
                <div className="admin-share-card-desc">
                  {siteSubtitle ||
                    heroBio ||
                    "A minimal, fast personal blog and digital garden."}
                </div>
              </div>
            </div>
          ) : (
            <div className="admin-share-card-compact">
              <div className="admin-share-card-media-square">
                {effectiveShareImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={effectiveShareImage} alt="分享缩略图预览" />
                ) : (
                  <span className="admin-share-placeholder-mark">
                    {(siteTitle || "F").slice(0, 1)}
                  </span>
                )}
              </div>
              <div className="admin-share-card-meta">
                <div className="admin-share-card-host">{previewHost}</div>
                <div className="admin-share-card-title">
                  {tabTitle || siteTitle || "Folio"}
                </div>
                <div className="admin-share-card-desc">
                  {siteSubtitle ||
                    heroBio ||
                    "A minimal, fast personal blog and digital garden."}
                </div>
              </div>
            </div>
          )}

          <div className="admin-share-meta-pills">
            <span className="admin-badge">封面：{shareImageSourceLabel}</span>
            {effectiveXHandle ? (
              <span className="admin-badge admin-mono">{effectiveXHandle}</span>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
