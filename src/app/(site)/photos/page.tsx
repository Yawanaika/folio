import type { Metadata } from "next";
import { getAlbumsService } from "@/server/modules/albums";
import { PhotoGalleryClient } from "./PhotoGalleryClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "照片墙",
  description: "纸感摄影画册与日常光影记录",
};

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
        <h1 className="page-title">照片墙</h1>
        <p className="page-desc">
          散落在日常里的光影与旅途切片，共收录 {albums.length} 本影集、
          {photos.length} 张作品。
        </p>
      </header>
      <PhotoGalleryClient
        albums={albums}
        photos={photos}
        initialAlbumSlug={sp.album?.trim() || ""}
      />
    </div>
  );
}
