import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getAlbumsService } from "@/server/modules/albums";
import { getMemosService } from "@/server/modules/memos";
import { getPostsService } from "@/server/modules/posts";
import { getProjectsService } from "@/server/modules/projects";

export const dynamic = "force-dynamic";

interface WanderDestination {
  href: string;
  title: string;
  kind: "post" | "note" | "memo" | "photo" | "project";
  label: string;
}

function normalizePath(raw: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return "";
  return trimmed.replace(/\/+$/, "") || "/";
}

export async function GET(request: Request) {
  return handle(
    async () => {
      enforceRateLimit(request, rateLimits.search);
      const url = new URL(request.url);
      const exclude = normalizePath(url.searchParams.get("exclude"));

      const pool: WanderDestination[] = [];

      const posts = getPostsService().listPublicWanderPool();
      for (const item of posts) {
        const href =
          item.kind === "note"
            ? `/notes/${encodeURIComponent(item.slug)}`
            : `/posts/${encodeURIComponent(item.slug)}`;
        pool.push({
          href,
          title: item.title,
          kind: item.kind,
          label: item.kind === "note" ? "笔记" : "文章",
        });
      }

      const memoTotal = getMemosService().listPublic({ page: 1, size: 1 }).total;
      if (memoTotal > 0) {
        pool.push({
          href: "/memos",
          title: "日常动态切片",
          kind: "memo",
          label: "动态",
        });
      }

      const photoCount = getAlbumsService().listPublicPhotos().length;
      if (photoCount > 0) {
        pool.push({
          href: "/photos",
          title: "照片墙光影",
          kind: "photo",
          label: "照片",
        });
      }

      const projectCount = getProjectsService().listPublic().length;
      if (projectCount > 0) {
        pool.push({
          href: "/projects",
          title: "项目作品集",
          kind: "project",
          label: "项目",
        });
      }

      if (pool.length === 0) {
        return Response.json(
          {
            href: "/posts",
            title: "全部文章",
            kind: "post",
            label: "书房",
          },
          { headers: { "cache-control": "no-store" } },
        );
      }

      const filtered = exclude
        ? pool.filter((item) => normalizePath(item.href) !== exclude)
        : pool;
      const candidates = filtered.length > 0 ? filtered : pool;
      const picked = candidates[Math.floor(Math.random() * candidates.length)]!;

      return Response.json(picked, {
        headers: { "cache-control": "no-store" },
      });
    },
    { request },
  );
}
