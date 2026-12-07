import { getBookmarksService } from "@/server/modules/bookmarks";
import { BookmarksAdminClient } from "./BookmarksAdminClient";

export const dynamic = "force-dynamic";

export default function AdminBookmarksPage() {
  const initialItems = getBookmarksService().listAdmin();
  return <BookmarksAdminClient initialItems={initialItems} />;
}
