import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { normalizeRouteSlugParam } from "@/lib/route-slug";
import { getServerContentAccessContext } from "@/server/auth/content-unlock";
import { getAlbumsService } from "@/server/modules/albums";
import { buildPageMetadata } from "@/server/modules/settings";
import { ContentLockGate } from "../../_components/ContentLockGate";
import { PhotoGalleryClient } from "../PhotoGalleryClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  const detail = getAlbumsService().getPublicAlbumBySlug(slug);
  if (!detail) {
    return buildPageMetadata({
      title: "未找到相册",
      path: `/photos/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }
  const { album } = detail;
  const isRestricted = album.visibility && album.visibility !== "public";
  return buildPageMetadata({
    title: `${album.title} · 摄影集`,
    ogTitle: album.title,
    description: isRestricted
      ? "此本影集已设置访问权限"
      : album.description || `收录 ${album.photoCount} 张影像作品`,
    path: `/photos/${encodeURIComponent(album.slug)}`,
    image: isRestricted ? undefined : album.cover,
    imageAlt: album.title,
    robots: isRestricted ? { index: false, follow: false } : undefined,
  });
}

export default async function AlbumStandalonePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  const accessCtx = await getServerContentAccessContext();
  const detail = getAlbumsService().getPublicAlbumBySlug(slug, accessCtx);
  if (!detail) notFound();

  const { album, photos, locked } = detail;

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker">
          <Link href="/photos" className="section-more">
            ← 返回照片墙
          </Link>
          <span className="page-kicker-sep">/</span>
          <span>ALBUM</span>
        </div>
        <h1 className="page-title">{album.title}</h1>
        {!locked ? (
          <p className="page-desc">
            {album.description || `共收录 ${photos.length} 张影像作品。`}
          </p>
        ) : null}
      </header>

      {locked ? (
        <ContentLockGate
          key={album.id}
          targetType="album"
          targetId={album.id}
          visibility={album.visibility ?? "password"}
          hint={album.accessHint}
        />
      ) : (
        <PhotoGalleryClient
          key={album.slug}
          albums={[]}
          photos={photos}
          initialAlbumSlug=""
        />
      )}
    </div>
  );
}
