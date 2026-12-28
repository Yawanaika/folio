import { getPostsService } from "@/server/modules/posts";
import { getSeriesService } from "@/server/modules/series";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { PostsTableClient } from "./PostsTableClient";

export const dynamic = "force-dynamic";

export default function AdminPostsPage() {
  const initialData = getPostsService().listAdmin({ page: 1, size: 20 });
  const categories = getTaxonomyService().listCategories();
  const seriesList = getSeriesService().listAdmin();
  return (
    <PostsTableClient
      initialData={initialData}
      categories={categories}
      seriesList={seriesList}
    />
  );
}
