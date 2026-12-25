import type { Metadata } from "next";
import { getAnimeService } from "@/server/modules/anime";
import { buildPageMetadata } from "@/server/modules/settings";
import { AnimeShowcaseClient } from "./AnimeShowcaseClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const config = getAnimeService().getConfig();
  return buildPageMetadata({
    title: config.title || "番剧",
    description:
      config.subtitle ||
      "同步自 Bangumi 的追番进度、补番归档与个人短评。",
    path: "/anime",
  });
}

export default async function AnimePage() {
  const data = await getAnimeService().getPublicView({
    allowSync: true,
    ssrTimeoutMs: 2500,
  });

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">11</span>
          <span className="page-kicker-sep">/</span>
          <span>ANIME ARCHIVE</span>
        </div>
        <h1 className="page-title">{data.config.title || "番剧"}</h1>
        <p className="page-desc">
          {data.config.subtitle ||
            "同步自 Bangumi 的追番进度、补番归档与个人短评。"}
        </p>
      </header>

      <AnimeShowcaseClient data={data} />
    </div>
  );
}
