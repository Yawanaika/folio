import { NextResponse, type NextRequest } from "next/server";
import { getRedirectsService } from "@/server/modules/redirects";

/**
 * Next.js 16 Node.js Proxy: intercepts configured 301/302 redirects and /go/*
 * shortlinks with O(1) in-memory DbRuntimeCache lookup (<0.01ms).
 */
export function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return NextResponse.next();
  }
  const pathname = request.nextUrl.pathname;
  if (
    pathname === "/" ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/m/")
  ) {
    return NextResponse.next();
  }

  try {
    const service = getRedirectsService();
    const matched = service.resolve(pathname);
    if (matched) {
      service.recordHit(matched.id);
      const destination = matched.targetUrl.startsWith("/")
        ? new URL(matched.targetUrl, request.url)
        : matched.targetUrl;
      return NextResponse.redirect(destination, matched.statusCode);
    }
  } catch {
    // Fail open if database is temporarily unavailable during startup/build
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|rss.xml|feed.json|llms.txt|manifest.webmanifest|m/).*)",
  ],
};
