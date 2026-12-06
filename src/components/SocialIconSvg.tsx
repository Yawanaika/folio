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
  size = 16,
}: {
  platform: HeroSocialPlatform;
  size?: number;
}) {
  const fillCommon = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "currentColor",
    "aria-hidden": true as const,
    style: { flexShrink: 0, display: "block" },
  };

  const strokeCommon = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    style: { flexShrink: 0, display: "block" },
  };

  switch (platform) {
    case "x":
      return (
        <svg {...fillCommon}>
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
    case "telegram":
      return (
        <svg {...fillCommon}>
          <path d="M20.665 3.717 2.935 10.554c-1.21.486-1.203 1.161-.222 1.462l4.552 1.42 10.532-6.645c.498-.303.953-.14.579.192l-8.533 7.701-.312 4.666c.458 0 .66-.21.916-.458l2.2-2.138 4.577 3.382c.844.465 1.45.226 1.66-.782l3.005-14.162c.309-1.236-.472-1.796-1.254-1.475z" />
        </svg>
      );
    case "wechat":
      return (
        <svg {...fillCommon}>
          <path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z" />
        </svg>
      );
    case "github":
      return (
        <svg {...fillCommon}>
          <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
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
        <svg {...strokeCommon} strokeWidth={2.1}>
          <path d="M4 11a9 9 0 0 1 9 9" />
          <path d="M4 4a16 16 0 0 1 16 16" />
          <circle cx="5" cy="19" r="1.6" fill="currentColor" stroke="none" />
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
          <circle cx="9.2" cy="14.5" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "jike":
      return (
        <svg {...strokeCommon} strokeWidth={2.2}>
          <path d="M15 4v11.5a4.5 4.5 0 0 1-9 0" />
          <circle cx="15" cy="4" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "youtube":
      return (
        <svg {...fillCommon}>
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
        </svg>
      );
    case "linkedin":
      return (
        <svg {...fillCommon}>
          <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
        </svg>
      );
    case "website":
      return (
        <svg {...strokeCommon}>
          <circle cx="12" cy="12" r="9.5" />
          <path d="M2.5 12h19" />
          <path d="M12 2.5a14.5 14.5 0 0 1 3.8 9.5 14.5 14.5 0 0 1-3.8 9.5 14.5 14.5 0 0 1-3.8-9.5A14.5 14.5 0 0 1 12 2.5z" />
        </svg>
      );
  }
}
