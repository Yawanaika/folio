import { desc, or, sql } from "drizzle-orm";
import { requireAdmin } from "@/server/auth/guard";
import { getDb } from "@/server/db/client";
import { escapeLikePattern } from "@/server/db/errors";
import { album, book, post, series } from "@/server/db/schema";
import { handle } from "@/server/http/handler";

export const dynamic = "force-dynamic";

export interface AdminCommandSearchHit {
  type: "post" | "book" | "series" | "album";
  id: number;
  title: string;
  subtitle: string;
  href: string;
}

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const url = new URL(request.url);
      const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
      const db = getDb();
      const pat = q ? `%${escapeLikePattern(q)}%` : "";

      const postRows = (
        pat
          ? db
              .select({
                id: post.id,
                title: post.title,
                slug: post.slug,
                kind: post.kind,
                status: post.status,
              })
              .from(post)
              .where(
                or(
                  sql`${post.title} LIKE ${pat} ESCAPE '\\'`,
                  sql`${post.slug} LIKE ${pat} ESCAPE '\\'`,
                ),
              )
          : db
              .select({
                id: post.id,
                title: post.title,
                slug: post.slug,
                kind: post.kind,
                status: post.status,
              })
              .from(post)
      )
        .orderBy(desc(post.updatedAt))
        .limit(8)
        .all();

      const seriesRows = (
        pat
          ? db
              .select({ id: series.id, title: series.title, slug: series.slug })
              .from(series)
              .where(
                or(
                  sql`${series.title} LIKE ${pat} ESCAPE '\\'`,
                  sql`${series.slug} LIKE ${pat} ESCAPE '\\'`,
                ),
              )
          : db
              .select({ id: series.id, title: series.title, slug: series.slug })
              .from(series)
      )
        .orderBy(desc(series.updatedAt))
        .limit(5)
        .all();

      const bookRows = (
        pat
          ? db
              .select({ id: book.id, title: book.title, author: book.author })
              .from(book)
              .where(
                or(
                  sql`${book.title} LIKE ${pat} ESCAPE '\\'`,
                  sql`${book.author} LIKE ${pat} ESCAPE '\\'`,
                ),
              )
          : db
              .select({ id: book.id, title: book.title, author: book.author })
              .from(book)
      )
        .orderBy(desc(book.updatedAt))
        .limit(5)
        .all();

      const albumRows = (
        pat
          ? db
              .select({ id: album.id, title: album.title, slug: album.slug })
              .from(album)
              .where(
                or(
                  sql`${album.title} LIKE ${pat} ESCAPE '\\'`,
                  sql`${album.slug} LIKE ${pat} ESCAPE '\\'`,
                ),
              )
          : db
              .select({ id: album.id, title: album.title, slug: album.slug })
              .from(album)
      )
        .orderBy(desc(album.updatedAt))
        .limit(5)
        .all();

      const items: AdminCommandSearchHit[] = [
        ...postRows.map((p) => ({
          type: "post" as const,
          id: p.id,
          title: p.title,
          subtitle: `${p.kind === "note" ? "笔记" : p.kind === "page" ? "页面" : "文章"} · ${p.status} · ${p.slug}`,
          href: `/admin/posts/${p.id}`,
        })),
        ...seriesRows.map((s) => ({
          type: "series" as const,
          id: s.id,
          title: s.title,
          subtitle: `专栏 · /series/${s.slug}`,
          href: "/admin/series",
        })),
        ...bookRows.map((b) => ({
          type: "book" as const,
          id: b.id,
          title: `《${b.title}》`,
          subtitle: b.author ? `书单 · ${b.author}` : "书单",
          href: "/admin/books",
        })),
        ...albumRows.map((a) => ({
          type: "album" as const,
          id: a.id,
          title: a.title,
          subtitle: `影集 · /photos/${a.slug}`,
          href: `/admin/albums/${a.id}`,
        })),
      ];

      return { items };
    },
    { request },
  );
}
