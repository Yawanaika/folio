"use client";

import { useEffect, useId, useRef, useState } from "react";
import { copyTextToClipboard } from "@/lib/clipboard";

type CardTheme = "paper" | "ink" | "vermilion";

const CARD_THEMES: Record<
  CardTheme,
  {
    label: string;
    bg: string;
    cardBg: string;
    ink: string;
    muted: string;
    accent: string;
    border: string;
  }
> = {
  paper: {
    label: "宣纸暖白",
    bg: "#f2ede3",
    cardBg: "#faf7f2",
    ink: "#1e1c19",
    muted: "#746d63",
    accent: "#b8432e",
    border: "#ddd4c5",
  },
  ink: {
    label: "松烟墨黑",
    bg: "#151412",
    cardBg: "#1e1c19",
    ink: "#f4efe6",
    muted: "#a59d92",
    accent: "#e06c55",
    border: "#34302b",
  },
  vermilion: {
    label: "朱砂印章",
    bg: "#261714",
    cardBg: "#fdf9f3",
    ink: "#231a17",
    muted: "#7d6860",
    accent: "#b8432e",
    border: "#d9b5ac",
  },
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const paragraphs = text.replace(/\r\n/g, "\n").split("\n");
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      if (lines.length > 0 && lines.length < maxLines) lines.push("");
      continue;
    }
    let current = "";
    for (const ch of para) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current.length > 0) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) break;
      } else {
        current = test;
      }
    }
    if (lines.length >= maxLines) break;
    if (current) lines.push(current);
    if (lines.length >= maxLines) break;
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  return lines;
}

function drawQuoteCard(
  canvas: HTMLCanvasElement,
  params: {
    quote: string;
    title: string;
    url: string;
    theme: CardTheme;
  },
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = 1080;
  const H = 680;
  canvas.width = W;
  canvas.height = H;

  const t = CARD_THEMES[params.theme];

  // Outer backdrop
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);

  // Editorial card sheet
  const pad = 48;
  ctx.fillStyle = t.cardBg;
  ctx.strokeStyle = t.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pad, pad, W - pad * 2, H - pad * 2, 16);
  ctx.fill();
  ctx.stroke();

  // Top accent rule & quote glyph
  ctx.fillStyle = t.accent;
  ctx.fillRect(pad + 52, pad + 50, 44, 4);

  ctx.font = '700 54px Georgia, "Songti SC", serif';
  ctx.fillStyle = t.accent;
  ctx.globalAlpha = 0.28;
  ctx.fillText("“", pad + 48, pad + 122);
  ctx.globalAlpha = 1;

  // Quote body
  ctx.fillStyle = t.ink;
  ctx.font = '500 32px "Noto Serif SC", "Songti SC", Georgia, serif';
  const quoteLines = wrapCanvasText(
    ctx,
    params.quote.trim() || params.title,
    W - (pad + 52) * 2,
    7,
  );
  let y = pad + 148;
  for (const line of quoteLines) {
    ctx.fillText(line, pad + 52, y);
    y += 48;
  }

  // Footer divider
  const footY = H - pad - 92;
  ctx.strokeStyle = t.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad + 52, footY);
  ctx.lineTo(W - pad - 52, footY);
  ctx.stroke();

  // Editorial seal mark on bottom right
  const sealSize = 46;
  const sealX = W - pad - 52 - sealSize;
  const sealY = footY + 22;
  const footerMaxWidth = sealX - (pad + 52) - 20;

  // Article title & URL
  ctx.fillStyle = t.ink;
  ctx.font = '600 22px "Noto Serif SC", "Songti SC", Georgia, serif';
  const titleText =
    params.title.length > 34
      ? `${params.title.slice(0, 34)}…`
      : params.title;
  ctx.fillText(`—— 《${titleText}》`, pad + 52, footY + 38, footerMaxWidth);

  ctx.fillStyle = t.muted;
  ctx.font = '400 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  const displayUrl = params.url.replace(/^https?:\/\//, "").slice(0, 56);
  ctx.fillText(displayUrl, pad + 52, footY + 68, footerMaxWidth);

  ctx.fillStyle = t.accent;
  ctx.beginPath();
  ctx.roundRect(sealX, sealY, sealSize, sealSize, 6);
  ctx.fill();
  ctx.fillStyle = "#faf7f2";
  ctx.font = '700 22px "Songti SC", Georgia, serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("摘", sealX + sealSize / 2, sealY + sealSize / 2 + 1);
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}

export interface QuoteCardDialogProps {
  open: boolean;
  initialQuote: string;
  postTitle: string;
  onClose: () => void;
}

export function QuoteCardDialog({
  open,
  initialQuote,
  postTitle,
  onClose,
}: QuoteCardDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const titleId = useId();
  const [quoteText, setQuoteText] = useState(initialQuote);
  const [theme, setTheme] = useState<CardTheme>("paper");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    const isOutside = (ev: globalThis.PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        ev.clientX < rect.left ||
        ev.clientX > rect.right ||
        ev.clientY < rect.top ||
        ev.clientY > rect.bottom
      );
    };
    let pressed = false;
    const onDown = (ev: globalThis.PointerEvent) => {
      pressed = isOutside(ev);
    };
    const onUp = (ev: globalThis.PointerEvent) => {
      if (pressed && isOutside(ev)) dialog.close();
      pressed = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    drawQuoteCard(canvasRef.current, {
      quote: quoteText,
      title: postTitle,
      url: typeof window !== "undefined" ? window.location.href : "",
      theme,
    });
  }, [open, quoteText, postTitle, theme]);

  function onDownloadPng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `quote-${Date.now()}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function onCopyQuote() {
    const url = typeof window !== "undefined" ? window.location.href : "";
    const text = `「${quoteText.trim() || postTitle}」\n—— 《${postTitle}》 ${url}`;
    void copyTextToClipboard(text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 1600);
    });
  }

  return (
    <dialog
      ref={dialogRef}
      className="quote-card-dialog"
      aria-labelledby={open ? titleId : undefined}
      aria-label={open ? undefined : "生成引用卡片"}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog) dialog.returnValue = "";
        if (open) onClose();
      }}
    >
      {open ? (
        <div className="quote-card-inner">
          <header className="quote-card-head">
            <h2 id={titleId} className="quote-card-title">
              生成阅读引用卡片
            </h2>
            <button
              type="button"
              className="toc-tool-btn"
              onClick={onClose}
              aria-label="关闭引用卡片弹窗"
            >
              关闭
            </button>
          </header>

          <div className="quote-card-canvas-wrap">
            <canvas ref={canvasRef} className="quote-card-canvas" />
          </div>

          <div className="quote-card-controls">
            <label className="quote-card-field">
              <span>摘录文案（可先划选正文再打开，或直接编辑）</span>
              <textarea
                rows={3}
                maxLength={260}
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
                className="quote-card-textarea"
              />
            </label>

            <div className="quote-card-bar">
              <div className="quote-card-themes" role="group" aria-label="卡片配色">
                {(Object.keys(CARD_THEMES) as CardTheme[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`toc-tool-btn${theme === key ? " is-active" : ""}`}
                    aria-pressed={theme === key}
                    onClick={() => setTheme(key)}
                  >
                    {CARD_THEMES[key].label}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="toc-tool-btn"
                  onClick={onCopyQuote}
                >
                  {copied ? "已复制文本" : "复制文字"}
                </button>
                <button
                  type="button"
                  className="newsletter-box-btn"
                  onClick={onDownloadPng}
                >
                  下载 PNG 卡片
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
