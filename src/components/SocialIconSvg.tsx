import type { HeroSocialPlatform } from "@/server/modules/settings/contracts";

export interface SocialPlatformMeta {
  label: string;
  placeholder: string;
  kind: "url" | "email" | "qr";
}

export const HERO_SOCIAL_META: Record<HeroSocialPlatform, SocialPlatformMeta> = {
  x: {
    label: "X",
    placeholder: "https://x.com/username",
    kind: "url",
  },
  telegram: {
    label: "Telegram",
    placeholder: "https://t.me/username",
    kind: "url",
  },
  wechat: {
    label: "微信",
    placeholder: "微信号或扫码提示（如：扫码添加，备注来意）",
    kind: "qr",
  },
  github: {
    label: "GitHub",
    placeholder: "https://github.com/username",
    kind: "url",
  },
  linuxdo: {
    label: "LinuxDo",
    placeholder: "https://linux.do/u/username",
    kind: "url",
  },
  email: {
    label: "邮箱",
    placeholder: "hello@example.com",
    kind: "email",
  },
  rss: {
    label: "RSS 订阅",
    placeholder: "/rss.xml",
    kind: "url",
  },
  bilibili: {
    label: "Bilibili",
    placeholder: "https://space.bilibili.com/...",
    kind: "url",
  },
  xiaohongshu: {
    label: "小红书",
    placeholder: "https://www.xiaohongshu.com/user/profile/...",
    kind: "url",
  },
  weibo: {
    label: "微博",
    placeholder: "https://weibo.com/...",
    kind: "url",
  },
  jike: {
    label: "即刻",
    placeholder: "https://web.okjike.com/u/...",
    kind: "url",
  },
  youtube: {
    label: "YouTube",
    placeholder: "https://youtube.com/@...",
    kind: "url",
  },
  linkedin: {
    label: "LinkedIn",
    placeholder: "https://linkedin.com/in/...",
    kind: "url",
  },
  website: {
    label: "主页",
    placeholder: "https://example.com",
    kind: "url",
  },
};

export function SocialIconSvg({
  platform,
  size = 17,
}: {
  platform: HeroSocialPlatform;
  size?: number;
}) {
  const strokeCommon = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    style: { flexShrink: 0, display: "block" },
  };

  switch (platform) {
    case "x":
      return (
        <svg {...strokeCommon}>
          <path d="M4 4l11.733 16h4.267l-11.733-16z" />
          <path d="M4 20l6.768-6.768m2.46-2.46L20 4" />
        </svg>
      );
    case "telegram":
      return (
        <svg {...strokeCommon}>
          <path d="M21 5 2 12.5l7 1.5M21 5l-2.5 15L9 14M21 5 9 14m0 0v5l3.25-3.25" />
        </svg>
      );
    case "wechat":
      return (
        <svg {...strokeCommon}>
          <path d="M16.5 10c3.038 0 5.5 2.015 5.5 4.5 0 1.397-.778 2.645-2 3.47l.5 2.03-2.3-.95a6.66 6.66 0 0 1-1.7.2c-3.038 0-5.5-2.015-5.5-4.5s2.462-4.75 5.5-4.75Z" />
          <path d="M11.11 15.96A8.1 8.1 0 0 1 9 16.25c-.86 0-1.68-.12-2.44-.34L3.5 17.25l.74-2.54C2.85 13.69 2 12.18 2 10.5 2 7.462 5.134 5 9 5c3.52 0 6.43 2.04 6.92 4.7" />
          <circle cx="6.8" cy="9.4" r="0.6" fill="currentColor" stroke="none" />
          <circle cx="11.2" cy="9.4" r="0.6" fill="currentColor" stroke="none" />
          <circle cx="14.7" cy="14" r="0.55" fill="currentColor" stroke="none" />
          <circle cx="18.3" cy="14" r="0.55" fill="currentColor" stroke="none" />
        </svg>
      );
    case "github":
      return (
        <svg {...strokeCommon}>
          <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
          <path d="M9 18c-4.51 2-5-2-7-2" />
        </svg>
      );
    case "linuxdo":
      return (
        <svg {...strokeCommon}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3.6 9h16.8" />
          <path d="M3.6 15h16.8" />
          <path d="M9.75 11.1v2.2h4.5" />
        </svg>
      );
    case "email":
      return (
        <svg {...strokeCommon}>
          <rect width="20" height="16" x="2" y="4" rx="2" />
          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </svg>
      );
    case "rss":
      return (
        <svg {...strokeCommon}>
          <path d="M4 11a9 9 0 0 1 9 9" />
          <path d="M4 4a16 16 0 0 1 16 16" />
          <circle cx="5" cy="19" r="1.15" fill="currentColor" stroke="none" />
        </svg>
      );
    case "bilibili":
      return (
        <svg {...strokeCommon}>
          <path d="m8 3 3 3.5M16 3l-3 3.5" />
          <rect width="18" height="13" x="3" y="7" rx="3" />
          <path d="M9 12v2M15 12v2" />
        </svg>
      );
    case "xiaohongshu":
      return (
        <svg {...strokeCommon}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <path d="M9.5 8h5M9.5 12h3.5" />
        </svg>
      );
    case "weibo":
      return (
        <svg {...strokeCommon}>
          <path d="M10 19.5c-4.4 0-8-2.3-8-5.5 0-2.1 1.6-4.4 3.8-6 1.7-1.2 3.3-1.4 3.8-.5.3.5.1 1.3-.3 1.9 1.6-.6 3.5-.6 4.7.1.7.4.9 1.1.5 1.8 1.5.5 2.5 1.6 2.5 3.1 0 2.9-3.1 5.1-7 5.1Z" />
          <path d="M16.5 4.5a6.5 6.5 0 0 1 5.5 6.4" />
          <path d="M16.5 8a3.2 3.2 0 0 1 2.7 3" />
          <circle cx="9.2" cy="14.5" r="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "jike":
      return (
        <svg {...strokeCommon}>
          <path d="M15 4v11.5a4.5 4.5 0 0 1-9 0" />
          <circle cx="15" cy="4" r="0.9" fill="currentColor" stroke="none" />
        </svg>
      );
    case "youtube":
      return (
        <svg {...strokeCommon}>
          <rect width="20" height="14" x="2" y="5" rx="4" />
          <polygon points="10 9 15 12 10 15 10 9" />
        </svg>
      );
    case "linkedin":
      return (
        <svg {...strokeCommon}>
          <rect width="18" height="18" x="3" y="3" rx="3" />
          <path d="M8 11v5M8 8v.01M12 16v-5M16 16v-3a2 2 0 0 0-4 0" />
        </svg>
      );
    case "website":
      return (
        <svg {...strokeCommon}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3a14 14 0 0 1 3.6 9 14 14 0 0 1-3.6 9 14 14 0 0 1-3.6-9A14 14 0 0 1 12 3z" />
        </svg>
      );
  }
}
