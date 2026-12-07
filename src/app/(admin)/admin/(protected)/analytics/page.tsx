import { getReactionsService } from "@/server/modules/reactions";
import { AnalyticsAdminClient } from "./AnalyticsAdminClient";

export const dynamic = "force-dynamic";

export default function AdminAnalyticsPage() {
  const initialSummary = getReactionsService().getAnalyticsSummary(14);
  return <AnalyticsAdminClient initialSummary={initialSummary} />;
}
