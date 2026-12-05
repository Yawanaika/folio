import { getFriendsService } from "@/server/modules/friends";
import { FriendsAdminClient } from "./FriendsAdminClient";

export const dynamic = "force-dynamic";

export default function AdminFriendsPage() {
  const initialItems = getFriendsService().listAdmin();
  return <FriendsAdminClient initialItems={initialItems} />;
}
