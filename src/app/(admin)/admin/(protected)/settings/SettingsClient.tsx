"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  KeyRound,
  PlugZap,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import {
  NAV_TAB_ICON_LABELS,
  NavTabIconSvg,
} from "@/components/NavTabIconSvg";
import { HERO_SOCIAL_META, SocialIconSvg } from "@/components/SocialIconSvg";
import { adminApi, ApiClientError } from "@/lib/admin-api";
import type { ImagebedAuthMode } from "@/server/db/schema";
import type { GithubOAuthSettingsView } from "@/server/modules/github-auth/contracts";
import {
  IMAGEBED_CHANNELS,
  type ImagebedSettingsView,
  type ImagebedUploadChannel,
} from "@/server/modules/imagebed/contracts";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  DEFAULT_HERO_SOCIALS,
  DEFAULT_NAV_TABS,
  HERO_SOCIAL_PLATFORMS,
  NAV_TAB_GROUP_LABELS,
  NAV_TAB_GROUPS,
  NAV_TAB_ICONS,
  normalizeTwitterHandle,
  resolveNavTabGroup,
  splitSiteNavTabs,
  type HeroSignatureConfig,
  type HeroSocialItem,
  type HeroSocialPlatform,
  type NavTabGroup,
  type NavTabIcon,
  type NavTabItem,
  type PublicSiteSettings,
  type TwitterCardType,
} from "@/server/modules/settings/contracts";
import { HeroSignatureWorkshop } from "./HeroSignatureWorkshop";

interface SettingsClientProps {
  initialSite: PublicSiteSettings;
  initialImagebed: ImagebedSettingsView;
  initialGithubOAuth: GithubOAuthSettingsView;
  siteUrl: string;
}

export function SettingsClient({
  initialSite,
  initialImagebed,
  initialGithubOAuth,
  siteUrl,
}: SettingsClientProps) {
  const router = useRouter();
  const faviconInputRef = useRef<HTMLInputElement | null>(null);
  const ogImageInputRef = useRef<HTMLInputElement | null>(null);
  const heroAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const socialQrInputRef = useRef<HTMLInputElement | null>(null);
  const socialQrTargetIdRef = useRef<string | null>(null);

  // Site & Browser Tab settings
  const [siteTitle, setSiteTitle] = useState(initialSite.title);
  const [tabTitle, setTabTitle] = useState(initialSite.tabTitle);
  const [favicon, setFavicon] = useState(initialSite.favicon);
  const [siteSubtitle, setSiteSubtitle] = useState(initialSite.subtitle);
  const [siteAuthor, setSiteAuthor] = useState(initialSite.author);
  const [siteLang, setSiteLang] = useState(initialSite.language);
  const [siteBusy, setSiteBusy] = useState(false);
  const [uploadingFavicon, setUploadingFavicon] = useState(false);

  // Social Share Card (Open Graph & X / Twitter) settings
  const [ogImage, setOgImage] = useState(initialSite.ogImage);
  const [twitterCard, setTwitterCard] = useState<TwitterCardType>(
    initialSite.twitterCard,
  );
  const [twitterHandle, setTwitterHandle] = useState(initialSite.twitterHandle);
  const [shareBusy, setShareBusy] = useState(false);
  const [uploadingOgImage, setUploadingOgImage] = useState(false);

  // Homepage Fullscreen Personal Hero settings
  const [heroEnabled, setHeroEnabled] = useState(initialSite.hero.enabled);
  const [heroKicker] = useState(initialSite.hero.kicker);
  const [heroRole, setHeroRole] = useState(initialSite.hero.role);
  const [heroBio, setHeroBio] = useState(initialSite.hero.bio);
  const [heroAvatar, setHeroAvatar] = useState(initialSite.hero.avatar);
  const [heroLocation, setHeroLocation] = useState(initialSite.hero.location);
  const [heroStatus, setHeroStatus] = useState(initialSite.hero.status);
  const [heroTags, setHeroTags] = useState(initialSite.hero.tags);
  const [heroSocials, setHeroSocials] = useState<HeroSocialItem[]>(
    initialSite.hero.socials,
  );
  const [heroSignature, setHeroSignature] = useState<HeroSignatureConfig>(
    initialSite.hero.signature,
  );
  const [heroBusy, setHeroBusy] = useState(false);
  const [uploadingHeroAvatar, setUploadingHeroAvatar] = useState(false);
  const [uploadingQrId, setUploadingQrId] = useState<string | null>(null);

  // Top Navigation Tabs settings
  const [navTabs, setNavTabs] = useState<NavTabItem[]>(initialSite.navTabs);
  const [navBusy, setNavBusy] = useState(false);

  // Imagebed settings
  const [ib, setIb] = useState<ImagebedSettingsView>(initialImagebed);
  const [ibEnabled, setIbEnabled] = useState(initialImagebed.enabled);
  const [ibBaseUrl, setIbBaseUrl] = useState(initialImagebed.baseUrl);
  const [ibAuthMode, setIbAuthMode] = useState<ImagebedAuthMode>(
    initialImagebed.authMode,
  );
  const [ibSecret, setIbSecret] = useState("");
  const [ibClearSecret, setIbClearSecret] = useState(false);
  const [ibChannel, setIbChannel] = useState<ImagebedUploadChannel>(
    initialImagebed.uploadChannel,
  );
  const [ibChannelName, setIbChannelName] = useState(
    initialImagebed.channelName,
  );
  const [ibFolder, setIbFolder] = useState(initialImagebed.uploadFolder);
  const [ibBusy, setIbBusy] = useState(false);
  const [testingIb, setTestingIb] = useState(false);

  // GitHub OAuth comment login settings (default off, manually enabled)
  const [gh, setGh] = useState<GithubOAuthSettingsView>(initialGithubOAuth);
  const [ghEnabled, setGhEnabled] = useState(initialGithubOAuth.enabled);
  const [ghClientId, setGhClientId] = useState(initialGithubOAuth.clientId);
  const [ghClientSecret, setGhClientSecret] = useState("");
  const [ghClearSecret, setGhClearSecret] = useState(false);
  const [ghCallbackUrl, setGhCallbackUrl] = useState(
    initialGithubOAuth.callbackUrl,
  );
  const [ghBusy, setGhBusy] = useState(false);

  // Password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdBusy, setPwdBusy] = useState(false);

  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  async function onUploadFavicon(file: File) {
    setUploadingFavicon(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setFavicon(uploaded.url);
      setNotice({ type: "ok", text: "网站图标已上传至图床，请点击下方保存生效" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "图标上传失败",
      });
    } finally {
      setUploadingFavicon(false);
    }
  }

  async function onUploadOgImage(file: File) {
    setUploadingOgImage(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setOgImage(uploaded.url);
      setNotice({
        type: "ok",
        text: "默认分享封面图已上传至图床，请点击下方保存分享卡片设置生效",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "封面图上传失败",
      });
    } finally {
      setUploadingOgImage(false);
    }
  }

  async function onSaveShare(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setShareBusy(true);
    try {
      const normalizedHandle = twitterHandle.trim()
        ? normalizeTwitterHandle(twitterHandle)
        : "";
      if (twitterHandle.trim() && !normalizedHandle) {
        setNotice({
          type: "error",
          text: "X 账号格式不正确，请填写如 @username 或 https://x.com/username",
        });
        setShareBusy(false);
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
      setNotice({ type: "ok", text: "社交分享卡片（Open Graph / X）设置已保存" });
      router.refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof ApiClientError ? err.message : "保存分享卡片设置失败",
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

  async function onSaveSite(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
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
      setNotice({ type: "ok", text: "站点信息与浏览器标签页设置已保存" });
      router.refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存站点设置失败",
      });
    } finally {
      setSiteBusy(false);
    }
  }

  async function onUploadHeroAvatar(file: File) {
    setUploadingHeroAvatar(true);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setHeroAvatar(uploaded.url);
      setNotice({ type: "ok", text: "个人头像已上传至图床，请点击保存首页封面生效" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "头像上传失败",
      });
    } finally {
      setUploadingHeroAvatar(false);
    }
  }

  async function onUploadSocialQr(socialId: string, file: File) {
    setUploadingQrId(socialId);
    setNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      setHeroSocials((prev) =>
        prev.map((item) =>
          item.id === socialId ? { ...item, qrImage: uploaded.url } : item,
        ),
      );
      setNotice({
        type: "ok",
        text: "二维码已上传至图床，请点击下方保存首页封面生效",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "二维码上传失败",
      });
    } finally {
      setUploadingQrId(null);
    }
  }

  function updateSocial(index: number, patch: Partial<HeroSocialItem>) {
    setHeroSocials((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function changeSocialPlatform(index: number, nextPlatform: HeroSocialPlatform) {
    setHeroSocials((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const prevDefaultLabel = HERO_SOCIAL_META[item.platform].label;
        const nextDefaultLabel = HERO_SOCIAL_META[nextPlatform].label;
        const nextLabel =
          !item.label.trim() || item.label.trim() === prevDefaultLabel
            ? nextDefaultLabel
            : item.label;
        const nextUrl =
          nextPlatform === "rss" && !item.url.trim() ? "/rss.xml" : item.url;
        return {
          ...item,
          platform: nextPlatform,
          label: nextLabel,
          url: nextUrl,
        };
      }),
    );
  }

  function moveSocial(index: number, delta: -1 | 1) {
    setHeroSocials((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const current = copy[index]!;
      copy[index] = copy[target]!;
      copy[target] = current;
      return copy;
    });
  }

  function addSocial() {
    setHeroSocials((prev) => {
      const used = new Set(prev.map((s) => s.platform));
      const nextPlatform =
        HERO_SOCIAL_PLATFORMS.find((p) => !used.has(p)) ?? "website";
      return [
        ...prev,
        {
          id: `social-${Date.now().toString(36)}`,
          platform: nextPlatform,
          label: HERO_SOCIAL_META[nextPlatform].label,
          url: nextPlatform === "rss" ? "/rss.xml" : "",
          qrImage: "",
          qrNote: "",
          enabled: true,
        },
      ];
    });
  }

  function removeSocial(index: number) {
    setHeroSocials((prev) => prev.filter((_, i) => i !== index));
  }

  async function onSaveHero(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setHeroBusy(true);
    try {
      const cleanedSocials = heroSocials.map((item) => ({
        ...item,
        label: item.label.trim(),
        url: item.url.trim(),
        qrImage: item.qrImage.trim(),
        qrNote: item.qrNote.trim(),
      }));
      const primaryEmail =
        cleanedSocials
          .find((s) => s.enabled && s.platform === "email" && s.url)
          ?.url.replace(/^mailto:/i, "")
          .trim() ?? "";

      await adminApi.put("/api/admin/settings", {
        settings: {
          "site.hero": {
            enabled: heroEnabled,
            kicker: heroKicker.trim(),
            role: heroRole.trim(),
            bio: heroBio.trim(),
            avatar: heroAvatar.trim(),
            location: heroLocation.trim(),
            status: heroStatus.trim(),
            email: primaryEmail,
            tags: heroTags.trim(),
            socials: cleanedSocials,
            signature: heroSignature,
          },
        },
      });
      setHeroSocials(cleanedSocials);
      setNotice({ type: "ok", text: "首页全屏个人名片、艺术签名与社交地址已保存并生效" });
      router.refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof ApiClientError ? err.message : "保存首页封面设置失败",
      });
    } finally {
      setHeroBusy(false);
    }
  }

  function updateTab(index: number, patch: Partial<NavTabItem>) {
    setNavTabs((prev) =>
      prev.map((tab, i) => (i === index ? { ...tab, ...patch } : tab)),
    );
  }

  function moveTab(index: number, delta: -1 | 1) {
    setNavTabs((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const current = copy[index]!;
      copy[index] = copy[target]!;
      copy[target] = current;
      return copy;
    });
  }

  function addCustomTab() {
    setNavTabs((prev) => [
      ...prev,
      {
        id: `custom-${Date.now().toString(36)}`,
        label: "新栏目",
        href: "/",
        icon: "none",
        enabled: true,
        group: "primary",
      },
    ]);
  }

  function removeTab(index: number) {
    setNavTabs((prev) => prev.filter((_, i) => i !== index));
  }

  async function onSaveNavTabs() {
    setNotice(null);
    setNavBusy(true);
    try {
      await adminApi.put("/api/admin/settings", {
        settings: {
          "site.navTabs": navTabs,
        },
      });
      setNotice({ type: "ok", text: "顶部导航 Tab 配置已保存并生效" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存导航配置失败",
      });
    } finally {
      setNavBusy(false);
    }
  }

  async function onSaveGithubOAuth(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setGhBusy(true);
    try {
      const updated = await adminApi.put<GithubOAuthSettingsView>(
        "/api/admin/github-auth",
        {
          enabled: ghEnabled,
          clientId: ghClientId.trim(),
          clientSecret: ghClientSecret.trim(),
          clearClientSecret: ghClearSecret,
          callbackUrl: ghCallbackUrl.trim(),
        },
      );
      setGh(updated);
      setGhEnabled(updated.enabled);
      setGhClientId(updated.clientId);
      setGhCallbackUrl(updated.callbackUrl);
      setGhClientSecret("");
      setGhClearSecret(false);
      setNotice({
        type: "ok",
        text: updated.enabled
          ? "GitHub OAuth 登录评论配置已加密保存并开启"
          : "GitHub OAuth 登录评论配置已保存（当前为关闭状态）",
      });
      router.refresh();
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof ApiClientError
            ? err.message
            : "保存 GitHub OAuth 配置失败",
      });
    } finally {
      setGhBusy(false);
    }
  }

  async function onSaveImagebed(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setIbBusy(true);
    try {
      const updated = await adminApi.put<ImagebedSettingsView>(
        "/api/admin/imagebed",
        {
          enabled: ibEnabled,
          baseUrl: ibBaseUrl,
          authMode: ibAuthMode,
          apiSecret: ibSecret,
          clearApiSecret: ibClearSecret,
          uploadChannel: ibChannel,
          channelName: ibChannelName,
          uploadFolder: ibFolder,
        },
      );
      setIb(updated);
      setIbEnabled(updated.enabled);
      setIbBaseUrl(updated.baseUrl);
      setIbSecret("");
      setIbClearSecret(false);
      setNotice({ type: "ok", text: "自建图床配置已加密保存" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "保存图床配置失败",
      });
    } finally {
      setIbBusy(false);
    }
  }

  async function onTestImagebed() {
    setNotice(null);
    setTestingIb(true);
    try {
      const result = await adminApi.post<{
        ok: boolean;
        status: number;
        message: string;
      }>("/api/admin/imagebed/test");
      setNotice({
        type: result.ok ? "ok" : "error",
        text: `${result.message}（HTTP ${result.status}）`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "连接测试失败",
      });
    } finally {
      setTestingIb(false);
    }
  }

  async function onChangePassword(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (newPassword !== confirmPassword) {
      setNotice({ type: "error", text: "两次输入的新密码不一致" });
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
      setNotice({ type: "ok", text: "管理员密码已更新" });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "修改密码失败",
      });
    } finally {
      setPwdBusy(false);
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">站点与图床设置</h1>
          <p className="admin-subtitle">
            自定义网站浏览器标签页图标与名称、顶部导航栏 Tab、自建图床及管理员密码
          </p>
        </div>
      </header>

      {notice ? (
        <div
          className={`admin-banner ${notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"}`}
        >
          <span>{notice.text}</span>
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {/* Homepage Fullscreen Personal Hero Customization */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>首页全屏个人名片（下滑收起为报头）</span>
            <span className="admin-badge">
              {heroEnabled ? "全屏封面已开启" : "已切换为紧凑报头"}
            </span>
          </h2>
          <form onSubmit={onSaveHero} className="admin-form-grid-2">
            <div className="admin-field admin-form-span-2">
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={heroEnabled}
                  onChange={(e) => setHeroEnabled(e.target.checked)}
                />
                <span>
                  启用首页首屏全屏个人展示（向下滑动平滑收起并缩小为简洁报头样式）
                </span>
              </label>
            </div>

            <div className="admin-field">
              <label className="admin-label">身份 / 职业头衔</label>
              <input
                className="admin-input"
                maxLength={80}
                placeholder="如：全栈工程师 · 独立开发者"
                value={heroRole}
                onChange={(e) => setHeroRole(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">所在坐标（可选）</label>
              <input
                className="admin-input"
                maxLength={60}
                placeholder="如：Shanghai / Remote"
                value={heroLocation}
                onChange={(e) => setHeroLocation(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">当前近况（可选）</label>
              <input
                className="admin-input"
                maxLength={100}
                placeholder="如：正在打磨个人书房与写作"
                value={heroStatus}
                onChange={(e) => setHeroStatus(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label">关注领域 / 关键词（逗号分隔）</label>
              <input
                className="admin-input"
                maxLength={200}
                placeholder="如：TypeScript, 系统架构, 排版美学, 摄影"
                value={heroTags}
                onChange={(e) => setHeroTags(e.target.value)}
              />
            </div>

            <div className="admin-field admin-form-span-2">
              <label className="admin-label">个人头像 URL（可选，留空展示纸感印章首字）</label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="admin-input admin-mono"
                  placeholder="https://..."
                  value={heroAvatar}
                  onChange={(e) => setHeroAvatar(e.target.value)}
                />
                <button
                  type="button"
                  className="admin-btn"
                  disabled={uploadingHeroAvatar}
                  onClick={() => heroAvatarInputRef.current?.click()}
                >
                  <ImagePlus size={14} />
                  <span>{uploadingHeroAvatar ? "上传中…" : "上传"}</span>
                </button>
                <input
                  ref={heroAvatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onUploadHeroAvatar(f);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>

            <div className="admin-field admin-form-span-2">
              <label className="admin-label">首屏个人介绍（留空则沿用站点副标题）</label>
              <textarea
                className="admin-textarea"
                rows={3}
                maxLength={500}
                placeholder="写几句关于自己、写作主题与兴趣的话…"
                value={heroBio}
                onChange={(e) => setHeroBio(e.target.value)}
              />
            </div>

            {/* Artistic SVG Signature Workshop */}
            <div className="admin-field admin-form-span-2">
              <HeroSignatureWorkshop
                title={siteTitle}
                role={heroRole}
                bio={heroBio || siteSubtitle}
                value={heroSignature}
                onChange={setHeroSignature}
              />
            </div>

            {/* Personal Card Social Icons Config */}
            <div className="admin-field admin-form-span-2">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                  marginBottom: 8,
                }}
              >
                <div>
                  <label className="admin-label" style={{ marginBottom: 2 }}>
                    名片社交地址（图标展示：X / TG / 微信二维码 / GitHub / LinuxDo / 邮箱 / RSS 等）
                  </label>
                  <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                    填写链接或上传微信二维码后将自动展示在首页右侧个人名片底部，留空项不会显示；微信点击弹窗展示二维码，邮箱与 RSS 点击自动复制地址。
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    onClick={() => setHeroSocials(DEFAULT_HERO_SOCIALS)}
                  >
                    <RotateCcw size={12} />
                    <span>恢复默认</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    disabled={heroSocials.length >= 16}
                    onClick={addSocial}
                  >
                    <Plus size={12} />
                    <span>新增社交</span>
                  </button>
                </div>
              </div>

              <input
                ref={socialQrInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  const targetId = socialQrTargetIdRef.current;
                  if (f && targetId) {
                    void onUploadSocialQr(targetId, f);
                  }
                  socialQrTargetIdRef.current = null;
                  e.target.value = "";
                }}
              />

              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>显示</th>
                      <th>平台图标</th>
                      <th>悬停提示</th>
                      <th>地址 / 二维码配置</th>
                      <th style={{ textAlign: "right" }}>排序 / 删除</th>
                    </tr>
                  </thead>
                  <tbody>
                    {heroSocials.map((item, idx) => {
                      const meta = HERO_SOCIAL_META[item.platform];
                      return (
                        <tr key={item.id}>
                          <td>
                            <input
                              type="checkbox"
                              checked={item.enabled}
                              onChange={(e) =>
                                updateSocial(idx, { enabled: e.target.checked })
                              }
                              aria-label={`启用 ${item.label || meta.label}`}
                            />
                          </td>
                          <td style={{ minWidth: 150 }}>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                              }}
                            >
                              <span
                                style={{
                                  width: 28,
                                  height: 28,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  border: "1px solid var(--border)",
                                  borderRadius: 3,
                                  background: "var(--paper)",
                                  flexShrink: 0,
                                }}
                              >
                                <SocialIconSvg
                                  platform={item.platform}
                                  size={14}
                                />
                              </span>
                              <select
                                className="admin-select"
                                value={item.platform}
                                onChange={(e) =>
                                  changeSocialPlatform(
                                    idx,
                                    e.target.value as HeroSocialPlatform,
                                  )
                                }
                              >
                                {HERO_SOCIAL_PLATFORMS.map((p) => (
                                  <option key={p} value={p}>
                                    {HERO_SOCIAL_META[p].label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td style={{ minWidth: 110 }}>
                            <input
                              className="admin-input"
                              maxLength={40}
                              placeholder={meta.label}
                              value={item.label}
                              onChange={(e) =>
                                updateSocial(idx, { label: e.target.value })
                              }
                            />
                          </td>
                          <td style={{ minWidth: 280 }}>
                            {item.platform === "wechat" ? (
                              <div
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 6,
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 6,
                                  }}
                                >
                                  {item.qrImage ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={item.qrImage}
                                      alt="微信二维码预览"
                                      style={{
                                        width: 30,
                                        height: 30,
                                        objectFit: "cover",
                                        border: "1px solid var(--border)",
                                        borderRadius: 2,
                                        flexShrink: 0,
                                        background: "#fff",
                                      }}
                                    />
                                  ) : null}
                                  <input
                                    className="admin-input admin-mono"
                                    placeholder="微信二维码图片 URL（https://...）"
                                    value={item.qrImage}
                                    onChange={(e) =>
                                      updateSocial(idx, {
                                        qrImage: e.target.value,
                                      })
                                    }
                                  />
                                  <button
                                    type="button"
                                    className="admin-btn admin-btn-sm"
                                    disabled={uploadingQrId === item.id}
                                    onClick={() => {
                                      socialQrTargetIdRef.current = item.id;
                                      socialQrInputRef.current?.click();
                                    }}
                                  >
                                    <ImagePlus size={12} />
                                    <span>
                                      {uploadingQrId === item.id
                                        ? "上传中…"
                                        : "上传"}
                                    </span>
                                  </button>
                                </div>
                                <input
                                  className="admin-input"
                                  maxLength={120}
                                  placeholder={meta.placeholder}
                                  value={item.qrNote}
                                  onChange={(e) =>
                                    updateSocial(idx, {
                                      qrNote: e.target.value,
                                    })
                                  }
                                />
                              </div>
                            ) : (
                              <input
                                className="admin-input admin-mono"
                                placeholder={meta.placeholder}
                                value={item.url}
                                onChange={(e) =>
                                  updateSocial(idx, { url: e.target.value })
                                }
                              />
                            )}
                          </td>
                          <td
                            style={{
                              textAlign: "right",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <div style={{ display: "inline-flex", gap: 4 }}>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm"
                                disabled={idx === 0}
                                onClick={() => moveSocial(idx, -1)}
                                aria-label="上移"
                              >
                                <ArrowUp size={12} />
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm"
                                disabled={idx === heroSocials.length - 1}
                                onClick={() => moveSocial(idx, 1)}
                                aria-label="下移"
                              >
                                <ArrowDown size={12} />
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-danger"
                                onClick={() => removeSocial(idx)}
                                aria-label="删除"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="admin-form-span-2">
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={heroBusy}
              >
                <Save size={14} />
                <span>{heroBusy ? "保存中…" : "保存首页封面设置"}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Top Navigation Tabs Customization */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>全站导航配置（名称 / 分组 / 图标 / 排序 / 显隐）</span>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => setNavTabs(DEFAULT_NAV_TABS)}
              >
                <RotateCcw size={12} />
                <span>恢复默认</span>
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={addCustomTab}
              >
                <Plus size={12} />
                <span>新增 Tab</span>
              </button>
            </div>
          </h2>

          <p className="admin-help" style={{ marginBottom: 12 }}>
            归属「顶栏」直接作为一级入口展示；归属「藏馆」自动收拢至顶栏「藏馆 ⌄」下拉菜单（下拉菜单位置随列表中首个藏馆条目决定）；归属「页脚」展示在全站底部；
            <code>/search</code> 固定渲染为顶栏右侧 <code>⌘K</code> 按钮。
            {splitSiteNavTabs(navTabs).headerItems.length > 6 ? (
              <span style={{ color: "var(--accent)", marginLeft: 6 }}>
                当前顶栏共 {splitSiteNavTabs(navTabs).headerItems.length} 个入口，建议保持在 5–6 个以内以维持克制感。
              </span>
            ) : null}
          </p>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>显示</th>
                  <th>名称</th>
                  <th>归属分组</th>
                  <th>图标</th>
                  <th>跳转路径</th>
                  <th style={{ textAlign: "right" }}>排序 / 删除</th>
                </tr>
              </thead>
              <tbody>
                {navTabs.map((tab, idx) => {
                  const isSearchSlot =
                    tab.href === "/search" || tab.id === "search";
                  const currentGroup = resolveNavTabGroup(tab);
                  return (
                    <tr key={tab.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={tab.enabled}
                          onChange={(e) =>
                            updateTab(idx, { enabled: e.target.checked })
                          }
                          aria-label={`启用 ${tab.label}`}
                        />
                      </td>
                      <td style={{ minWidth: 110 }}>
                        <input
                          className="admin-input"
                          value={tab.label}
                          onChange={(e) =>
                            updateTab(idx, { label: e.target.value })
                          }
                        />
                      </td>
                      <td style={{ minWidth: 112 }}>
                        {isSearchSlot ? (
                          <span className="admin-badge">搜索 ⌘K</span>
                        ) : (
                          <select
                            className="admin-select"
                            value={currentGroup}
                            onChange={(e) =>
                              updateTab(idx, {
                                group: e.target.value as NavTabGroup,
                              })
                            }
                            aria-label={`${tab.label} 归属分组`}
                          >
                            {NAV_TAB_GROUPS.map((groupKey) => (
                              <option key={groupKey} value={groupKey}>
                                {NAV_TAB_GROUP_LABELS[groupKey]}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td style={{ minWidth: 165 }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              width: 24,
                              height: 24,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              border: "1px solid var(--border)",
                              borderRadius: 3,
                              background: "var(--paper)",
                              flexShrink: 0,
                            }}
                          >
                            <NavTabIconSvg icon={tab.icon} size={14} />
                          </span>
                          <select
                            className="admin-select"
                            value={tab.icon}
                            onChange={(e) =>
                              updateTab(idx, {
                                icon: e.target.value as NavTabIcon,
                              })
                            }
                          >
                            {NAV_TAB_ICONS.map((iconKey) => (
                              <option key={iconKey} value={iconKey}>
                                {NAV_TAB_ICON_LABELS[iconKey]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td style={{ minWidth: 150 }}>
                        <input
                          className="admin-input admin-mono"
                          value={tab.href}
                          onChange={(e) =>
                            updateTab(idx, { href: e.target.value })
                          }
                        />
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: 4 }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            disabled={idx === 0}
                            onClick={() => moveTab(idx, -1)}
                            aria-label="上移"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm"
                            disabled={idx === navTabs.length - 1}
                            onClick={() => moveTab(idx, 1)}
                            aria-label="下移"
                          >
                            <ArrowDown size={12} />
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-danger"
                            onClick={() => removeTab(idx)}
                            aria-label="删除"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={navBusy}
              onClick={() => void onSaveNavTabs()}
            >
              <Save size={14} />
              <span>{navBusy ? "保存中…" : "保存导航 Tab 设置"}</span>
            </button>
          </div>
        </section>

        {/* Browser Tab + Site Identity & Password */}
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
                  onChange={(e) => setSiteTitle(e.target.value)}
                />
              </div>

              <div className="admin-field">
                <label className="admin-label">浏览器标签页名称（Tab Title）</label>
                <input
                  className="admin-input"
                  placeholder="留空则与页面报头标题一致"
                  value={tabTitle}
                  onChange={(e) => setTabTitle(e.target.value)}
                />
              </div>

              <div className="admin-field">
                <label className="admin-label">浏览器标签页图标（Favicon）</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    className="admin-input admin-mono"
                    placeholder="https://... 或上传 PNG/WebP 图标"
                    value={favicon}
                    onChange={(e) => setFavicon(e.target.value)}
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
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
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
                  onChange={(e) => setSiteSubtitle(e.target.value)}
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

        {/* Social Share Card (Open Graph & X / Twitter) */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>社交分享卡片（Open Graph / X）</span>
            {/*<span className="admin-badge admin-mono">*/}
            {/*  twitter:card = {twitterCard}*/}
            {/*</span>*/}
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
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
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
                      <img
                        src={effectiveShareImage}
                        alt="分享封面预览"
                      />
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
                      {siteSubtitle || heroBio || "A minimal, fast personal blog and digital garden."}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="admin-share-card-compact">
                  <div className="admin-share-card-media-square">
                    {effectiveShareImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={effectiveShareImage}
                        alt="分享缩略图预览"
                      />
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
                      {siteSubtitle || heroBio || "A minimal, fast personal blog and digital garden."}
                    </div>
                  </div>
                </div>
              )}

              <div className="admin-share-meta-pills">
                <span className="admin-badge">封面：{shareImageSourceLabel}</span>
                {effectiveXHandle ? (
                  <span className="admin-badge admin-mono">
                    {effectiveXHandle}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* GitHub OAuth Comment Login Config */}
        <section id="github-oauth" className="admin-card">
          <h2 className="admin-card-title">
            <span>评论 GitHub OAuth 登录配置</span>
            <span
              className={
                gh.enabled && gh.secretConfigured
                  ? "admin-badge admin-badge-ok"
                  : "admin-badge"
              }
            >
              {gh.enabled && gh.secretConfigured ? "已开启" : "未开启（默认关闭）"}
            </span>
          </h2>

          <form onSubmit={onSaveGithubOAuth} className="admin-form-grid-2">
            <div className="admin-form-span-2">
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={ghEnabled}
                  onChange={(e) => setGhEnabled(e.target.checked)}
                />
                <span>
                  启用 GitHub 登录评论（开启后，访客只需登录一次 GitHub 即可在留言板、文章、碎碎念与照片墙直接评论，无需重复填写资料；关闭时使用访客昵称留言）
                </span>
              </label>
            </div>

            <div className="admin-field">
              <label className="admin-label">Client ID</label>
              <input
                className="admin-input admin-mono"
                placeholder="Ov23li..."
                value={ghClientId}
                onChange={(e) => setGhClientId(e.target.value)}
              />
              <span className="admin-help">
                在 GitHub Settings → Developer settings → OAuth Apps 中创建应用获取
              </span>
            </div>

            <div className="admin-field">
              <label className="admin-label">
                Client Secret
                {gh.secretConfigured ? (
                  <span
                    className="admin-badge admin-badge-ok"
                    style={{ marginLeft: 8 }}
                  >
                    已加密存储
                  </span>
                ) : null}
              </label>
              <input
                type="password"
                className="admin-input admin-mono"
                placeholder={
                  gh.secretConfigured
                    ? "已保存（留空则保持原 Secret 不变）"
                    : "粘贴 GitHub OAuth App 的 Client Secret"
                }
                value={ghClientSecret}
                disabled={ghClearSecret}
                onChange={(e) => setGhClientSecret(e.target.value)}
              />
              {gh.secretConfigured ? (
                <label className="admin-checkbox" style={{ marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={ghClearSecret}
                    onChange={(e) => {
                      setGhClearSecret(e.target.checked);
                      if (e.target.checked) setGhClientSecret("");
                    }}
                  />
                  <span style={{ color: "var(--danger)" }}>
                    清除已保存的 Client Secret 并停用 GitHub 登录
                  </span>
                </label>
              ) : null}
            </div>

            <div className="admin-field admin-form-span-2">
              <label className="admin-label">
                回调地址（Authorization callback URL，留空使用默认）
              </label>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <input
                  className="admin-input admin-mono"
                  style={{ flex: 1, minWidth: 240 }}
                  placeholder={gh.defaultCallbackUrl}
                  value={ghCallbackUrl}
                  onChange={(e) => setGhCallbackUrl(e.target.value)}
                />
                <button
                  type="button"
                  className="admin-btn"
                  onClick={() => setGhCallbackUrl(gh.defaultCallbackUrl)}
                >
                  填入默认回调地址
                </button>
              </div>
              <span className="admin-help">
                需与 GitHub OAuth App 中填写的 Authorization callback URL 完全一致，默认值为{" "}
                <code>{gh.defaultCallbackUrl}</code>
              </span>
            </div>

            <div className="admin-form-span-2">
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={ghBusy}
              >
                <Save size={14} />
                <span>{ghBusy ? "保存中…" : "保存 GitHub OAuth 配置"}</span>
              </button>
            </div>
          </form>
        </section>

        {/* CloudFlare-ImgBed Config */}
        <section className="admin-card">
          <h2 className="admin-card-title">
            <span>自建图床配置（CloudFlare-ImgBed）</span>
            <span
              className={
                ib.enabled && ib.secretConfigured
                  ? "admin-badge admin-badge-ok"
                  : "admin-badge admin-badge-warn"
              }
            >
              {ib.enabled && ib.secretConfigured
                ? `已启用 (${ib.source === "env" ? "环境变量" : "数据库"})`
                : "未启用"}
            </span>
          </h2>

          <form onSubmit={onSaveImagebed} className="admin-form-grid-2">
            <div className="admin-form-span-2">
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={ibEnabled}
                  onChange={(e) => setIbEnabled(e.target.checked)}
                />
                <span>启用数据库图床配置（关闭时回退环境变量）</span>
              </label>
            </div>

            <div className="admin-field">
              <label className="admin-label">图床服务根地址</label>
              <input
                className="admin-input admin-mono"
                placeholder="https://img.example.com"
                value={ibBaseUrl}
                onChange={(e) => setIbBaseUrl(e.target.value)}
              />
              <span className="admin-help">
                填写域名根路径，不要包含 <code>/upload</code>
              </span>
            </div>

            <div className="admin-field">
              <label className="admin-label">鉴权模式</label>
              <select
                className="admin-select"
                value={ibAuthMode}
                onChange={(e) =>
                  setIbAuthMode(e.target.value as ImagebedAuthMode)
                }
              >
                <option value="token">API Token（推荐，支持上传与远端删除）</option>
                <option value="authCode">authCode（仅上传）</option>
              </select>
            </div>

            <div className="admin-field admin-form-span-2">
              <label className="admin-label">
                {ibAuthMode === "token" ? "API Token" : "上传认证码 (authCode)"}
                {ib.secretConfigured ? (
                  <span
                    className="admin-badge admin-badge-ok"
                    style={{ marginLeft: 8 }}
                  >
                    已加密存储
                  </span>
                ) : null}
              </label>
              <input
                type="password"
                className="admin-input admin-mono"
                placeholder={
                  ib.secretConfigured
                    ? "已保存（留空则保持原密钥不变）"
                    : "粘贴你的图床 API Token 或 authCode"
                }
                value={ibSecret}
                disabled={ibClearSecret}
                onChange={(e) => setIbSecret(e.target.value)}
              />
              {ib.secretConfigured ? (
                <label className="admin-checkbox" style={{ marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={ibClearSecret}
                    onChange={(e) => {
                      setIbClearSecret(e.target.checked);
                      if (e.target.checked) setIbSecret("");
                    }}
                  />
                  <span style={{ color: "var(--danger)" }}>
                    清除已保存的密钥并停用图床
                  </span>
                </label>
              ) : null}
            </div>

            <div className="admin-field">
              <label className="admin-label">存储渠道 (uploadChannel)</label>
              <select
                className="admin-select"
                value={ibChannel}
                onChange={(e) =>
                  setIbChannel(e.target.value as ImagebedUploadChannel)
                }
              >
                {IMAGEBED_CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch === "default" ? "default（遵循图床默认渠道）" : ch}
                  </option>
                ))}
              </select>
            </div>

            <div className="admin-field">
              <label className="admin-label">渠道名称 (channelName，可选)</label>
              <input
                className="admin-input admin-mono"
                placeholder="多渠道同名时指定"
                value={ibChannelName}
                onChange={(e) => setIbChannelName(e.target.value)}
              />
            </div>

            <div className="admin-field admin-form-span-2">
              <label className="admin-label">上传目录 (uploadFolder，可选)</label>
              <input
                className="admin-input admin-mono"
                placeholder="例如：folio 或 blog/2026"
                value={ibFolder}
                onChange={(e) => setIbFolder(e.target.value)}
              />
            </div>

            <div
              className="admin-form-span-2"
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={ibBusy}
              >
                <Save size={14} />
                <span>{ibBusy ? "保存中…" : "保存图床配置"}</span>
              </button>
              <button
                type="button"
                className="admin-btn"
                disabled={testingIb || !ib.secretConfigured}
                onClick={() => void onTestImagebed()}
              >
                <PlugZap size={14} />
                <span>{testingIb ? "测试中…" : "测试当前已保存配置"}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
