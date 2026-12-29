import type { PostKind } from "@/server/db/schema";
import { getSeriesService } from "@/server/modules/series";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { PostEditorClient } from "../PostEditorClient";

export const dynamic = "force-dynamic";

export default async function NewAdminPostPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; slug?: string; title?: string }>;
}) {
  const sp = await searchParams;
  const categories = getTaxonomyService().listCategories();
  const seriesList = getSeriesService().listAdmin();
  const initialKind: PostKind | undefined =
    sp.kind === "post" || sp.kind === "note" || sp.kind === "page"
      ? sp.kind
      : undefined;
  const initialSlug = sp.slug?.trim().slice(0, 160) || undefined;
  const initialTitle = sp.title?.trim().slice(0, 200) || undefined;

  return (
    <PostEditorClient
      key={`${initialKind ?? ""}:${initialSlug ?? ""}:${initialTitle ?? ""}`}
      mode="create"
      categories={categories}
      seriesList={seriesList}
      initialDefaults={
        initialKind || initialSlug || initialTitle
          ? { kind: initialKind, slug: initialSlug, title: initialTitle }
          : undefined
      }
    />
  );
}
