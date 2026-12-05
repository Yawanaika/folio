import { getTaxonomyService } from "@/server/modules/taxonomy";
import { PostEditorClient } from "../PostEditorClient";

export const dynamic = "force-dynamic";

export default function NewAdminPostPage() {
  const categories = getTaxonomyService().listCategories();
  return <PostEditorClient mode="create" categories={categories} />;
}
