import { getCommentsService } from "@/server/modules/comments";
import { CommentsAdminClient } from "./CommentsAdminClient";

export const dynamic = "force-dynamic";

export default function AdminCommentsPage() {
  const initialData = getCommentsService().listAdmin({ limit: 150 });
  return <CommentsAdminClient initialData={initialData} />;
}
