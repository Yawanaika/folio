import type { Metadata } from "next";
import { getCommentsService } from "@/server/modules/comments";
import { buildPageMetadata } from "@/server/modules/settings";
import { CommentSection } from "../_components/CommentSection";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "留言板",
    description: "书房客座留言簿，路过时打个招呼、交换想法或互换友链",
    path: "/guestbook",
  });
}

export default function GuestbookPage() {
  const initialData = getCommentsService().listPublic("guestbook", 0);

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">10</span>
          <span className="page-kicker-sep">/</span>
          <span>GUESTBOOK</span>
        </div>
        <h1 className="page-title">留言板</h1>
        <p className="page-desc">
          即使不针对某一篇文章，也可以在这里留下问候、近况、建议，或者附上你的站点链接打个招呼。目前已有 {initialData.total} 条留言。
        </p>
      </header>

      <CommentSection
        targetType="guestbook"
        targetId={0}
        title="访客留言"
        placeholder="写一句想说的话，或留下你的站点名片…"
        initialData={initialData}
      />
    </div>
  );
}
