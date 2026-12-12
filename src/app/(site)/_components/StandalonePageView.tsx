import { renderMarkdown } from "@/server/markdown";
import type { PostDetailDto } from "@/server/modules/posts";
import { postHref } from "./format";

export async function StandalonePageView({ page }: { page: PostDetailDto }) {
  const linkKinds = new Map(page.outboundLinks.map((l) => [l.slug, l.kind]));
  const html = await renderMarkdown(page.content, (targetSlug) =>
    postHref(linkKinds.get(targetSlug) ?? "post", targetSlug),
  );

  return (
    <article className="sheet-enter standalone-page">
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
    </article>
  );
}
