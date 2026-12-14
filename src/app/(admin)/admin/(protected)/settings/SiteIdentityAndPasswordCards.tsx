"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type SubmitEvent } from "react";
import { ImagePlus, KeyRound, Save } from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type { MediaDto } from "@/server/modules/media/contracts";
import type { PublicSiteSettings } from "@/server/modules/settings/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

export function SiteIdentityAndPasswordCards({
  initialSite,
  siteTitle,
  tabTitle,
  favicon,
  siteSubtitle,
  onSiteTitleChange,
  onTabTitleChange,
  onFaviconChange,
  onSiteSubtitleChange,
  onNotice,
}: {
  initialSite: PublicSiteSettings;
  siteTitle: string;
  tabTitle: string;
  favicon: string;
  siteSubtitle: string;
  onSiteTitleChange: (v: string) => void;
  onTabTitleChange: (v: string) => void;
  onFaviconChange: (v: string) => void;
  onSiteSubtitleChange: (v: string) => void;
  onNotice: (notice: AdminNotice) => void;
}) {
  const router = useRouter();
  const faviconInputRef = useRef<HTMLInputElement | null>(null);

  const [siteAuthor, setSiteAuthor] = useState(initialSite.author);
  const [siteLang, setSiteLang] = useState(initialSite.language);
  const [siteBusy, setSiteBusy] = useState(false);
  const [uploadingFavicon, setUploadingFavicon] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdBusy, setPwdBusy] = useState(false);

  async function onUploadFavicon(file: File) {
    setUploadingFavicon(true);
    onNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      onFaviconChange(uploaded.url);
      onNotice({
        type: "ok",
        text: "网站图标已上传至图床，请点击下方保存生效",
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "图标上传失败"),
      });
    } finally {
      setUploadingFavicon(false);
    }
  }

  async function onSaveSite(e: SubmitEvent) {
    e.preventDefault();
    onNotice(null);
    setSiteBusy(true);
    try {
      await adminApi.put("/api/admin/settings", {
        settings: {
          "site.title": siteTitle.trim(),
          "site.tabTitle": tabTitle.trim() || siteTitle.trim(),
          "site.favicon": favicon.trim(),
          "site.subtitle": siteSubtitle.trim(),
          "site.author": siteAuthor.trim(),
          "site.language": siteLang.trim() || "zh-CN",
        },
      });
      onNotice({ type: "ok", text: "站点信息与浏览器标签页设置已保存" });
      router.refresh();
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存站点设置失败"),
      });
    } finally {
      setSiteBusy(false);
    }
  }

  async function onChangePassword(e: SubmitEvent) {
    e.preventDefault();
    onNotice(null);
    if (newPassword !== confirmPassword) {
      onNotice({ type: "error", text: "两次输入的新密码不一致" });
      return;
    }
    setPwdBusy(true);
    try {
      await adminApi.post("/api/auth/change-password", {
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onNotice({ type: "ok", text: "管理员密码已更新" });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "修改密码失败"),
      });
    } finally {
      setPwdBusy(false);
    }
  }

  return (
    <div className="admin-two-col">
      <section className="admin-card">
        <h2 className="admin-card-title">站点信息与浏览器标签页（Favicon）</h2>
        <form
          onSubmit={onSaveSite}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          {/* Simulated browser tab preview */}
          <div className="admin-browser-tab-preview">
            <span className="admin-browser-tab-pill">
              {favicon ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={favicon}
                  alt="Favicon 预览"
                  width={16}
                  height={16}
                  style={{ objectFit: "contain", borderRadius: 2 }}
                />
              ) : (
                <span className="admin-brand-dot" />
              )}
              <span>{tabTitle || siteTitle || "Folio"}</span>
            </span>
            <span className="admin-help">浏览器标签页预览</span>
          </div>

          <div className="admin-field">
            <label className="admin-label">页面报头标题（Masthead）</label>
            <input
              className="admin-input"
              required
              value={siteTitle}
              onChange={(e) => onSiteTitleChange(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">浏览器标签页名称（Tab Title）</label>
            <input
              className="admin-input"
              placeholder="留空则与页面报头标题一致"
              value={tabTitle}
              onChange={(e) => onTabTitleChange(e.target.value)}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">浏览器标签页图标（Favicon）</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="admin-input admin-mono"
                placeholder="https://... 或上传 PNG/WebP 图标"
                value={favicon}
                onChange={(e) => onFaviconChange(e.target.value)}
              />
              <button
                type="button"
                className="admin-btn"
                disabled={uploadingFavicon}
                onClick={() => faviconInputRef.current?.click()}
              >
                <ImagePlus size={14} />
                <span>{uploadingFavicon ? "上传中…" : "上传"}</span>
              </button>
              <input
                ref={faviconInputRef}
                type="file"
                accept={IMAGE_ACCEPT_ATTR}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadFavicon(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          <div className="admin-field">
            <label className="admin-label">副标题 / 简介</label>
            <input
              className="admin-input"
              value={siteSubtitle}
              onChange={(e) => onSiteSubtitleChange(e.target.value)}
            />
          </div>

          <div className="admin-form-grid-2">
            <div className="admin-field">
              <label className="admin-label">作者名</label>
              <input
                className="admin-input"
                value={siteAuthor}
                onChange={(e) => setSiteAuthor(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label className="admin-label">站点语言</label>
              <input
                className="admin-input admin-mono"
                value={siteLang}
                onChange={(e) => setSiteLang(e.target.value)}
              />
            </div>
          </div>

          <div>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={siteBusy}
            >
              <Save size={14} />
              <span>{siteBusy ? "保存中…" : "保存站点与标签页设置"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2 className="admin-card-title">修改管理员密码</h2>
        <form
          onSubmit={onChangePassword}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div className="admin-field">
            <label className="admin-label">当前密码</label>
            <input
              type="password"
              className="admin-input"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">新密码（至少 12 个字符）</label>
            <input
              type="password"
              className="admin-input"
              required
              minLength={12}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">确认新密码</label>
            <input
              type="password"
              className="admin-input"
              required
              minLength={12}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          <div>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={pwdBusy}
            >
              <KeyRound size={14} />
              <span>{pwdBusy ? "更新中…" : "更新密码"}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
