"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function SiteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[folio:site-error]", error);
  }, [error]);

  return (
    <section className="sheet-enter standalone-page" role="alert">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">500</span>
          <span className="page-kicker-sep">/</span>
          <span>SOMETHING WENT WRONG</span>
        </div>
        <h1 className="page-title">页面加载失败</h1>
        <p className="page-desc">
          服务暂时遇到了一点意外状况，你可以重试当前页面或返回书房首页。
          {error.digest ? `（错误摘要：${error.digest}）` : ""}
        </p>
      </header>
      <div className="prose" style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={reset}
          className="filter-tab filter-tab-btn active"
          style={{ cursor: "pointer" }}
        >
          重试加载
        </button>
        <Link href="/" className="filter-tab">
          返回首页
        </Link>
        <Link href="/search" className="filter-tab">
          全站搜索
        </Link>
      </div>
    </section>
  );
}
