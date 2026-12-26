import { NextResponse } from "next/server";
import { getRedirectsService } from "@/server/modules/redirects";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string[] }> },
) {
  const { slug } = await context.params;
  const fullPath = `/go/${slug.join("/")}`;
  const service = getRedirectsService();
  const matched = service.resolve(fullPath);
  if (!matched) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "短链不存在或已停用" } },
      { status: 404 },
    );
  }
  service.recordHit(matched.id);
  const destination = matched.targetUrl.startsWith("/")
    ? new URL(matched.targetUrl, request.url)
    : matched.targetUrl;
  return NextResponse.redirect(destination, matched.statusCode);
}
