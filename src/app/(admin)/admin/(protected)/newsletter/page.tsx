import { getNewsletterService } from "@/server/modules/newsletter";
import { getPostsService } from "@/server/modules/posts";
import { NewsletterAdminClient } from "./NewsletterAdminClient";

export const dynamic = "force-dynamic";

export default function AdminNewsletterPage() {
  const overview = getNewsletterService().getAdminOverview();
  const recentPosts = getPostsService()
    .listPublic({ page: 1, size: 30 })
    .items.filter((p) => (p.visibility ?? "public") === "public")
    .map((p) => ({ id: p.id, title: p.title, slug: p.slug, kind: p.kind }));

  return (
    <NewsletterAdminClient
      initialOverview={overview}
      recentPosts={recentPosts}
    />
  );
}
