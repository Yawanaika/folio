"use client";

import { useState } from "react";
import { Check, Copy, Download, RotateCcw } from "lucide-react";
import {
  buildStandaloneSignatureSvg,
  HERO_SIGNATURE_STYLE_META,
  HeroSignatureSvg,
} from "@/components/HeroSignatureSvg";
import { getSignatureAspectRatio } from "@/components/signature-engine";
import {
  HERO_SIGNATURE_ACCENTS,
  HERO_SIGNATURE_STYLES,
  type HeroSignatureAccent,
  type HeroSignatureConfig,
  type HeroSignatureStyle,
} from "@/server/modules/settings/contracts";

const ACCENT_LABELS: Record<HeroSignatureAccent, string> = {
  dot: "印泥红点",
  seal: "微型朱红印章",
  none: "无点缀",
};

interface HeroSignatureWorkshopProps {
  title: string;
  role: string;
  bio: string;
  value: HeroSignatureConfig;
  onChange: (next: HeroSignatureConfig) => void;
}

export function HeroSignatureWorkshop({
  title,
  role,
  bio,
  value,
  onChange,
}: HeroSignatureWorkshopProps) {
  const [replayKey, setReplayKey] = useState(0);
  const [previewDark, setPreviewDark] = useState(false);
  const [copiedSvg, setCopiedSvg] = useState(false);

  function patch(partial: Partial<HeroSignatureConfig>, replay = false) {
    onChange({ ...value, ...partial });
    if (replay) {
      setReplayKey((k) => k + 1);
    }
  }

  const effectiveTitle = title.trim() || "Folio";

  async function onCopySvg() {
    const code = buildStandaloneSignatureSvg(value, effectiveTitle, value.animate);
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(code);
        ok = true;
      }
    } catch {
      // Fallback below
    }
    if (!ok) {
      const textarea = document.createElement("textarea");
      textarea.value = code;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(textarea);
    }
    if (ok) {
      setCopiedSvg(true);
      window.setTimeout(() => setCopiedSvg(false), 1800);
    }
  }

  function onDownloadSvg() {
    const code = buildStandaloneSignatureSvg(value, effectiveTitle, value.animate);
    const blob = new Blob([code], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeSlug = effectiveTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "signature";
    a.download = `${safeSlug}-signature-${value.style.toLowerCase()}-${value.accent}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Dynamic preview width matching 1.2–1.5x of serif title using the live Masthead aspect ratio
  const aspectRatio = getSignatureAspectRatio(effectiveTitle, value);
  const previewWidthPx = Math.round(58 * value.heightScale * aspectRatio);

  return (
    <div className="admin-sig-workshop">
      <div className="admin-sig-header">
        <div>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={value.enabled}
              onChange={(e) => patch({ enabled: e.target.checked }, e.target.checked)}
            />
            <span>首页艺术签名 SVG（替代首屏衬线文字标题，保留语义化 h1）</span>
          </label>
          <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 3 }}>
            签名文本实时取自下方「页面报头标题（Masthead）」（当前：<strong style={{ color: "var(--ink)" }}>{effectiveTitle}</strong>），使用 <code className="admin-mono">stroke=&quot;currentColor&quot;</code>，视觉高度自动约束为衬线标题的 1.2–1.5 倍。
          </div>
        </div>
        <span className="admin-badge">
          {value.enabled ? "首页艺术签名已开启" : "当前使用衬线文字"}
        </span>
      </div>

      {/* Live Hero Preview Stage */}
      <div className={`admin-sig-stage${previewDark ? " is-dark" : ""}`}>
        <div className="admin-sig-stage-bar">
          <span className="admin-sig-stage-label">
            首屏实景预览 · 点击签名重播落笔动画
          </span>
          <button
            type="button"
            className="admin-sig-theme-btn"
            onClick={() => setPreviewDark((d) => !d)}
          >
            {previewDark ? "切换纸感浅色" : "切换深夜预览"}
          </button>
        </div>

        <div className="admin-sig-preview-body">
          <div
            className="admin-sig-svg-wrap"
            style={{ width: `min(100%, ${previewWidthPx}px)` }}
            onClick={() => setReplayKey((k) => k + 1)}
            title="点击重播书写动画"
          >
            <HeroSignatureSvg
              text={effectiveTitle}
              config={value}
              replayKey={replayKey}
              decorative={false}
              className="admin-sig-svg"
            />
          </div>
          {role ? <p className="admin-sig-preview-role">{role}</p> : null}
          {bio ? <p className="admin-sig-preview-bio">{bio}</p> : null}
        </div>
      </div>

      {/* Parameter Controls */}
      <div className="admin-sig-controls">
        <div className="admin-sig-control-group">
          <span className="admin-label">签名风格</span>
          <div className="admin-sig-segmented">
            {HERO_SIGNATURE_STYLES.map((styleKey: HeroSignatureStyle) => (
              <button
                key={styleKey}
                type="button"
                className={`admin-sig-seg-btn${value.style === styleKey ? " active" : ""}`}
                onClick={() => patch({ style: styleKey }, true)}
              >
                {HERO_SIGNATURE_STYLE_META[styleKey].name}
              </button>
            ))}
          </div>
        </div>

        <div className="admin-sig-control-group">
          <span className="admin-label">朱红点睛</span>
          <div className="admin-sig-segmented">
            {HERO_SIGNATURE_ACCENTS.map((accentKey) => (
              <button
                key={accentKey}
                type="button"
                className={`admin-sig-seg-btn${value.accent === accentKey ? " active" : ""}`}
                onClick={() => patch({ accent: accentKey })}
              >
                {ACCENT_LABELS[accentKey]}
              </button>
            ))}
          </div>
        </div>

        <div className="admin-sig-control-group">
          <div className="admin-sig-slider-head">
            <span className="admin-label">笔迹粗细</span>
            <span className="admin-mono" style={{ fontSize: 12 }}>
              {value.strokeWidth.toFixed(1)}px
            </span>
          </div>
          <input
            type="range"
            className="admin-sig-slider"
            min={1.8}
            max={4.2}
            step={0.1}
            value={value.strokeWidth}
            onChange={(e) =>
              patch({ strokeWidth: Number(parseFloat(e.target.value).toFixed(1)) })
            }
            aria-label="调整艺术签名笔迹粗细"
          />
        </div>

        <div className="admin-sig-control-group">
          <div className="admin-sig-slider-head">
            <span className="admin-label">视觉高度比例（相对衬线标题）</span>
            <span className="admin-mono" style={{ fontSize: 12 }}>
              {value.heightScale.toFixed(2)}×
            </span>
          </div>
          <input
            type="range"
            className="admin-sig-slider"
            min={1.2}
            max={1.5}
            step={0.05}
            value={value.heightScale}
            onChange={(e) =>
              patch({ heightScale: Number(parseFloat(e.target.value).toFixed(2)) })
            }
            aria-label="调整艺术签名视觉高度比例"
          />
        </div>
      </div>

      {/* Footer Actions: Replay, Animation Toggle, Copy/Download SVG */}
      <div className="admin-sig-actions">
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={() => setReplayKey((k) => k + 1)}
          >
            <RotateCcw size={12} />
            <span>重播书写动画</span>
          </button>

          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              color: "var(--ink-secondary)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={value.animate}
              onChange={(e) => patch({ animate: e.target.checked }, e.target.checked)}
            />
            <span>首页与导出包含落笔动画</span>
          </label>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={() => void onCopySvg()}
          >
            {copiedSvg ? <Check size={12} /> : <Copy size={12} />}
            <span>{copiedSvg ? "已复制 SVG" : "复制 SVG 代码"}</span>
          </button>

          <button
            type="button"
            className="admin-btn admin-btn-sm"
            onClick={onDownloadSvg}
          >
            <Download size={12} />
            <span>下载 .svg</span>
          </button>
        </div>
      </div>
    </div>
  );
}
