import "server-only";
import type { Metadata } from "next";
import { cache } from "react";
import { getDb } from "@/server/db/client";
import { getPublicSiteUrl } from "@/server/env";
import {
  DEFAULT_PUBLIC_SITE_SETTINGS,
  normalizeTwitterHandle,
  type PublicSiteSettings,
} from "./contracts";
import { createSettingsService } from "./service";

export interface PageMetadataOptions {
  title?: string;
  ogTitle?: string;
  description?: string | null;
  path?: string;
  image?: string | null;
  imageAlt?: string;
  type?: "website" | "article";
  article?: {
    publishedTime?: string;
    modifiedTime?: string;
    authors?: string[];
    tags?: string[];
    section?: string;
  };
  robots?: Metadata["robots"];
}

export const loadSafePublicSettings = cache(function loadSafePublicSettings(): PublicSiteSettings {
  try {
    return createSettingsService(getDb()).getPublic();
  } catch {
    return DEFAULT_PUBLIC_SITE_SETTINGS;
  }
});

export function toAbsoluteSiteUrl(urlOrPath: string, siteUrl: string): string {
  const trimmed = urlOrPath.trim();
  if (!trimmed) return siteUrl;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const base = siteUrl.replace(/\/+$/, "");
  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${base}${normalizedPath}`;
}

export function normalizeOgLocale(language: string): string {
  const clean = language.trim();
  if (!clean) return "zh_CN";
  const parts = clean.split(/[-_]/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]!.toLowerCase()}_${parts[1]!.toUpperCase()}`;
  }
  const primary = parts[0]!.toLowerCase();
  if (primary === "zh") return "zh_CN";
  if (primary === "en") return "en_US";
  if (primary === "ja") return "ja_JP";
  return primary;
}

export function extractTwitterHandleFromSettings(
  settings: PublicSiteSettings,
): string {
  const explicit = normalizeTwitterHandle(settings.twitterHandle);
  if (explicit) return explicit;
  for (const item of settings.hero.socials ?? []) {
    if (!item.enabled || item.platform !== "x" || !item.url.trim()) continue;
    const fromSocial = normalizeTwitterHandle(item.url);
    if (fromSocial) return fromSocial;
  }
  return "";
}

export function resolveShareImage(
  settings: PublicSiteSettings,
  siteUrl: string,
  preferredImage?: string | null,
): string | null {
  const candidates = [
    preferredImage ?? "",
    settings.ogImage,
    settings.hero.avatar,
    settings.favicon,
  ];
  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (
      trimmed.startsWith("/") ||
      trimmed.startsWith("https://") ||
      trimmed.startsWith("http://")
    ) {
      return toAbsoluteSiteUrl(trimmed, siteUrl);
    }
  }
  return null;
}

export function extractPlainExcerpt(markdown: string, maxLength = 150): string {
  if (!markdown.trim()) return "";
  const plain = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/!\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|]+)\|([^\]]+)]]/g, "$2")
    .replace(/\[\[([^\]]+)]]/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}(?:>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!plain) return "";
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 1).trimEnd()}…`;
}

function safeMetadataBase(siteUrl: string): URL | undefined {
  try {
    return new URL(siteUrl);
  } catch {
    return undefined;
  }
}

export function buildShareMetadata(
  settings: PublicSiteSettings,
  siteUrl: string,
  options: PageMetadataOptions & {
    useTitleTemplate?: boolean;
    includeIcons?: boolean;
    includeRssAlternate?: boolean;
  } = {},
): Metadata {
  const defaultTitle = settings.tabTitle || settings.title || "Folio";
  const defaultDescription =
    settings.subtitle.trim() ||
    settings.hero.bio.trim() ||
    DEFAULT_PUBLIC_SITE_SETTINGS.subtitle;
  const resolvedDescription =
    options.description?.trim() || defaultDescription;
  const canonicalUrl = toAbsoluteSiteUrl(options.path ?? "/", siteUrl);
  const ogTitle =
    options.ogTitle?.trim() ||
    options.title?.trim() ||
    defaultTitle;
  const resolvedShareImage = resolveShareImage(
    settings,
    siteUrl,
    options.image,
  );
  const dynamicOgParams = new URLSearchParams({
    title: ogTitle.slice(0, 120),
    subtitle: resolvedDescription.slice(0, 140),
    kicker: options.article?.section || (options.type === "article" ? "ESSAY" : "FOLIO"),
  });
  const shareImage =
    resolvedShareImage ??
    toAbsoluteSiteUrl(`/api/og?${dynamicOgParams.toString()}`, siteUrl);
  const twitterHandle = extractTwitterHandleFromSettings(settings);
  const ogImages = shareImage
    ? [
        {
          url: shareImage,
          alt: options.imageAlt?.trim() || ogTitle,
        },
      ]
    : undefined;

  const openGraph: NonNullable<Metadata["openGraph"]> =
    options.type === "article"
      ? {
          type: "article",
          locale: normalizeOgLocale(settings.language),
          url: canonicalUrl,
          siteName: settings.title,
          title: ogTitle,
          description: resolvedDescription,
          ...(ogImages ? { images: ogImages } : {}),
          ...(options.article?.publishedTime
            ? { publishedTime: options.article.publishedTime }
            : {}),
          ...(options.article?.modifiedTime
            ? { modifiedTime: options.article.modifiedTime }
            : {}),
          ...(options.article?.authors?.length
            ? { authors: options.article.authors }
            : {}),
          ...(options.article?.tags?.length
            ? { tags: options.article.tags }
            : {}),
          ...(options.article?.section
            ? { section: options.article.section }
            : {}),
        }
      : {
          type: "website",
          locale: normalizeOgLocale(settings.language),
          url: canonicalUrl,
          siteName: settings.title,
          title: ogTitle,
          description: resolvedDescription,
          ...(ogImages ? { images: ogImages } : {}),
        };

  const twitter: NonNullable<Metadata["twitter"]> = {
    card: settings.twitterCard,
    title: ogTitle,
    description: resolvedDescription,
    ...(twitterHandle
      ? { site: twitterHandle, creator: twitterHandle }
      : {}),
    ...(shareImage ? { images: [shareImage] } : {}),
  };

  const alternates: Metadata["alternates"] = {
    canonical: canonicalUrl,
    ...(options.includeRssAlternate
      ? {
          types: {
            "application/rss+xml": toAbsoluteSiteUrl("/rss.xml", siteUrl),
            "application/feed+json": toAbsoluteSiteUrl("/feed.json", siteUrl),
          },
        }
      : {}),
  };

  return {
    metadataBase: safeMetadataBase(siteUrl),
    title: options.useTitleTemplate
      ? {
          default: defaultTitle,
          template: `%s · ${defaultTitle}`,
        }
      : (options.title ?? defaultTitle),
    description: resolvedDescription,
    alternates,
    openGraph,
    twitter,
    ...(options.robots ? { robots: options.robots } : {}),
    ...(options.includeIcons && settings.favicon
      ? {
          icons: {
            icon: settings.favicon,
            shortcut: settings.favicon,
            apple: settings.favicon,
          },
        }
      : {}),
  };
}

export function buildRootMetadata(): Metadata {
  const settings = loadSafePublicSettings();
  const siteUrl = getPublicSiteUrl();
  return buildShareMetadata(settings, siteUrl, {
    useTitleTemplate: true,
    includeIcons: true,
    path: "/",
  });
}

export function buildSiteLayoutMetadata(): Metadata {
  const settings = loadSafePublicSettings();
  const siteUrl = getPublicSiteUrl();
  return buildShareMetadata(settings, siteUrl, {
    useTitleTemplate: true,
    includeRssAlternate: true,
    path: "/",
  });
}

export function buildPageMetadata(options: PageMetadataOptions): Metadata {
  const settings = loadSafePublicSettings();
  const siteUrl = getPublicSiteUrl();
  return buildShareMetadata(settings, siteUrl, options);
}
