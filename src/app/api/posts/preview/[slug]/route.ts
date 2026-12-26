import { NextResponse } from "next/server";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import {
  getPublicPostPreviewFromDefaultDb,
  postSlugSchema,
} from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return handle(
    async () => {
      const { slug } = await context.params;
      const parsed = postSlugSchema.safeParse(slug);
      if (!parsed.success) {
        throw errors.notFound("未找到目标文章");
      }
      const preview = getPublicPostPreviewFromDefaultDb(parsed.data);
      if (!preview) {
        throw errors.notFound("未找到目标文章");
      }
      return NextResponse.json(preview, {
        headers: {
          "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
        },
      });
    },
    { request },
  );
}
