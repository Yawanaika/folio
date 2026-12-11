import { getGamesService } from "@/server/modules/games";
import { GamesAdminClient } from "./GamesAdminClient";

export const dynamic = "force-dynamic";

export default function AdminGamesPage() {
  const initialOverview = getGamesService().getAdminOverview();
  return <GamesAdminClient initialOverview={initialOverview} />;
}
