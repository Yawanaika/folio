import Link from "next/link";

export function PostsPageHeader({
  activeView,
  description,
}: {
  activeView: "list" | "archive";
  description: string;
}) {
  return (
    <header className="page-head">
      <div className="page-kicker" aria-hidden="true">
        <span className="page-kicker-num">01</span>
        <span className="page-kicker-sep">/</span>
        <span>{activeView === "archive" ? "YEARBOOK ARCHIVE" : "ESSAYS & NOTES"}</span>
      </div>
      <div className="page-head-row">
        <h1 className="page-title">文章</h1>
        <nav className="page-view-switch" aria-label="文章视图切换">
          <Link
            href="/posts"
            className={`page-view-tab${activeView === "list" ? " active" : ""}`}
            aria-current={activeView === "list" ? "page" : undefined}
          >
            文章列表
          </Link>
          <Link
            href="/archive"
            className={`page-view-tab${activeView === "archive" ? " active" : ""}`}
            aria-current={activeView === "archive" ? "page" : undefined}
          >
            时间归档
          </Link>
        </nav>
      </div>
      <p className="page-desc">{description}</p>
    </header>
  );
}
