import type { Metadata } from "next";
import {
  getServerContentAccessContext,
  hasContentAccess,
} from "@/server/auth/content-unlock";
import { getDb } from "@/server/db/client";
import { getRequestPublicPostBySlug } from "@/server/loaders";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import { getPostsService } from "@/server/modules/posts";
import {
  buildPageMetadata,
  extractPlainExcerpt,
  loadSafePublicSettings,
} from "@/server/modules/settings";
import { ContentLockGate } from "../_components/ContentLockGate";
import { StandalonePageView } from "../_components/StandalonePageView";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const aboutPost = getRequestPublicPostBySlug("about");
  if (aboutPost && aboutPost.kind === "page") {
    const isRestricted =
      Boolean(aboutPost.visibility) && aboutPost.visibility !== "public";
    const db = getDb();
    const safeDescription = isRestricted
      ? "此页面已设置访问权限"
      : redactBlurredUrlsInText(aboutPost.summary, db) ||
        extractPlainExcerpt(redactBlurredUrlsInText(aboutPost.content, db)) ||
        undefined;
    return buildPageMetadata({
      title: aboutPost.title || "关于",
      description: safeDescription,
      path: "/about",
      image: isRestricted ? undefined : aboutPost.cover,
      imageAlt: aboutPost.title || "关于",
      robots: isRestricted ? { index: false, follow: false } : undefined,
    });
  }
  return buildPageMetadata({
    title: "关于",
    path: "/about",
  });
}

export default async function AboutPage() {
  const settings = loadSafePublicSettings();
  const aboutPost = getRequestPublicPostBySlug("about");

  if (aboutPost && aboutPost.kind === "page") {
    const accessMeta = getPostsService().getAccessMetaById(aboutPost.id);
    const accessCtx = await getServerContentAccessContext();
    const allowed = hasContentAccess({
      targetType: "post",
      id: aboutPost.id,
      visibility: accessMeta?.visibility ?? aboutPost.visibility,
      accessPasswordHash: accessMeta?.accessPasswordHash,
      context: accessCtx,
    });

    if (!allowed) {
      return (
        <section className="sheet-enter standalone-page">
          <header className="page-head">
            <h1 className="page-title">{aboutPost.title || "关于"}</h1>
          </header>
          <ContentLockGate
            key={aboutPost.id}
            targetType="post"
            targetId={aboutPost.id}
            visibility={accessMeta?.visibility ?? "password"}
            hint={accessMeta?.accessHint || aboutPost.accessHint}
          />
        </section>
      );
    }

    return <StandalonePageView page={aboutPost} />;
  }

  return (
    <article className="sheet-enter standalone-page">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">COLOPHON</span>
          <span className="page-kicker-sep">/</span>
          <span>ABOUT</span>
        </div>
        <h1 className="page-title">关于 {settings.title}</h1>
        <p className="page-desc">{settings.subtitle}</p>
      </header>
      <div className="prose">
        <p>
          你好，这里是 {settings.author} 的个人书房。这里收录成形的文章、日常动态、精选藏馆与正在打磨的项目。
        </p>
        <p>
          你可以在管理后台新建一篇 Slug 为 <code>about</code>、类型为「独立页面」并发布的文档，此处就会自动展示你的自定义关于页内容。
        </p>
      </div>
    </article>
  );
}
