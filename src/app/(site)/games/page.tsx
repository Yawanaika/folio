import type { Metadata } from "next";
import { getGamesService } from "@/server/modules/games";
import { buildPageMetadata } from "@/server/modules/settings";
import { GamesShowcaseClient } from "./GamesShowcaseClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const config = getGamesService().getConfig();
  return buildPageMetadata({
    title: config.title || "游戏",
    description:
      config.subtitle ||
      "横跨 PC Steam、手机端与主机掌机的个人游玩动态与藏馆档案。",
    path: "/games",
  });
}

export default async function GamesPage() {
  const data = await getGamesService().getPublicView({
    allowSync: true,
    ssrTimeoutMs: 2500,
  });

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">08</span>
          <span className="page-kicker-sep">/</span>
          <span>ARCADE ARCHIVE</span>
        </div>
        <h1 className="page-title">{data.config.title || "游戏"}</h1>
        <p className="page-desc">
          {data.config.subtitle ||
            "横跨 PC Steam、手机端与主机掌机的个人游玩动态与藏馆档案。"}
        </p>
      </header>

      <GamesShowcaseClient data={data} />
    </div>
  );
}
