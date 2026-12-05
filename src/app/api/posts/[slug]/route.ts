import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { renderMarkdownWithToc } from "@/server/markdown";
import { getPostsService } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return handle(
    async () => {
      const { slug } = await context.params;
      const post = getPostsService().getPublicBySlug(slug);
      if (!post) throw errors.notFound("文章不存在");

      const linkKindMap = new Map(
        post.outboundLinks.map((item) => [item.slug, item.kind]),
      );
      const rendered = await renderMarkdownWithToc(post.content, (targetSlug) => {
        const targetKind = linkKindMap.get(targetSlug);
        return targetKind === "note"
          ? `/notes/${targetSlug}`
          : `/posts/${targetSlug}`;
      });

      return {
        ...post,
        html: rendered.html,
        toc: rendered.toc,
      };
    },
    { request },
  );
}
