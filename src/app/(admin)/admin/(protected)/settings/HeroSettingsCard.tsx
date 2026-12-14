"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type SubmitEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import { HERO_SOCIAL_META, SocialIconSvg } from "@/components/SocialIconSvg";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import { IMAGE_ACCEPT_ATTR } from "@/lib/media-type";
import type { MediaDto } from "@/server/modules/media/contracts";
import {
  DEFAULT_HERO_SOCIALS,
  HERO_SOCIAL_PLATFORMS,
  type HeroSignatureConfig,
  type HeroSocialItem,
  type HeroSocialPlatform,
  type HomeHeroConfig,
} from "@/server/modules/settings/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";
import { HeroSignatureWorkshop } from "./HeroSignatureWorkshop";

export interface HeroSettingsCardProps {
  initialHero: HomeHeroConfig;
  siteTitle: string;
  siteSubtitle: string;
  heroBio: string;
  heroAvatar: string;
  heroSocials: HeroSocialItem[];
  onHeroBioChange: (v: string) => void;
  onHeroAvatarChange: (v: string) => void;
  onHeroSocialsChange: (
    next: HeroSocialItem[] | ((prev: HeroSocialItem[]) => HeroSocialItem[]),
  ) => void;
  onNotice: (notice: AdminNotice) => void;
}

export function HeroSettingsCard({
  initialHero,
  siteTitle,
  siteSubtitle,
  heroBio,
  heroAvatar,
  heroSocials,
  onHeroBioChange,
  onHeroAvatarChange,
  onHeroSocialsChange,
  onNotice,
}: HeroSettingsCardProps) {
  const router = useRouter();
  const heroAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const socialQrInputRef = useRef<HTMLInputElement | null>(null);
  const socialQrTargetIdRef = useRef<string | null>(null);

  const [heroEnabled, setHeroEnabled] = useState(initialHero.enabled);
  const [heroRole, setHeroRole] = useState(initialHero.role);
  const [heroLocation, setHeroLocation] = useState(initialHero.location);
  const [heroStatus, setHeroStatus] = useState(initialHero.status);
  const [heroTags, setHeroTags] = useState(initialHero.tags);
  const [heroSignature, setHeroSignature] = useState<HeroSignatureConfig>(
    initialHero.signature,
  );
  const [heroBusy, setHeroBusy] = useState(false);
  const [uploadingHeroAvatar, setUploadingHeroAvatar] = useState(false);
  const [uploadingQrId, setUploadingQrId] = useState<string | null>(null);

  async function onUploadHeroAvatar(file: File) {
    setUploadingHeroAvatar(true);
    onNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      onHeroAvatarChange(uploaded.url);
      onNotice({
        type: "ok",
        text: "个人头像已上传至图床，请点击保存首页封面生效",
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "头像上传失败"),
      });
    } finally {
      setUploadingHeroAvatar(false);
    }
  }

  async function onUploadSocialQr(socialId: string, file: File) {
    setUploadingQrId(socialId);
    onNotice(null);
    try {
      const uploaded = await adminApi.upload<MediaDto>(
        "/api/admin/media/upload",
        file,
      );
      onHeroSocialsChange((prev) =>
        prev.map((item) =>
          item.id === socialId ? { ...item, qrImage: uploaded.url } : item,
        ),
      );
      onNotice({
        type: "ok",
        text: "二维码已上传至图床，请点击下方保存首页封面生效",
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "二维码上传失败"),
      });
    } finally {
      setUploadingQrId(null);
    }
  }

  function updateSocial(index: number, patch: Partial<HeroSocialItem>) {
    onHeroSocialsChange((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function changeSocialPlatform(index: number, nextPlatform: HeroSocialPlatform) {
    onHeroSocialsChange((prev) =>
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
    onHeroSocialsChange((prev) => {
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
    onHeroSocialsChange((prev) => {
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
    onHeroSocialsChange((prev) => prev.filter((_, i) => i !== index));
  }

  async function onSaveHero(e: SubmitEvent) {
    e.preventDefault();
    onNotice(null);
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
            kicker: initialHero.kicker.trim(),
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
      onHeroSocialsChange(cleanedSocials);
      onNotice({
        type: "ok",
        text: "首页全屏个人名片、艺术签名与社交地址已保存并生效",
      });
      router.refresh();
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存首页封面设置失败"),
      });
    } finally {
      setHeroBusy(false);
    }
  }

  return (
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
          <label className="admin-label">
            个人头像 URL（可选，留空展示纸感印章首字）
          </label>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              className="admin-input admin-mono"
              placeholder="https://..."
              value={heroAvatar}
              onChange={(e) => onHeroAvatarChange(e.target.value)}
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
              accept={IMAGE_ACCEPT_ATTR}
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
          <label className="admin-label">
            首屏个人介绍（留空则沿用站点副标题）
          </label>
          <textarea
            className="admin-textarea"
            rows={3}
            maxLength={500}
            placeholder="写几句关于自己、写作主题与兴趣的话…"
            value={heroBio}
            onChange={(e) => onHeroBioChange(e.target.value)}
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
                onClick={() => onHeroSocialsChange(DEFAULT_HERO_SOCIALS)}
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
            accept={IMAGE_ACCEPT_ATTR}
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
                            <SocialIconSvg platform={item.platform} size={14} />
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
                                  updateSocial(idx, { qrImage: e.target.value })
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
                                updateSocial(idx, { qrNote: e.target.value })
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
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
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
  );
}
