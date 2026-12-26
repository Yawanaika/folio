import { notFound } from "next/navigation";
import { getPostsService } from "@/server/modules/posts";
import { getSeriesService } from "@/server/modules/series";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { PostEditorClient } from "../PostEditorClient";

export const dynamic = "force-dynamic";

export default async function EditAdminPostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id < 1) {
    notFound();
  }

  const postsService = getPostsService();
  let post;
  try {
    post = postsService.getAdminById(id);
  } catch {
    notFound();
  }

  const draft = postsService.getDraft(id);
  const categories = getTaxonomyService().listCategories();
  const seriesList = getSeriesService().listAdmin();

  return (
    <PostEditorClient
      key={post.id}
      mode="edit"
      initialPost={post}
      initialDraft={draft}
      categories={categories}
      seriesList={seriesList}
    />
  );
}
