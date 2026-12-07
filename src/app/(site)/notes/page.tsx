import type { Metadata } from "next";
import Link from "next/link";
import type { PostMaturity } from "@/server/db/schema";
import { getPostsService } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import {
  formatEditorialDate,
  maturityText,
  postHref,
} from "../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "数字花园",
    description: "持续生长的笔记、卡片与双向链接",
    path: "/notes",
  });
}

const MATURITY_TABS: Array<{ key: PostMaturity | ""; label: string }> = [
  { key: "", label: "全部笔记" },
  { key: "seedling", label: "萌芽" },
  { key: "budding", label: "成长" },
  { key: "evergreen", label: "常青" },
];

export default async function NotesGardenPage({
  searchParams,
}: {
  searchParams: Promise<{ maturity?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const rawMaturity = sp.maturity?.trim() ?? "";
  const activeMaturity: PostMaturity | undefined =
    rawMaturity === "seedling" ||
    rawMaturity === "budding" ||
    rawMaturity === "evergreen"
      ? rawMaturity
      : undefined;

  const result = getPostsService().listPublic({
    kind: "note",
    maturity: activeMaturity,
    page,
    size: 20,
  });

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <h1 className="page-title">数字花园</h1>
        <p className="page-desc">
          不同于按时间定稿的长文，这里的笔记会随着理解加深不断修剪、连结与演进。
        </p>
      </header>

      <nav className="filter-tabs" aria-label="按成熟度筛选">
        {MATURITY_TABS.map((tab) => {
          const active = (activeMaturity ?? "") === tab.key;
          const href = tab.key ? `/notes?maturity=${tab.key}` : "/notes";
          return (
            <Link
              key={tab.key || "all"}
              href={href}
              className={`filter-tab${active ? " active" : ""}`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {result.items.length === 0 ? (
        <div className="empty-sheet">花园此区域尚在培育中，暂无公开笔记。</div>
      ) : (
        <ul className="entry-list">
          {result.items.map((note) => {
            const mat = maturityText(note.maturity);
            return (
              <li key={note.id} className="entry-item">
                <div>
                  <h2 className="entry-title">
                    <Link href={postHref(note.kind, note.slug)}>
                      {note.title}
                    </Link>
                  </h2>
                  {note.summary ? (
                    <p className="entry-summary">{note.summary}</p>
                  ) : null}
                  <div className="meta-line">
                    {mat ? (
                      <span
                        className={`maturity-label maturity-${note.maturity}`}
                      >
                        <span className="maturity-dot" aria-hidden="true" />
                        <span>{mat}</span>
                      </span>
                    ) : null}
                    {mat && note.tags.length > 0 ? (
                      <span className="meta-sep">/</span>
                    ) : null}
                    {note.tags.length > 0 ? (
                      <span>
                        {note.tags.map((t) => `#${t.name}`).join(" ")}
                      </span>
                    ) : null}
                  </div>
                </div>
                <time className="entry-date" dateTime={note.updatedAt}>
                  更新于 {formatEditorialDate(note.updatedAt)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
