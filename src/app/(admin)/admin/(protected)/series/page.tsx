import { getSeriesService } from "@/server/modules/series";
import { SeriesAdminClient } from "./SeriesAdminClient";

export const dynamic = "force-dynamic";

export default function AdminSeriesPage() {
  const initialItems = getSeriesService().listAdmin();
  return <SeriesAdminClient initialItems={initialItems} />;
}
