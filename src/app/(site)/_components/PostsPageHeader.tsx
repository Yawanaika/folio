import Link from "next/link";

export function PostsPageHeader({
  activeView,
  description,
}: {
  activeView: "list" | "archive" | "series" | "graph";
  description: string;
}) {
  const kickerMap = {
    list: "ESSAYS & NOTES",
    archive: "YEARBOOK ARCHIVE",
    series: "CURATED SERIES",
    graph: "KNOWLEDGE GRAPH",
  } as const;

  return (
    <header className="page-head">
      <div className="page-kicker" aria-hidden="true">
        <span className="page-kicker-num">01</span>
        <span className="page-kicker-sep">/</span>
        <span>{kickerMap[activeView]}</span>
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
            href="/series"
            className={`page-view-tab${activeView === "series" ? " active" : ""}`}
            aria-current={activeView === "series" ? "page" : undefined}
          >
            专栏连载
          </Link>
          <Link
            href="/archive"
            className={`page-view-tab${activeView === "archive" ? " active" : ""}`}
            aria-current={activeView === "archive" ? "page" : undefined}
          >
            时间归档
          </Link>
          <Link
            href="/graph"
            className={`page-view-tab${activeView === "graph" ? " active" : ""}`}
            aria-current={activeView === "graph" ? "page" : undefined}
          >
            知识图谱
          </Link>
        </nav>
      </div>
      <p className="page-desc">{description}</p>
    </header>
  );
}
