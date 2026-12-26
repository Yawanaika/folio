import { getDb } from "@/server/db/client";
import {
  createCommentMailerStore,
  getCommentsService,
} from "@/server/modules/comments";
import { CommentsAdminClient } from "./CommentsAdminClient";

export const dynamic = "force-dynamic";

export default async function AdminCommentsPage({
  searchParams,
}: {
  searchParams: Promise<{ panel?: string }>;
}) {
  const sp = await searchParams;
  const initialData = getCommentsService().listAdmin({ limit: 150 });
  const initialNotificationConfig = createCommentMailerStore(getDb()).getView();
  return (
    <CommentsAdminClient
      initialData={initialData}
      initialNotificationConfig={initialNotificationConfig}
      initialOpenAdvanced={sp.panel === "mail"}
    />
  );
}
