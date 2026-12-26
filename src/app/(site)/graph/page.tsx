import type { Metadata } from "next";
import { getPublicKnowledgeGraphFromDefaultDb } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import { KnowledgeGraph } from "../_components/KnowledgeGraph";
import { PostsPageHeader } from "../_components/PostsPageHeader";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "知识图谱",
    description: "数字花园双向链接与文章脉络可视化",
    path: "/graph",
  });
}

export default function KnowledgeGraphPage() {
  const graph = getPublicKnowledgeGraphFromDefaultDb();

  return (
    <div className="sheet-enter">
      <PostsPageHeader
        activeView="graph"
        description={`通过 [[双向链接]] 自动织成的思绪地图，共收录 ${graph.nodes.length} 篇公开节点与 ${graph.edges.length} 条关联。`}
      />
      <KnowledgeGraph data={graph} mode="global" />
    </div>
  );
}
