"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[folio:admin-error]", error);
  }, [error]);

  return (
    <div className="admin-card" role="alert" style={{ maxWidth: 560, margin: "2rem auto" }}>
      <h1 className="admin-title" style={{ marginBottom: "0.5rem" }}>
        后台视图加载异常
      </h1>
      <p className="admin-subtitle" style={{ marginBottom: "1.25rem" }}>
        渲染此管理页面时发生错误，不会影响已保存的数据。
        {error.digest ? `（参考编号：${error.digest}）` : ""}
      </p>
      <div className="admin-actions">
        <button type="button" className="admin-btn admin-btn-primary" onClick={reset}>
          重新加载
        </button>
        <Link href="/admin" className="admin-btn">
          返回仪表盘
        </Link>
      </div>
    </div>
  );
}
