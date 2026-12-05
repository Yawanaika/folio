import { getAlbumsService } from "@/server/modules/albums";
import { AlbumsClient } from "./AlbumsClient";

export const dynamic = "force-dynamic";

export default function AdminAlbumsPage() {
  const initialAlbums = getAlbumsService().listAdminAlbums();
  return <AlbumsClient initialAlbums={initialAlbums} />;
}
