import { notFound } from "next/navigation";
import { getAlbumsService } from "@/server/modules/albums";
import { AlbumDetailClient } from "./AlbumDetailClient";

export const dynamic = "force-dynamic";

export default async function AdminAlbumDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();

  let data;
  try {
    data = getAlbumsService().getAdminAlbumById(id);
  } catch {
    notFound();
  }

  return (
    <AlbumDetailClient
      key={data.album.id}
      initialAlbum={data.album}
      initialPhotos={data.photos}
    />
  );
}
