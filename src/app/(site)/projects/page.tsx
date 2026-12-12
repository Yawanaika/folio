import type { Metadata } from "next";
import { getProjectsService } from "@/server/modules/projects";
import { buildPageMetadata } from "@/server/modules/settings";
import { ProjectsShowcaseClient } from "./ProjectsShowcaseClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "项目",
    description: "个人作品、开源项目与工具实验目录",
    path: "/projects",
  });
}

export default function ProjectsPage() {
  const items = getProjectsService().listPublic();

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">05</span>
          <span className="page-kicker-sep">/</span>
          <span>MONOGRAPHS</span>
        </div>
        <h1 className="page-title">项目展示</h1>
        <p className="page-desc">
          亲手打磨的工具、开源作品与阶段性实验，共陈列 {items.length} 件项目。
        </p>
      </header>

      <ProjectsShowcaseClient items={items} />
    </div>
  );
}
