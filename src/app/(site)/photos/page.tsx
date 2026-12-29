import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerContentAccessContext } from "@/server/auth/content-unlock";
import { getAlbumsService } from "@/server/modules/albums";
import { buildPageMetadata } from "@/server/modules/settings";
import { PhotoGalleryClient } from "./PhotoGalleryClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ album?: string }>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const albumSlug = sp.album?.trim();
  if (albumSlug) {
    const album = getAlbumsService()
      .listPublicAlbums()
      .find((item) => item.slug === albumSlug);
    if (album) {
      const isRestricted = album.visibility && album.visibility !== "public";
      return buildPageMetadata({
        title: `${album.title} · 照片墙`,
        ogTitle: album.title,
        description: isRestricted
          ? "此本影集已设置访问权限"
          : album.description || "纸感摄影画册与日常光影记录",
        path: `/photos?album=${encodeURIComponent(album.slug)}`,
        image: isRestricted ? undefined : album.cover,
        imageAlt: album.title,
        robots: isRestricted ? { index: false, follow: false } : undefined,
      });
    }
  }
  return buildPageMetadata({
    title: "照片墙",
    description: "纸感摄影画册与日常光影记录",
    path: "/photos",
  });
}

export default async function PhotosPage({
  searchParams,
}: {
  searchParams: Promise<{ album?: string }>;
}) {
  const sp = await searchParams;
  const service = getAlbumsService();
  const accessCtx = await getServerContentAccessContext();
  const albums = service.listPublicAlbums(accessCtx);
  const initialAlbumSlug = sp.album?.trim() || "";
  if (initialAlbumSlug) {
    const matched = albums.find((a) => a.slug === initialAlbumSlug);
    if (matched && matched.visibility && matched.visibility !== "public") {
      redirect(`/photos/${encodeURIComponent(matched.slug)}`);
    }
  }
  const photos = service.listPublicPhotos();

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">03</span>
          <span className="page-kicker-sep">/</span>
          <span>CONTACT SHEET</span>
        </div>
        <h1 className="page-title">照片墙</h1>
        <p className="page-desc">
          散落在日常里的光影与旅途切片，共收录 {albums.length} 本影集、
          {photos.length} 张作品。
        </p>
      </header>
      <PhotoGalleryClient
        key={sp.album?.trim() || ""}
        albums={albums}
        photos={photos}
        initialAlbumSlug={sp.album?.trim() || ""}
      />
    </div>
  );
}
