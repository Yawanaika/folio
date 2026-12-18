import type { Metadata } from "next";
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
      return buildPageMetadata({
        title: `${album.title} · 照片墙`,
        ogTitle: album.title,
        description: album.description || "纸感摄影画册与日常光影记录",
        path: `/photos?album=${encodeURIComponent(album.slug)}`,
        image: album.cover,
        imageAlt: album.title,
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
  const albums = service.listPublicAlbums();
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
