import "server-only";
import { revalidatePath } from "next/cache";
import { invalidateActiveGlobalCache } from "@/server/cache/runtime-cache";
import { bumpMarkdownCacheRevision } from "@/server/markdown/cache";

function safeRevalidatePath(path: string, type?: "page" | "layout"): void {
  try {
    revalidatePath(path, type);
  } catch {
    // Outside a Next.js request context (e.g., Vitest or CLI scripts).
  }
}

export function revalidateContent(slug?: string): void {
  invalidateActiveGlobalCache(["posts", "taxonomy"]);
  safeRevalidatePath("/");
  safeRevalidatePath("/posts");
  safeRevalidatePath("/notes");
  safeRevalidatePath("/archive");
  safeRevalidatePath("/search");
  safeRevalidatePath("/rss.xml");
  safeRevalidatePath("/feed.json");
  safeRevalidatePath("/llms.txt");
  safeRevalidatePath("/sitemap.xml");
  if (slug) {
    safeRevalidatePath(`/posts/${slug}`);
    safeRevalidatePath(`/notes/${slug}`);
    safeRevalidatePath(`/${slug}`);
  }
}

export function revalidateTaxonomy(): void {
  invalidateActiveGlobalCache(["taxonomy", "posts"]);
  safeRevalidatePath("/");
  safeRevalidatePath("/posts");
  safeRevalidatePath("/notes");
  safeRevalidatePath("/archive");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateSiteSettings(): void {
  invalidateActiveGlobalCache(["settings", "externalLinks"]);
  safeRevalidatePath("/", "layout");
  safeRevalidatePath("/rss.xml");
  safeRevalidatePath("/feed.json");
}

export function revalidatePhotos(): void {
  invalidateActiveGlobalCache(["albums"]);
  safeRevalidatePath("/");
  safeRevalidatePath("/photos");
}

export function revalidateFriends(): void {
  invalidateActiveGlobalCache(["friends"]);
  safeRevalidatePath("/friends");
}

export function revalidateMusic(): void {
  invalidateActiveGlobalCache(["music"]);
  safeRevalidatePath("/music");
}

export function revalidateGames(): void {
  invalidateActiveGlobalCache(["games"]);
  safeRevalidatePath("/");
  safeRevalidatePath("/games");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateAnime(): void {
  invalidateActiveGlobalCache(["anime"]);
  safeRevalidatePath("/anime");
  safeRevalidatePath("/now");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateProjects(): void {
  invalidateActiveGlobalCache(["projects"]);
  safeRevalidatePath("/");
  safeRevalidatePath("/projects");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateBookmarks(): void {
  invalidateActiveGlobalCache(["bookmarks"]);
  safeRevalidatePath("/bookmarks");
  safeRevalidatePath("/search");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateMemos(): void {
  invalidateActiveGlobalCache(["memos"]);
  safeRevalidatePath("/");
  safeRevalidatePath("/memos");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateNow(): void {
  invalidateActiveGlobalCache(["now"]);
  safeRevalidatePath("/");
  safeRevalidatePath("/now");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateComments(): void {
  invalidateActiveGlobalCache(["comments"]);
  safeRevalidatePath("/guestbook");
  safeRevalidatePath("/memos");
  safeRevalidatePath("/photos");
}

export function revalidateMediaProtection(): void {
  invalidateActiveGlobalCache(["media"]);
  bumpMarkdownCacheRevision();
  safeRevalidatePath("/", "layout");
  safeRevalidatePath("/posts");
  safeRevalidatePath("/notes");
  safeRevalidatePath("/memos");
  safeRevalidatePath("/photos");
  safeRevalidatePath("/rss.xml");
  safeRevalidatePath("/feed.json");
}
