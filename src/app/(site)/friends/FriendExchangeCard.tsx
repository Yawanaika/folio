"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { copyTextToClipboard } from "../_components/clipboard";

export interface FriendExchangeSiteInfo {
  name: string;
  url: string;
  description: string;
  avatar: string;
  rss: string;
  contactEmail: string;
}

type CopyFormat = "text" | "json" | "markdown" | "html";

const FORMAT_OPTIONS: Array<{ key: CopyFormat; label: string }> = [
  { key: "text", label: "纯文本" },
  { key: "json", label: "JSON" },
  { key: "markdown", label: "Markdown" },
  { key: "html", label: "HTML" },
];

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function formatSnippet(site: FriendExchangeSiteInfo, format: CopyFormat): string {
  if (format === "json") {
    const payload: Record<string, string> = {
      name: site.name,
      url: site.url,
      description: site.description,
    };
    if (site.avatar) payload.avatar = site.avatar;
    payload.rss = site.rss;
    return JSON.stringify(payload, null, 2);
  }
  if (format === "markdown") {
    return site.description
      ? `- [${site.name}](${site.url}) — ${site.description}`
      : `- [${site.name}](${site.url})`;
  }
  if (format === "html") {
    return `<a href="${escapeHtmlAttr(site.url)}" target="_blank" rel="noopener noreferrer">${escapeHtmlText(site.name)}</a>`;
  }
  const lines = [
    `站点名称：${site.name}`,
    `站点链接：${site.url}`,
    `站点简介：${site.description}`,
  ];
  if (site.avatar) {
    lines.push(`站点头像：${site.avatar}`);
  }
  lines.push(`RSS 订阅：${site.rss}`);
  return lines.join("\n");
}

function CopyIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function FriendExchangeCard({
  site,
}: {
  site: FriendExchangeSiteInfo;
}) {
  const [format, setFormat] = useState<CopyFormat>("text");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const snippet = useMemo(() => formatSnippet(site, format), [site, format]);

  const fields = useMemo(
    () =>
      [
        { key: "name", label: "名称", value: site.name, mono: false },
        { key: "url", label: "链接", value: site.url, mono: true },
        { key: "description", label: "简介", value: site.description, mono: false },
        ...(site.avatar
          ? [{ key: "avatar", label: "头像", value: site.avatar, mono: true }]
          : []),
        { key: "rss", label: "RSS", value: site.rss, mono: true },
      ].filter((f) => Boolean(f.value)),
    [site],
  );

  async function handleCopy(key: string, text: string) {
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedKey(key);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
      timerRef.current = null;
    }, 1800);
  }

  return (
    <section
      id="site-card"
      className="friend-exchange-section"
      aria-labelledby="friend-exchange-heading"
    >
      <h2 id="friend-exchange-heading" className="section-heading">
        <span>互换友链 · 本站信息</span>
      </h2>

      <div className="friend-exchange-card">
        <div className="friend-exchange-grid">
          {/* Left: Site card preview & per-field copy rows */}
          <div className="friend-exchange-left">
            <div className="friend-exchange-identity">
              <div className="friend-avatar-box">
                {site.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={site.avatar} alt={site.name} loading="lazy" />
                ) : (
                  <span className="friend-monogram">
                    {site.name.slice(0, 1)}
                  </span>
                )}
              </div>
              <div className="friend-body">
                <div className="friend-name-row">
                  <span className="friend-name">{site.name}</span>
                  <span className="friend-host">{hostnameOf(site.url)}</span>
                </div>
                {site.description ? (
                  <p className="friend-desc">{site.description}</p>
                ) : null}
              </div>
            </div>

            <dl className="friend-exchange-fields">
              {fields.map((field) => {
                // const isCopied = copiedKey === `field:${field.key}`;
                return (
                  <div key={field.key} className="friend-exchange-row">
                    <dt className="friend-exchange-label">{field.label}</dt>
                    <dd
                      className={`friend-exchange-value${field.mono ? " mono" : ""}`}
                    >
                      {field.value}
                    </dd>
                    {/*<button*/}
                    {/*  type="button"*/}
                    {/*  className={`friend-copy-btn${isCopied ? " copied" : ""}`}*/}
                    {/*  onClick={() =>*/}
                    {/*    void handleCopy(`field:${field.key}`, field.value)*/}
                    {/*  }*/}
                    {/*  aria-label={`复制${field.label}`}*/}
                    {/*>*/}
                    {/*  {isCopied ? <CheckIcon /> : <CopyIcon />}*/}
                    {/*  <span>{isCopied ? "已复制" : "复制"}</span>*/}
                    {/*</button>*/}
                  </div>
                );
              })}
            </dl>
          </div>

          {/* Right: Multi-format snippet & one-click copy all */}
          <div className="friend-exchange-right">
            <div className="friend-exchange-toolbar">
              <div
                className="friend-format-tabs"
                role="tablist"
                aria-label="友链信息复制格式"
              >
                {FORMAT_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    role="tab"
                    aria-selected={format === opt.key}
                    className={`friend-format-tab${format === opt.key ? " active" : ""}`}
                    onClick={() => setFormat(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`friend-copy-all-btn${copiedKey === "all" ? " copied" : ""}`}
                onClick={() => void handleCopy("all", snippet)}
              >
                {copiedKey === "all" ? <CheckIcon /> : <CopyIcon />}
                <span>{copiedKey === "all" ? "已复制全部" : "一键复制"}</span>
              </button>
            </div>

            <pre className="friend-exchange-code">
              <code>{snippet}</code>
            </pre>
          </div>
        </div>

        <div className="friend-exchange-footer">
          <span>
            欢迎独立站点交换友链，可前往{" "}
            <Link href="/guestbook" className="friend-exchange-link">
              <span>留言板</span>
              <span className="friend-exchange-link-arrow" aria-hidden="true">
                →
              </span>
            </Link>{" "}
            留言
            {site.contactEmail ? (
              <>
                ，或来信至{" "}
                <a
                  href={`mailto:${site.contactEmail}`}
                  className="friend-exchange-mail"
                >
                  {site.contactEmail}
                </a>
              </>
            ) : (
              "。"
            )}
          </span>
          {site.contactEmail ? (
            <button
              type="button"
              className={`friend-copy-btn${copiedKey === "email" ? " copied" : ""}`}
              onClick={() => void handleCopy("email", site.contactEmail)}
            >
              {copiedKey === "email" ? <CheckIcon /> : <CopyIcon />}
              <span>{copiedKey === "email" ? "已复制邮箱" : "复制邮箱"}</span>
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
