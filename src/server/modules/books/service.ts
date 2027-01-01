import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { book, post, type BookStatus } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { sendPinnedHttpRequest } from "@/server/storage/pinned-http";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import type {
  BookDto,
  BookIsbnLookupResult,
  BooksPublicView,
  CreateBookInput,
  UpdateBookInput,
} from "./contracts";

export function createBooksService(db: AppDatabase) {
  function hydrateNotes(
    rows: Array<typeof book.$inferSelect>,
    rw: (url: string) => string,
  ): BookDto[] {
    const slugs = [
      ...new Set(
        rows
          .map((r) => r.noteSlug.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];

    const noteMap = new Map<string, { title: string; href: string }>();
    if (slugs.length > 0) {
      const linked = db
        .select({
          slug: post.slug,
          kind: post.kind,
          title: post.title,
        })
        .from(post)
        .where(and(inArray(post.slug, slugs), eq(post.status, "published")))
        .all();
      for (const p of linked) {
        const href =
          p.kind === "note"
            ? `/notes/${p.slug}`
            : p.kind === "page"
              ? `/${p.slug}`
              : `/posts/${p.slug}`;
        noteMap.set(p.slug, { title: p.title, href });
      }
    }

    return rows.map((row) => {
      const slug = row.noteSlug.trim().toLowerCase();
      const linked = slug ? noteMap.get(slug) : undefined;
      return {
        id: row.id,
        title: row.title,
        author: row.author,
        isbn: row.isbn,
        cover: row.cover ? rw(row.cover) : "",
        status: row.status,
        rating: row.rating,
        progress: row.progress,
        category: row.category,
        review: row.review,
        quote: row.quote,
        noteSlug: row.noteSlug,
        noteTitle: linked?.title ?? null,
        noteHref: linked?.href ?? null,
        externalUrl: row.externalUrl,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
        isPinned: row.isPinned,
        isVisible: row.isVisible,
        sortOrder: row.sortOrder,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  return {
    listPublic(): BooksPublicView {
      return getDbCache(db).getOrCompute(
        ["books", "posts", "media"],
        "books:public",
        () => {
          const rows = db
            .select()
            .from(book)
            .where(eq(book.isVisible, true))
            .orderBy(desc(book.isPinned), asc(book.sortOrder), desc(book.id))
            .all();
          const rw = createSiteMediaRewriter(db).rewrite;
          const items = hydrateNotes(rows, rw);
          const counts: Record<BookStatus, number> = {
            reading: 0,
            read: 0,
            wish: 0,
            dropped: 0,
          };
          for (const item of items) {
            counts[item.status] += 1;
          }
          return { items, counts, total: items.length };
        },
      );
    },

    listReadingForNow(limit = 6): BookDto[] {
      return this.listPublic()
        .items.filter((item) => item.status === "reading")
        .slice(0, limit);
    },

    listPublicByNoteSlug(slug: string): BookDto[] {
      const normalized = slug.trim().toLowerCase();
      if (!normalized) return [];
      return this.listPublic().items.filter(
        (item) => item.noteSlug.trim().toLowerCase() === normalized,
      );
    },

    listAdmin(): BookDto[] {
      const rows = db
        .select()
        .from(book)
        .orderBy(desc(book.isPinned), asc(book.sortOrder), desc(book.id))
        .all();
      return hydrateNotes(rows, createPublicMediaRewriter(db));
    },

    create(input: CreateBookInput): BookDto {
      const now = new Date();
      const created = db
        .insert(book)
        .values({
          title: input.title,
          author: input.author,
          isbn: input.isbn,
          cover: input.cover,
          status: input.status,
          rating: input.rating,
          progress: input.progress,
          category: input.category,
          review: input.review,
          quote: input.quote,
          noteSlug: input.noteSlug.trim().toLowerCase(),
          externalUrl: input.externalUrl,
          startedAt: input.startedAt,
          finishedAt: input.finishedAt,
          isPinned: input.isPinned,
          isVisible: input.isVisible,
          sortOrder: input.sortOrder,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("添加书籍失败");
      invalidateDbCache(db, ["books"]);
      return hydrateNotes([created], createPublicMediaRewriter(db))[0]!;
    },

    update(id: number, input: UpdateBookInput): BookDto {
      const existing = db.select().from(book).where(eq(book.id, id)).get();
      if (!existing) throw errors.notFound("书籍记录不存在");

      const updated = db
        .update(book)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.author !== undefined ? { author: input.author } : {}),
          ...(input.isbn !== undefined ? { isbn: input.isbn } : {}),
          ...(input.cover !== undefined ? { cover: input.cover } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.rating !== undefined ? { rating: input.rating } : {}),
          ...(input.progress !== undefined ? { progress: input.progress } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.review !== undefined ? { review: input.review } : {}),
          ...(input.quote !== undefined ? { quote: input.quote } : {}),
          ...(input.noteSlug !== undefined
            ? { noteSlug: input.noteSlug.trim().toLowerCase() }
            : {}),
          ...(input.externalUrl !== undefined
            ? { externalUrl: input.externalUrl }
            : {}),
          ...(input.startedAt !== undefined
            ? { startedAt: input.startedAt }
            : {}),
          ...(input.finishedAt !== undefined
            ? { finishedAt: input.finishedAt }
            : {}),
          ...(input.isPinned !== undefined ? { isPinned: input.isPinned } : {}),
          ...(input.isVisible !== undefined
            ? { isVisible: input.isVisible }
            : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(book.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("书籍记录不存在");
      invalidateDbCache(db, ["books"]);
      return hydrateNotes([updated], createPublicMediaRewriter(db))[0]!;
    },

    delete(id: number): void {
      const res = db.delete(book).where(eq(book.id, id)).run();
      if (res.changes === 0) throw errors.notFound("书籍记录不存在");
      invalidateDbCache(db, ["books"]);
    },

    async lookupIsbn(rawIsbn: string): Promise<BookIsbnLookupResult> {
      const isbn = rawIsbn.replace(/[^0-9Xx]/g, "").toUpperCase();
      if (isbn.length !== 10 && isbn.length !== 13) {
        throw errors.validation("请输入 10 位或 13 位标准 ISBN 号");
      }
      const key = `ISBN:${isbn}`;
      const endpoint = `https://openlibrary.org/api/books?bibkeys=${encodeURIComponent(key)}&format=json&jscmd=data`;
      const res = await sendPinnedHttpRequest({
        url: new URL(endpoint),
        method: "GET",
        timeoutMs: 7_000,
        maxResponseBytes: 512 * 1024,
        headers: {
          Accept: "application/json",
          "User-Agent": "Folio-Bookshelf/1.0",
        },
        label: "OpenLibrary 书目接口",
      }).catch((err) => {
        const msg = err instanceof Error ? err.message : "";
        if (msg.includes("上限")) {
          throw errors.upstream("书目响应过大");
        }
        throw errors.upstream("连接 OpenLibrary 书目接口失败，请手动填写");
      });
      if (!res.ok) {
        throw errors.upstream(`书目接口返回 HTTP ${res.status}`);
      }
      let payload: Record<
        string,
        {
          title?: string;
          authors?: Array<{ name?: string }>;
          cover?: { large?: string; medium?: string };
          subjects?: Array<{ name?: string }>;
          url?: string;
        }
      >;
      try {
        payload = JSON.parse(res.body.toString("utf8")) as typeof payload;
      } catch {
        throw errors.upstream("书目接口返回数据格式无效，请手动填写");
      }
      const entry = payload[key];
      if (!entry?.title) {
        throw errors.notFound("未在 OpenLibrary 查到该 ISBN 书目，请手动录入");
      }
      return {
        isbn,
        title: entry.title.trim().slice(0, 160),
        author: (entry.authors ?? [])
          .map((a) => a.name?.trim())
          .filter(Boolean)
          .join(", ")
          .slice(0, 120),
        cover: (entry.cover?.large || entry.cover?.medium || "").slice(0, 2048),
        externalUrl: (entry.url || "").slice(0, 2048),
        category: (entry.subjects?.[0]?.name || "").slice(0, 60),
      };
    },
  };
}
