"use client";

import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "2rem",
          fontFamily:
            'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          background: "#faf8f5",
          color: "#1f1d1a",
        }}
      >
        <main style={{ maxWidth: 480, textAlign: "center" }}>
          <p
            style={{
              fontSize: "0.75rem",
              letterSpacing: "0.18em",
              textTransform: "uppercase",
              color: "#8b3a2b",
              marginBottom: "0.75rem",
            }}
          >
            SYSTEM ERROR
          </p>
          <h1 style={{ fontSize: "1.5rem", margin: "0 0 0.75rem" }}>
            页面暂时出了点问题
          </h1>
          <p style={{ color: "#5c564e", lineHeight: 1.7, margin: "0 0 1.5rem" }}>
            发生意外错误，请尝试刷新页面或返回首页。
            {error.digest ? `（参考编号：${error.digest}）` : ""}
          </p>
          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                padding: "0.55rem 1.1rem",
                borderRadius: 6,
                border: "1px solid #1f1d1a",
                background: "#1f1d1a",
                color: "#faf8f5",
                cursor: "pointer",
                fontSize: "0.875rem",
              }}
            >
              重试加载
            </button>
            <Link
              href="/"
              style={{
                padding: "0.55rem 1.1rem",
                borderRadius: 6,
                border: "1px solid #d4cdc2",
                background: "transparent",
                color: "#1f1d1a",
                textDecoration: "none",
                fontSize: "0.875rem",
              }}
            >
              返回首页
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
