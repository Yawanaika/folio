import { getPostsService } from "@/server/modules/posts";
import { PostsTableClient } from "./PostsTableClient";

export const dynamic = "force-dynamic";

export default function AdminPostsPage() {
  const initialData = getPostsService().listAdmin({ page: 1, size: 20 });
  return <PostsTableClient initialData={initialData} />;
}
