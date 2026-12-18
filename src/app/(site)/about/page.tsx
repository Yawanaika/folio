import type { Metadata } from "next";
import { getPostsService } from "@/server/modules/posts";
import {
  buildPageMetadata,
  extractPlainExcerpt,
  getSettingsService,
} from "@/server/modules/settings";
import { StandalonePageView } from "../_components/StandalonePageView";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const aboutPost = getPostsService().getPublicBySlug("about");
  if (aboutPost && aboutPost.kind === "page") {
    return buildPageMetadata({
      title: aboutPost.title || "关于",
      description:
        aboutPost.summary || extractPlainExcerpt(aboutPost.content) || undefined,
      path: "/about",
      image: aboutPost.cover,
      imageAlt: aboutPost.title || "关于",
    });
  }
  return buildPageMetadata({
    title: "关于",
    path: "/about",
  });
}

export default async function AboutPage() {
  const settings = getSettingsService().getPublic();
  const aboutPost = getPostsService().getPublicBySlug("about");

  if (aboutPost && aboutPost.kind === "page") {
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
