import { getSeriesService } from "@/server/modules/series";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { PostEditorClient } from "../PostEditorClient";

export const dynamic = "force-dynamic";

export default function NewAdminPostPage() {
  const categories = getTaxonomyService().listCategories();
  const seriesList = getSeriesService().listAdmin();
  return (
    <PostEditorClient
      mode="create"
      categories={categories}
      seriesList={seriesList}
    />
  );
}
