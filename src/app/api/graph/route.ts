import { NextResponse } from "next/server";
import { handle } from "@/server/http/handler";
import { getPublicKnowledgeGraphFromDefaultDb } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const { searchParams } = new URL(request.url);
      const slug = searchParams.get("slug")?.trim() || undefined;
      const graph = getPublicKnowledgeGraphFromDefaultDb(slug);
      return NextResponse.json(graph, {
        headers: {
          "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
        },
      });
    },
    { request },
  );
}
