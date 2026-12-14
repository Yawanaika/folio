import { getAnimeService } from "@/server/modules/anime";
import { AnimeAdminClient } from "./AnimeAdminClient";

export const dynamic = "force-dynamic";

export default function AdminAnimePage() {
  const initialOverview = getAnimeService().getAdminOverview();
  return <AnimeAdminClient initialOverview={initialOverview} />;
}
