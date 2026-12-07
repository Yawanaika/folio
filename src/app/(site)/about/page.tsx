import type { Metadata } from "next";
import { renderMarkdown } from "@/server/markdown";
import { getPostsService } from "@/server/modules/posts";
import {
  buildPageMetadata,
  extractPlainExcerpt,
  getSettingsService,
} from "@/server/modules/settings";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const aboutPost = getPostsService().getPublicBySlug("about");
  if (aboutPost) {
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

  if (aboutPost) {
    const html = await renderMarkdown(aboutPost.content);
    return (
      <article className="sheet-enter">
        <header className="page-head">
          <h1 className="page-title">{aboutPost.title}</h1>
          {aboutPost.summary ? (
            <p className="page-desc">{aboutPost.summary}</p>
          ) : null}
        </header>
        <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    );
  }

  return (
    <article className="sheet-enter">
      <header className="page-head">
        <h1 className="page-title">关于 {settings.title}</h1>
        <p className="page-desc">{settings.subtitle}</p>
      </header>
      <div className="prose">
        <p>
          你好，这里是 {settings.author} 的个人书房与数字花园。长文收录相对成形的写作，数字花园则保存正在演化、彼此连结的笔记片段。
        </p>
        <p>
          你可以在管理后台新建一篇 Slug 为 <code>about</code>、类型为「独立页面」并发布的文档，此处就会自动展示你的自定义关于页内容。
        </p>
      </div>
    </article>
  );
}
