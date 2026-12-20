import "server-only";
import { revalidatePath } from "next/cache";

function safeRevalidatePath(path: string, type?: "page" | "layout"): void {
  try {
    revalidatePath(path, type);
  } catch {
    // Outside a Next.js request context (e.g., Vitest or CLI scripts).
  }
}

export function revalidateContent(slug?: string): void {
  safeRevalidatePath("/");
  safeRevalidatePath("/posts");
  safeRevalidatePath("/notes");
  safeRevalidatePath("/archive");
  safeRevalidatePath("/search");
  safeRevalidatePath("/rss.xml");
  safeRevalidatePath("/feed.json");
  safeRevalidatePath("/sitemap.xml");
  if (slug) {
    safeRevalidatePath(`/posts/${slug}`);
    safeRevalidatePath(`/notes/${slug}`);
    safeRevalidatePath(`/${slug}`);
  }
}

export function revalidateTaxonomy(): void {
  safeRevalidatePath("/");
  safeRevalidatePath("/posts");
  safeRevalidatePath("/notes");
  safeRevalidatePath("/archive");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateSiteSettings(): void {
  safeRevalidatePath("/", "layout");
  safeRevalidatePath("/rss.xml");
  safeRevalidatePath("/feed.json");
}

export function revalidatePhotos(): void {
  safeRevalidatePath("/");
  safeRevalidatePath("/photos");
}

export function revalidateFriends(): void {
  safeRevalidatePath("/friends");
}

export function revalidateMusic(): void {
  safeRevalidatePath("/music");
}

export function revalidateGames(): void {
  safeRevalidatePath("/");
  safeRevalidatePath("/games");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateAnime(): void {
  safeRevalidatePath("/anime");
  safeRevalidatePath("/now");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateProjects(): void {
  safeRevalidatePath("/");
  safeRevalidatePath("/projects");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateBookmarks(): void {
  safeRevalidatePath("/bookmarks");
  safeRevalidatePath("/search");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateMemos(): void {
  safeRevalidatePath("/");
  safeRevalidatePath("/memos");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateNow(): void {
  safeRevalidatePath("/");
  safeRevalidatePath("/now");
  safeRevalidatePath("/sitemap.xml");
}

export function revalidateComments(): void {
  safeRevalidatePath("/guestbook");
  safeRevalidatePath("/memos");
  safeRevalidatePath("/photos");
}

export function revalidateMediaProtection(): void {
  safeRevalidatePath("/", "layout");
  safeRevalidatePath("/posts");
  safeRevalidatePath("/notes");
  safeRevalidatePath("/memos");
  safeRevalidatePath("/photos");
  safeRevalidatePath("/rss.xml");
  safeRevalidatePath("/feed.json");
}
