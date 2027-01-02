import "server-only";
import type { Readable } from "node:stream";
import { asc, count, desc, eq, gt, inArray } from "drizzle-orm";
import { isSafeInternalOrHttpUrl } from "@/lib/safe-url";
import { invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { isSqliteUniqueError } from "@/server/db/errors";
import {
  bookmark,
  category,
  post,
  postTag,
  series,
  tag,
  type PostKind,
} from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createBookmarkInput } from "@/server/modules/bookmarks/contracts";
import { fallbackTitleFromUrl } from "@/server/modules/bookmarks/metadata";
import {
  createPostInput,
  postSlugSchema,
  updatePostInput,
} from "@/server/modules/posts/contracts";
import { isReservedStandalonePageSlug } from "@/server/modules/posts/reserved-routes";
import { createPostsService } from "@/server/modules/posts/service";
import {
  importBookmarksInput,
  importMarkdownInput,
  type BookmarkImportSummary,
  type ImportBookmarksInput,
  type ImportMarkdownInput,
  type MarkdownImportSummary,
} from "./contracts";
import {
  parseMarkdownWithFrontmatter,
  serializeMarkdownWithFrontmatter,
} from "./frontmatter";
import {
  createTarGzBuffer,
  createTarGzStream,
  type TarEntry,
} from "./tar";

const EXPORT_BATCH_SIZE = 200;
const MAX_BOOKMARK_IMPORT_ITEMS = 10_000;
const BOOKMARK_INSERT_BATCH_SIZE = 500;

function toAsciiSlug(raw: string, maxLength = 160): string {
  return raw
    .toLowerCase()
    .replace(/\.(md|markdown)$/i, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/^-+|-+$/g, "");
}

function normalizeBookmarkUrlKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    // URL normalizes scheme, host (case-insensitive), and default ports (:80/:443)
    // while preserving path, query string, and hash case sensitivity.
    return parsed.href;
  } catch {
    return trimmed;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function inferTitleFromBodyOrFilename(body: string, filename: string): string {
  const heading = /^#\s+(.+)$/m.exec(body);
  if (heading?.[1]?.trim()) return heading[1].trim().slice(0, 200);
  const base = filename
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.(md|markdown)$/i, "")
    .trim();
  return (base || "未命名文档").slice(0, 200);
}

function formatZodValidationIssues(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
): string {
  return issues
    .slice(0, 3)
    .map((issue) => {
      const field = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${field}${issue.message}`;
    })
    .join("；");
}

export function parseNetscapeBookmarksHtml(html: string): Array<{
  title: string;
  url: string;
  category: string;
  description: string;
  tags: string;
}> {
  const results: Array<{
    title: string;
    url: string;
    category: string;
    description: string;
    tags: string;
  }> = [];

  let currentCategory = "导入";
  const tokenRegex =
    /<H3\b[^>]*>([\s\S]*?)<\/H3>|<A\b([^>]*)>([\s\S]*?)<\/A>|<DD>([^\n<]*)/gi;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(html)) !== null) {
    if (match[1] !== undefined) {
      const cat = decodeHtml(match[1].replace(/<[^>]+>/g, "")).trim();
      if (cat && cat.toLowerCase() !== "bookmarks bar" && cat !== "书签栏") {
        currentCategory = cat.slice(0, 40);
      }
      continue;
    }

    if (match[2] !== undefined && match[3] !== undefined) {
      const attrs = match[2];
      const hrefMatch = /\bHREF=["']([^"']+)["']/i.exec(attrs);
      const url = hrefMatch?.[1] ? decodeHtml(hrefMatch[1].trim()) : "";
      if (!/^https?:\/\//i.test(url)) continue;

      const tagsMatch = /\bTAGS=["']([^"']*)["']/i.exec(attrs);
      const title = decodeHtml(match[3].replace(/<[^>]+>/g, "")).trim();
      results.push({
        title: (title || url).slice(0, 120),
        url: url.slice(0, 2048),
        category: currentCategory,
        description: "",
        tags: tagsMatch?.[1] ? decodeHtml(tagsMatch[1].trim()).slice(0, 200) : "",
      });
      continue;
    }

    if (match[4] !== undefined && results.length > 0) {
      const desc = decodeHtml(match[4]).trim();
      if (desc && !results[results.length - 1]!.description) {
        results[results.length - 1]!.description = desc.slice(0, 400);
      }
    }
  }

  return results;
}

export function createPortabilityService(db: AppDatabase) {
  const postsService = createPostsService(db);

  function ensureCategoryId(name: string): number {
    const cleanName = name.trim().slice(0, 80);
    const byName = db
      .select({ id: category.id })
      .from(category)
      .where(eq(category.name, cleanName))
      .get();
    if (byName) return byName.id;

    const baseSlug = toAsciiSlug(cleanName, 100) || `cat-${Date.now().toString(36)}`;
    let candidate = baseSlug;
    let suffix = 2;
    while (
      db
        .select({ id: category.id })
        .from(category)
        .where(eq(category.slug, candidate))
        .get()
    ) {
      candidate = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    try {
      const inserted = db
        .insert(category)
        .values({
          name: cleanName,
          slug: candidate,
          description: "",
          sortOrder: 0,
          postCount: 0,
          createdAt: new Date(),
        })
        .returning({ id: category.id })
        .get();
      invalidateDbCache(db, ["taxonomy"]);
      return inserted.id;
    } catch (error) {
      if (isSqliteUniqueError(error)) {
        const raced = db
          .select({ id: category.id })
          .from(category)
          .where(eq(category.name, cleanName))
          .get();
        if (raced) return raced.id;
      }
      throw error;
    }
  }

  function ensureSeriesId(raw: string): number {
    const clean = raw.trim().slice(0, 120);
    const bySlug = db
      .select({ id: series.id })
      .from(series)
      .where(eq(series.slug, clean.toLowerCase()))
      .get();
    if (bySlug) return bySlug.id;

    const byTitle = db
      .select({ id: series.id })
      .from(series)
      .where(eq(series.title, clean))
      .get();
    if (byTitle) return byTitle.id;

    const baseSlug = toAsciiSlug(clean, 100) || `series-${Date.now().toString(36)}`;
    let candidate = baseSlug;
    let suffix = 2;
    while (
      db
        .select({ id: series.id })
        .from(series)
        .where(eq(series.slug, candidate))
        .get()
    ) {
      candidate = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    const now = new Date();
    try {
      const inserted = db
        .insert(series)
        .values({
          title: clean,
          slug: candidate,
          description: "",
          cover: "",
          sortOrder: 0,
          isVisible: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: series.id })
        .get();
      invalidateDbCache(db, ["series"]);
      return inserted.id;
    } catch (error) {
      if (isSqliteUniqueError(error)) {
        const raced = db
          .select({ id: series.id })
          .from(series)
          .where(eq(series.slug, candidate))
          .get();
        if (raced) return raced.id;
      }
      throw error;
    }
  }

  function* iterateMarkdownArchiveEntries(): Generator<TarEntry> {
    const categories = new Map(
      db
        .select({ id: category.id, name: category.name })
        .from(category)
        .all()
        .map((c) => [c.id, c.name]),
    );

    const seriesMap = new Map(
      db
        .select({ id: series.id, slug: series.slug })
        .from(series)
        .all()
        .map((s) => [s.id, s.slug]),
    );

    const seenPaths = new Set<string>();
    let lastId = 0;

    while (true) {
      const batch = db
        .select()
        .from(post)
        .where(gt(post.id, lastId))
        .orderBy(asc(post.id))
        .limit(EXPORT_BATCH_SIZE)
        .all();
      if (batch.length === 0) break;
      lastId = batch[batch.length - 1]!.id;

      const batchIds = batch.map((row) => row.id);
      const tagRows = db
        .select({ postId: postTag.postId, tagName: tag.name })
        .from(postTag)
        .innerJoin(tag, eq(tag.id, postTag.tagId))
        .where(inArray(postTag.postId, batchIds))
        .all();
      const tagsByPost = new Map<number, string[]>();
      for (const row of tagRows) {
        const list = tagsByPost.get(row.postId) ?? [];
        list.push(row.tagName);
        tagsByPost.set(row.postId, list);
      }

      for (const row of batch) {
        const folder =
          row.kind === "note" ? "notes" : row.kind === "page" ? "pages" : "posts";
        const md = serializeMarkdownWithFrontmatter(
          {
            title: row.title,
            slug: row.slug,
            kind: row.kind,
            status: row.status,
            maturity: row.maturity,
            summary: row.summary || undefined,
            category: row.categoryId ? categories.get(row.categoryId) : undefined,
            series: row.seriesId ? seriesMap.get(row.seriesId) : undefined,
            seriesOrder:
              row.seriesId && row.seriesOrder !== 0
                ? row.seriesOrder
                : undefined,
            visibility: row.visibility !== "public" ? row.visibility : undefined,
            accessHint: row.accessHint || undefined,
            tags: tagsByPost.get(row.id) ?? [],
            cover: row.cover || undefined,
            isPinned: row.isPinned,
            publishedAt: row.publishedAt?.toISOString() ?? null,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          },
          row.content,
        );

        let entryPath = `folio-export/${folder}/${row.slug}.md`;
        if (seenPaths.has(entryPath)) {
          entryPath = `folio-export/${folder}/${row.slug}-${row.id}.md`;
        }
        seenPaths.add(entryPath);

        yield {
          name: entryPath,
          content: Buffer.from(md, "utf8"),
          mtime: row.updatedAt,
        };
      }
    }
  }

  return {
    exportMarkdownArchive(): { filename: string; buffer: Buffer; count: number } {
      const totalRow = db.select({ total: count() }).from(post).get();
      const total = Number(totalRow?.total ?? 0);
      const stamp = new Date().toISOString().slice(0, 10);
      return {
        filename: `folio-markdown-${stamp}.tar.gz`,
        buffer: createTarGzBuffer(iterateMarkdownArchiveEntries()),
        count: total,
      };
    },

    exportMarkdownArchiveStream(): {
      filename: string;
      stream: Readable;
      count: number;
    } {
      const totalRow = db.select({ total: count() }).from(post).get();
      const total = Number(totalRow?.total ?? 0);
      const stamp = new Date().toISOString().slice(0, 10);
      return {
        filename: `folio-markdown-${stamp}.tar.gz`,
        stream: createTarGzStream(iterateMarkdownArchiveEntries()),
        count: total,
      };
    },

    importMarkdown(rawInput: ImportMarkdownInput): MarkdownImportSummary {
      const input = importMarkdownInput.parse(rawInput);
      const summary: MarkdownImportSummary = {
        created: 0,
        updated: 0,
        skipped: 0,
        failed: [],
      };

      type PreparedImport = {
        filename: string;
        meta: ReturnType<typeof parseMarkdownWithFrontmatter>["meta"];
        body: string;
        title: string;
        inferredKind: PostKind;
        requestedSlug: string;
        isLossyDerivedSlug: boolean;
        rawCover: string;
      };

      const prepared: PreparedImport[] = [];
      const slugOccurrences = new Map<string, string[]>();

      // Phase 1: Parse, validate slugs, and detect intra-batch slug collisions before writing.
      for (const file of input.files) {
        try {
          const { meta, body } = parseMarkdownWithFrontmatter(file.content);
          const title =
            meta.title?.trim() || inferTitleFromBodyOrFilename(body, file.filename);
          const inferredKind: PostKind =
            meta.kind ??
            (file.filename.toLowerCase().includes("notes/")
              ? "note"
              : file.filename.toLowerCase().includes("pages/")
                ? "page"
                : "post");

          let requestedSlug = "";
          let isLossyDerivedSlug = false;

          if (meta.slug !== undefined && meta.slug.trim() !== "") {
            const rawSlug = meta.slug.trim();
            const parsedSlug = postSlugSchema.safeParse(rawSlug);
            if (!parsedSlug.success) {
              throw errors.validation(
                `Frontmatter slug 无效：${parsedSlug.error.issues[0]?.message ?? "格式不正确"}`,
              );
            }
            requestedSlug = parsedSlug.data;
          } else {
            const rawBase = (file.filename.split(/[\\/]/).pop() ?? "")
              .replace(/\.(md|markdown)$/i, "")
              .trim();
            const exactBase = postSlugSchema.safeParse(rawBase);
            if (exactBase.success) {
              requestedSlug = exactBase.data;
            } else {
              const derived = toAsciiSlug(rawBase, 160);
              requestedSlug = derived;
              isLossyDerivedSlug = Boolean(
                derived && derived !== rawBase.toLowerCase(),
              );
            }
          }

          if (
            inferredKind === "page" &&
            requestedSlug &&
            isReservedStandalonePageSlug(requestedSlug)
          ) {
            throw errors.validation(
              `独立页面 Slug "${requestedSlug}" 与系统内置路由冲突，已被保留`,
            );
          }

          const rawCover = (meta.cover ?? "").trim();
          if (rawCover && !isSafeInternalOrHttpUrl(rawCover)) {
            throw errors.validation("文章封面地址必须以 / 或 http(s):// 开头");
          }

          if (requestedSlug) {
            const list = slugOccurrences.get(requestedSlug) ?? [];
            list.push(file.filename);
            slugOccurrences.set(requestedSlug, list);
          }

          prepared.push({
            filename: file.filename,
            meta,
            body,
            title,
            inferredKind,
            requestedSlug,
            isLossyDerivedSlug,
            rawCover,
          });
        } catch (err) {
          summary.failed.push({
            filename: file.filename,
            reason: err instanceof Error ? err.message : "解析失败",
          });
        }
      }

      const duplicateBatchSlugs = new Set<string>();
      if (input.conflictStrategy !== "duplicate") {
        for (const [slugKey, filenames] of slugOccurrences.entries()) {
          if (filenames.length > 1) {
            duplicateBatchSlugs.add(slugKey);
          }
        }
      }

      // Phase 2: Validate full post payload before creating categories/series or writing posts.
      for (const item of prepared) {
        try {
          if (item.requestedSlug && duplicateBatchSlugs.has(item.requestedSlug)) {
            throw errors.validation(
              `导入批次内存在重复 Slug "${item.requestedSlug}"，已中止写入以防互相覆盖`,
            );
          }

          const existing = item.requestedSlug
            ? db
                .select({
                  id: post.id,
                  slug: post.slug,
                  accessPasswordHash: post.accessPasswordHash,
                })
                .from(post)
                .where(eq(post.slug, item.requestedSlug))
                .get()
            : undefined;

          if (
            existing &&
            item.isLossyDerivedSlug &&
            input.conflictStrategy === "overwrite"
          ) {
            throw errors.validation(
              `文件名推导的 Slug "${item.requestedSlug}" 经过有损转换并与已有文章冲突，请在 Frontmatter 中显式填写 slug`,
            );
          }

          // Never leak previously password-protected posts as public on import
          const requestedVisibility = item.meta.visibility ?? "public";
          const canKeepPassword =
            requestedVisibility === "password" &&
            input.conflictStrategy === "overwrite" &&
            Boolean(existing?.accessPasswordHash);
          const safeVisibility =
            requestedVisibility === "password" && !canKeepPassword
              ? "auth"
              : requestedVisibility;
          const safeStatus =
            requestedVisibility === "password" && !canKeepPassword
              ? "draft"
              : item.meta.status === "scheduled"
                ? "draft"
                : (item.meta.status ?? "draft");

          if (existing && input.conflictStrategy === "skip") {
            summary.skipped += 1;
            continue;
          }

          if (existing && input.conflictStrategy === "overwrite") {
            const candidateUpdate = {
              kind: item.inferredKind,
              maturity:
                item.inferredKind === "note"
                  ? (item.meta.maturity ?? "seedling")
                  : null,
              title: item.title,
              summary: item.meta.summary ?? "",
              content: item.body,
              cover: item.rawCover,
              categoryId: null,
              seriesId: null,
              seriesOrder: item.meta.seriesOrder ?? 0,
              tags: item.meta.tags ?? [],
              status: safeStatus,
              visibility: safeVisibility,
              accessHint: item.meta.accessHint ?? "",
              isPinned: Boolean(item.meta.isPinned),
              publishedAt: item.meta.publishedAt ?? undefined,
            };
            const validated = updatePostInput.safeParse(candidateUpdate);
            if (!validated.success) {
              throw errors.validation(
                `文章字段校验失败：${formatZodValidationIssues(validated.error.issues)}`,
              );
            }

            const categoryId = item.meta.category
              ? ensureCategoryId(item.meta.category)
              : null;
            const seriesId = item.meta.series
              ? ensureSeriesId(item.meta.series)
              : null;

            postsService.update(existing.id, {
              ...validated.data,
              categoryId,
              seriesId,
            });
            summary.updated += 1;
            continue;
          }

          const candidateCreate = {
            kind: item.inferredKind,
            maturity:
              item.inferredKind === "note"
                ? (item.meta.maturity ?? "seedling")
                : null,
            title: item.title,
            slug: existing ? "" : item.requestedSlug,
            summary: item.meta.summary ?? "",
            content: item.body,
            cover: item.rawCover,
            categoryId: null,
            seriesId: null,
            seriesOrder: item.meta.seriesOrder ?? 0,
            tags: item.meta.tags ?? [],
            status: safeStatus,
            visibility: safeVisibility,
            accessHint: item.meta.accessHint ?? "",
            isPinned: Boolean(item.meta.isPinned),
            publishedAt: item.meta.publishedAt ?? undefined,
            scheduledAt: null,
          };
          const validated = createPostInput.safeParse(candidateCreate);
          if (!validated.success) {
            throw errors.validation(
              `文章字段校验失败：${formatZodValidationIssues(validated.error.issues)}`,
            );
          }

          const categoryId = item.meta.category
            ? ensureCategoryId(item.meta.category)
            : null;
          const seriesId = item.meta.series
            ? ensureSeriesId(item.meta.series)
            : null;

          postsService.create({
            ...validated.data,
            categoryId,
            seriesId,
          });
          summary.created += 1;
        } catch (err) {
          summary.failed.push({
            filename: item.filename,
            reason: err instanceof Error ? err.message : "解析或保存失败",
          });
        }
      }

      return summary;
    },

    exportBookmarks(format: "json" | "html"): {
      filename: string;
      contentType: string;
      body: string;
    } {
      const items = db
        .select()
        .from(bookmark)
        .orderBy(
          asc(bookmark.category),
          desc(bookmark.isFeatured),
          asc(bookmark.sortOrder),
          desc(bookmark.id),
        )
        .all();

      const stamp = new Date().toISOString().slice(0, 10);

      if (format === "json") {
        const payload = {
          exportedAt: new Date().toISOString(),
          count: items.length,
          items: items.map((item) => ({
            title: item.title,
            url: item.url,
            description: item.description,
            category: item.category,
            icon: item.icon,
            tags: item.tags,
            isFeatured: item.isFeatured,
            isVisible: item.isVisible,
            sortOrder: item.sortOrder,
          })),
        };
        return {
          filename: `folio-bookmarks-${stamp}.json`,
          contentType: "application/json; charset=utf-8",
          body: `${JSON.stringify(payload, null, 2)}\n`,
        };
      }

      // Standard Netscape Bookmark HTML format
      const grouped = new Map<string, typeof items>();
      for (const item of items) {
        const list = grouped.get(item.category) ?? [];
        list.push(item);
        grouped.set(item.category, list);
      }

      const lines: string[] = [
        "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
        '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
        "<TITLE>Folio Bookmarks</TITLE>",
        "<H1>Folio Bookmarks</H1>",
        "<DL><p>",
      ];
      for (const [cat, list] of grouped.entries()) {
        lines.push(`  <DT><H3>${escapeHtml(cat)}</H3>`);
        lines.push("  <DL><p>");
        for (const item of list) {
          const addDate = Math.floor(item.createdAt.getTime() / 1000);
          const tagsAttr = item.tags ? ` TAGS="${escapeHtml(item.tags)}"` : "";
          lines.push(
            `    <DT><A HREF="${escapeHtml(item.url)}" ADD_DATE="${addDate}"${tagsAttr}>${escapeHtml(item.title)}</A>`,
          );
          if (item.description) {
            lines.push(`    <DD>${escapeHtml(item.description)}`);
          }
        }
        lines.push("  </DL><p>");
      }
      lines.push("</DL><p>", "");

      return {
        filename: `folio-bookmarks-${stamp}.html`,
        contentType: "text/html; charset=utf-8",
        body: lines.join("\n"),
      };
    },

    importBookmarks(rawInput: ImportBookmarksInput): BookmarkImportSummary {
      const input = importBookmarksInput.parse(rawInput);
      const trimmed = input.content.trim();
      const format =
        input.format === "auto"
          ? trimmed.startsWith("{") || trimmed.startsWith("[")
            ? "json"
            : "html"
          : input.format;

      let parsedItems: Array<{
        title?: string;
        url: string;
        description?: string;
        category?: string;
        icon?: string;
        tags?: string;
        isFeatured?: boolean;
        isVisible?: boolean;
        sortOrder?: number;
      }> = [];
      let malformedCount = 0;

      if (format === "json") {
        let json: unknown;
        try {
          json = JSON.parse(trimmed) as unknown;
        } catch {
          throw errors.validation("书签 JSON 格式无效，请检查文件内容");
        }
        const arr = Array.isArray(json)
          ? json
          : json &&
              typeof json === "object" &&
              Array.isArray((json as { items?: unknown[] }).items)
            ? (json as { items: unknown[] }).items
            : [];
        if (arr.length > MAX_BOOKMARK_IMPORT_ITEMS) {
          throw errors.validation(
            `单次最多导入 ${MAX_BOOKMARK_IMPORT_ITEMS} 条书签（当前 ${arr.length} 条），请分批导入`,
          );
        }
        for (const entry of arr) {
          if (
            entry &&
            typeof entry === "object" &&
            typeof (entry as { url?: unknown }).url === "string"
          ) {
            parsedItems.push(
              entry as {
                title?: string;
                url: string;
                description?: string;
                category?: string;
                icon?: string;
                tags?: string;
                isFeatured?: boolean;
                isVisible?: boolean;
                sortOrder?: number;
              },
            );
          } else {
            malformedCount += 1;
          }
        }
      } else {
        parsedItems = parseNetscapeBookmarksHtml(trimmed);
        if (parsedItems.length > MAX_BOOKMARK_IMPORT_ITEMS) {
          throw errors.validation(
            `单次最多导入 ${MAX_BOOKMARK_IMPORT_ITEMS} 条书签（当前 ${parsedItems.length} 条），请分批导入`,
          );
        }
      }

      const existingUrls = new Set(
        db
          .select({ url: bookmark.url })
          .from(bookmark)
          .all()
          .map((row) => normalizeBookmarkUrlKey(row.url)),
      );

      let created = 0;
      let skipped = 0;
      let failed = malformedCount;

      const validatedToInsert: Array<ReturnType<typeof createBookmarkInput.parse>> = [];
      for (const item of parsedItems) {
        const normalizedUrl = normalizeBookmarkUrlKey(item.url);
        if (existingUrls.has(normalizedUrl)) {
          skipped += 1;
          continue;
        }
        const parsedItem = createBookmarkInput.safeParse({
          title: (item.title || item.url).slice(0, 120),
          url: item.url.trim(),
          description: (item.description ?? "").slice(0, 400),
          category: (item.category?.trim() || "导入").slice(0, 40),
          icon: (item.icon ?? "").slice(0, 2048),
          tags: (item.tags ?? "").slice(0, 200),
          isFeatured: Boolean(item.isFeatured),
          isVisible: item.isVisible !== false,
          sortOrder:
            typeof item.sortOrder === "number" && Number.isFinite(item.sortOrder)
              ? Math.trunc(item.sortOrder)
              : 0,
        });
        if (!parsedItem.success) {
          failed += 1;
          continue;
        }
        existingUrls.add(normalizedUrl);
        validatedToInsert.push(parsedItem.data);
      }

      if (validatedToInsert.length > 0) {
        const now = new Date();
        for (let i = 0; i < validatedToInsert.length; i += BOOKMARK_INSERT_BATCH_SIZE) {
          const chunk = validatedToInsert.slice(i, i + BOOKMARK_INSERT_BATCH_SIZE);
          db.transaction(
            (tx) => {
              for (const entry of chunk) {
                tx.insert(bookmark)
                  .values({
                    title: entry.title.trim() || fallbackTitleFromUrl(entry.url),
                    url: entry.url,
                    description: entry.description,
                    category: entry.category,
                    icon: entry.icon,
                    tags: entry.tags,
                    isFeatured: entry.isFeatured,
                    sortOrder: entry.sortOrder,
                    isVisible: entry.isVisible,
                    createdAt: now,
                    updatedAt: now,
                  })
                  .run();
                created += 1;
              }
            },
            { behavior: "immediate" },
          );
        }
        invalidateDbCache(db, ["bookmarks"]);
      }

      return { created, skipped, failed };
    },
  };
}
