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
  safeRevalidatePath("/sitemap.xml");
  if (slug) {
    safeRevalidatePath(`/posts/${slug}`);
    safeRevalidatePath(`/notes/${slug}`);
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
}

export function revalidatePhotos(): void {
  safeRevalidatePath("/photos");
}

export function revalidateFriends(): void {
  safeRevalidatePath("/friends");
}

export function revalidateMusic(): void {
  safeRevalidatePath("/music");
}

export function revalidateProjects(): void {
  safeRevalidatePath("/projects");
  safeRevalidatePath("/sitemap.xml");
}
