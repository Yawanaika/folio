import { getMusicService } from "@/server/modules/music";
import { MusicAdminClient } from "./MusicAdminClient";

export const dynamic = "force-dynamic";

export default function AdminMusicPage() {
  const service = getMusicService();
  return (
    <MusicAdminClient
      initialPlaylists={service.listAdminPlaylists()}
      initialTracks={service.listAdminTracks()}
      initialNetease={service.getNeteaseAdminSettings()}
    />
  );
}
