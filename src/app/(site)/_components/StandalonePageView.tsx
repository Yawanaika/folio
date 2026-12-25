import { renderMarkdownCached } from "@/server/markdown";
import type { PostDetailDto } from "@/server/modules/posts";
import { ProseBlurEnhancer } from "./ProseBlurEnhancer";
import { postHref } from "./format";

export async function StandalonePageView({ page }: { page: PostDetailDto }) {
  const linkKinds = new Map(page.outboundLinks.map((l) => [l.slug, l.kind]));
  const linkKey = page.outboundLinks
    .map((l) => `${l.slug}:${l.kind}`)
    .join(",");
  const html = await renderMarkdownCached(
    `page:${page.id}:${page.updatedAt}:${linkKey}`,
    page.content,
    (targetSlug) => postHref(linkKinds.get(targetSlug) ?? "post", targetSlug),
  );
  const pageContainerId = `folio-page-${page.id}`;

  return (
    <article id={pageContainerId} className="sheet-enter standalone-page">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">COLOPHON</span>
          <span className="page-kicker-sep">/</span>
          <span>PAGE</span>
        </div>
        <h1 className="page-title">{page.title}</h1>
        {page.summary ? <p className="page-desc">{page.summary}</p> : null}
      </header>
      <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
      <ProseBlurEnhancer containerId={pageContainerId} />
    </article>
  );
}
