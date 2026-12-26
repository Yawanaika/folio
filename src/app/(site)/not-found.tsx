import Link from "next/link";
import { NotFoundBeacon } from "./_components/NotFoundBeacon";

export default function SiteNotFound() {
  return (
    <section className="sheet-enter standalone-page">
      <NotFoundBeacon />
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">404</span>
          <span className="page-kicker-sep">/</span>
          <span>NOT FOUND</span>
        </div>
        <h1 className="page-title">页面不存在</h1>
        <p className="page-desc">
          你访问的路径可能已更名、撤回或从未存在。
        </p>
      </header>
      <div className="prose">
        <p>
          <Link href="/">返回首页</Link> 或前往{" "}
          <Link href="/search">全站搜索</Link> 查找感兴趣的内容。
        </p>
      </div>
    </section>
  );
}
