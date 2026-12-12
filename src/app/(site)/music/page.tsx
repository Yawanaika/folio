import type { Metadata } from "next";
import { buildPageMetadata } from "@/server/modules/settings";
import { MusicStudyClient } from "./MusicStudyClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "书房音乐",
    description: "陪伴阅读与写作的书房唱片机",
    path: "/music",
  });
}

export default function MusicPage() {
  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">04</span>
          <span className="page-kicker-sep">/</span>
          <span>LISTENING ROOM</span>
        </div>
        <h1 className="page-title">书房音乐</h1>
        <p className="page-desc">
          挑一张适合安静阅读的背景唱片。开始播放后，切换到文章或其他页面仍会持续陪伴。
        </p>
      </header>
      <MusicStudyClient />
    </div>
  );
}
