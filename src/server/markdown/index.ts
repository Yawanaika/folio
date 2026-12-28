import "server-only";
import rehypeHighlight from "rehype-highlight";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

import { isVideoUrl, stripVideoHintHash } from "@/lib/media-type";
import { getDb } from "@/server/db/client";
import {
  createSiteMediaRewriter,
  type SiteMediaRewriter,
} from "@/server/modules/media/blur";
import {
  getCachedMarkdown,
  setCachedMarkdown,
} from "./cache";
import { compileLatexToMathMlHast } from "./mathml";
import { renderMermaidToSvgHast } from "./mermaid";

export interface TocEntry {
  level: 2 | 3;
  id: string;
  text: string;
}

export interface RenderedMarkdown {
  html: string;
  toc: TocEntry[];
}

export interface TextMetrics {
  wordCount: number;
  readingTime: number;
}

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function collectText(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  if (!node.children) return "";
  return node.children.map(collectText).join("");
}

/**
 * Assigns readable, unique, CJK-safe anchor IDs to h1-h4 headings and collects
 * h2/h3 entries into the TOC. Runs after `rehype-sanitize` so generated IDs
 * are preserved while author-supplied raw HTML remains stripped.
 */
function rehypeHeadingAnchors(toc?: TocEntry[]) {
  return (tree: HastNode) => {
    const used = new Map<string, number>();

    const walk = (node: HastNode) => {
      if (node.type === "element" && /^h[1-4]$/.test(node.tagName ?? "")) {
        const level = Number(node.tagName!.slice(1));
        const text = collectText(node).trim();
        if (text) {
          const base = text
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s-]/gu, "")
            .trim()
            .replace(/\s+/g, "-");
          const slug = base || "section";
          const seen = used.get(slug) ?? 0;
          used.set(slug, seen + 1);
          const id = seen === 0 ? slug : `${slug}-${seen + 1}`;
          node.properties = { ...(node.properties ?? {}), id };
          if (toc && (level === 2 || level === 3)) {
            toc.push({ level, id, text });
          }
        }
      }
      node.children?.forEach(walk);
    };

    walk(tree);
  };
}

/**
 * Normalizes Obsidian-style wiki links `[[slug]]` or `[[slug|Label]]` into
 * standard markdown links before parsing so digital garden backlinks are both
 * navigable and sanitized.
 */
function preprocessWikiLinks(
  markdown: string,
  resolveHref: (slug: string) => string,
): string {
  if (!markdown.includes("[[")) return markdown;
  const slugPattern = /^[a-z0-9][a-z0-9-]*$/i;
  // Preserve fenced code blocks and inline code spans untouched.
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      if (!segment.includes("[[")) return segment;
      return segment.replace(
        /\[\[([^\]|]+?)(?:\|([^\]]+?))?]]/g,
        (match, rawSlug: string, rawLabel?: string) => {
          const slug = rawSlug.trim().toLowerCase();
          if (!slugPattern.test(slug)) return match;
          const label = (rawLabel ?? rawSlug).trim();
          return `[${label}](${resolveHref(slug)})`;
        },
      );
    })
    .join("");
}

/**
 * Converts standalone safe `<video ... src="URL" ...>` tags (outside code
 * blocks) into a standard markdown image token carrying `#video`, so it passes
 * through `rehype-sanitize` cleanly before being upgraded to `<video>` by
 * `rehypeVideoEmbeds`.
 */
function preprocessVideoTags(markdown: string): string {
  if (!/<video\b/i.test(markdown)) return markdown;
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      if (!/<video\b/i.test(segment)) return segment;
      return segment.replace(
        /<video\b[^<>]*>(?:\s*<\/video>)?/gi,
        (match) => {
          const srcMatch = /\bsrc=["']([^"'\s<>]+)["']/i.exec(match);
          const rawSrc = srcMatch?.[1];
          if (!rawSrc) return match;
          const src = rawSrc.trim();
          if (
            !src.startsWith("/") &&
            !src.startsWith("https://") &&
            !src.startsWith("http://")
          ) {
            return match;
          }
          if (src.startsWith("//")) return match;
          const target = isVideoUrl(src) ? src : `${src}#video`;
          return `\n\n![](${target})\n\n`;
        },
      );
    })
    .join("");
}

function isSafeMediaHref(src: string): boolean {
  return (
    src.startsWith("/") ||
    src.startsWith("https://") ||
    src.startsWith("http://")
  );
}

function buildVideoFigureNode(src: string, caption: string): HastNode {
  const cleanSrc = stripVideoHintHash(src);
  const children: HastNode[] = [
    {
      type: "element",
      tagName: "video",
      properties: {
        src: cleanSrc,
        controls: true,
        playsInline: true,
        preload: "metadata",
      },
      children: [],
    },
  ];
  if (caption) {
    children.push({
      type: "element",
      tagName: "figcaption",
      properties: {},
      children: [{ type: "text", value: caption }],
    });
  }
  return {
    type: "element",
    tagName: "figure",
    properties: { className: ["prose-video"] },
    children,
  };
}

/**
 * Upgrades sanitized `<img src="...mp4">` / `![video:Title](url)` / `#video`
 * image elements into responsive `<figure class="prose-video"><video controls>`
 * elements. Runs AFTER `rehype-sanitize` so no author-injected raw HTML or
 * unsafe protocols can survive.
 */
function rehypeVideoEmbeds() {
  return (tree: HastNode) => {
    const extractVideoImg = (node: HastNode): { src: string; caption: string } | null => {
      if (node.type !== "element" || node.tagName !== "img") return null;
      const rawSrc =
        typeof node.properties?.src === "string"
          ? node.properties.src.trim()
          : "";
      if (!rawSrc || !isSafeMediaHref(rawSrc)) return null;

      const rawAlt =
        typeof node.properties?.alt === "string"
          ? node.properties.alt.trim()
          : "";
      const hasVideoAltPrefix = /^video:/i.test(rawAlt);
      if (!hasVideoAltPrefix && !isVideoUrl(rawSrc)) return null;

      const caption = hasVideoAltPrefix
        ? rawAlt.replace(/^video:\s*/i, "").trim()
        : rawAlt;
      return { src: rawSrc, caption };
    };

    const transform = (parent: HastNode) => {
      if (!parent.children) return;
      for (let i = 0; i < parent.children.length; i++) {
        const child = parent.children[i]!;
        // Unwrap `<p><img src="...mp4"></p>` so `<figure>` is not nested inside `<p>`.
        if (
          child.type === "element" &&
          child.tagName === "p" &&
          child.children
        ) {
          const meaningful = child.children.filter(
            (n) => !(n.type === "text" && !(n.value ?? "").trim()),
          );
          if (meaningful.length === 1) {
            const videoInfo = extractVideoImg(meaningful[0]!);
            if (videoInfo) {
              parent.children[i] = buildVideoFigureNode(
                videoInfo.src,
                videoInfo.caption,
              );
              continue;
            }
          }
        }

        const directVideo = extractVideoImg(child);
        if (directVideo) {
          parent.children[i] = buildVideoFigureNode(
            directVideo.src,
            directVideo.caption,
          );
          continue;
        }

        transform(child);
      }
    };

    transform(tree);
  };
}

function getDefaultSiteMediaRewriter(): SiteMediaRewriter {
  try {
    return createSiteMediaRewriter(getDb());
  } catch {
    return {
      rewrite: (url: string) => url,
      resolveBlurred: () => null,
      hasBlurred: false,
    };
  }
}

function rehypeRewriteMediaUrls(
  rewriteUrl: (url: string) => string,
  resolveBlurred?: SiteMediaRewriter["resolveBlurred"],
) {
  return (tree: HastNode) => {
    const walk = (node: HastNode) => {
      if (node.type === "element" && node.properties) {
        if (node.tagName === "img" && typeof node.properties.src === "string") {
          const blurred = resolveBlurred?.(node.properties.src) ?? null;
          if (blurred) {
            node.properties.src = blurred.blurUrl;
            node.properties["data-folio-blur"] = "1";
            node.properties["data-folio-blur-id"] = String(blurred.id);
            const existingClass = Array.isArray(node.properties.className)
              ? (node.properties.className as string[])
              : typeof node.properties.className === "string"
                ? [node.properties.className]
                : [];
            if (!existingClass.includes("folio-blur-img")) {
              node.properties.className = [...existingClass, "folio-blur-img"];
            }
          } else {
            node.properties.src = rewriteUrl(node.properties.src);
          }
        } else if (
          (node.tagName === "video" || node.tagName === "source") &&
          typeof node.properties.src === "string"
        ) {
          node.properties.src = rewriteUrl(node.properties.src);
        }
        if (node.tagName === "a" && typeof node.properties.href === "string") {
          const blurred = resolveBlurred?.(node.properties.href) ?? null;
          node.properties.href = blurred
            ? blurred.blurUrl
            : rewriteUrl(node.properties.href);
        }
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}

const CALLOUT_META: Record<string, { label: string; kind: string }> = {
  NOTE: { label: "注记", kind: "note" },
  TIP: { label: "提示", kind: "tip" },
  IMPORTANT: { label: "要点", kind: "important" },
  WARNING: { label: "注意", kind: "warning" },
  CAUTION: { label: "警示", kind: "caution" },
};

/**
 * Upgrades Obsidian / GitHub Alerts blockquotes (`> [!NOTE] ...`) into
 * styled `<aside class="prose-callout prose-callout-note">` nodes after
 * sanitization so no raw author HTML can sneak through.
 */
function rehypeCallouts() {
  return (tree: HastNode) => {
    const walk = (node: HastNode) => {
      if (node.type === "element" && node.tagName === "blockquote" && node.children) {
        const firstParagraph = node.children.find(
          (child) => child.type === "element" && child.tagName === "p",
        );
        const firstText = firstParagraph?.children?.[0];
        if (
          firstParagraph &&
          firstText &&
          firstText.type === "text" &&
          typeof firstText.value === "string"
        ) {
          const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\n]+))?(?:\n([\s\S]*))?$/i.exec(
            firstText.value.trimStart(),
          );
          if (match) {
            const typeKey = match[1]!.toUpperCase();
            const meta = CALLOUT_META[typeKey] ?? CALLOUT_META.NOTE!;
            const customTitle = match[2]?.trim() || meta.label;
            const remainder = match[3] ?? "";

            if (remainder) {
              firstText.value = remainder;
            } else {
              firstParagraph.children = firstParagraph.children!.slice(1);
              // Drop leading <br> if present
              if (
                firstParagraph.children[0]?.type === "element" &&
                firstParagraph.children[0]?.tagName === "br"
              ) {
                firstParagraph.children = firstParagraph.children.slice(1);
              }
            }

            const bodyChildren = node.children.filter(
              (child) =>
                !(
                  child === firstParagraph &&
                  (!firstParagraph.children || firstParagraph.children.length === 0)
                ),
            );

            node.tagName = "aside";
            node.properties = {
              className: ["prose-callout", `prose-callout-${meta.kind}`],
              "data-callout": meta.kind,
            };
            node.children = [
              {
                type: "element",
                tagName: "div",
                properties: { className: ["prose-callout-title"] },
                children: [{ type: "text", value: customTitle }],
              },
              {
                type: "element",
                tagName: "div",
                properties: { className: ["prose-callout-body"] },
                children: bodyChildren,
              },
            ];
          }
        }
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}

/**
 * Adds `target="_blank" rel="noopener noreferrer"` to external `http(s)://` links,
 * and marks internal `/posts/<slug>` & `/notes/<slug>` links with `data-wiki-slug`
 * so the reader can display hover preview cards.
 */
function rehypeExternalLinks() {
  const internalPostPattern = /^\/(?:posts|notes)\/([a-z0-9][a-z0-9-]*)$/i;
  return (tree: HastNode) => {
    const walk = (node: HastNode) => {
      if (
        node.type === "element" &&
        node.tagName === "a" &&
        typeof node.properties?.href === "string"
      ) {
        const href = node.properties.href;
        if (/^https?:\/\//i.test(href)) {
          node.properties.target = "_blank";
          node.properties.rel = "noopener noreferrer";
        } else {
          const m = internalPostPattern.exec(href);
          if (m?.[1]) {
            node.properties["data-wiki-slug"] = m[1].toLowerCase();
            const existingClass = Array.isArray(node.properties.className)
              ? (node.properties.className as string[])
              : typeof node.properties.className === "string"
                ? [node.properties.className]
                : [];
            if (!existingClass.includes("prose-wiki-link")) {
              node.properties.className = [...existingClass, "prose-wiki-link"];
            }
          }
        }
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}

function cloneHastNode(node: HastNode): HastNode {
  return {
    type: node.type,
    tagName: node.tagName,
    value: node.value,
    properties: node.properties ? { ...node.properties } : undefined,
    children: node.children ? node.children.map(cloneHastNode) : undefined,
  };
}

function stripFootnoteBackrefs(nodes: HastNode[]): HastNode[] {
  const out: HastNode[] = [];
  for (const child of nodes) {
    if (
      child.type === "element" &&
      child.tagName === "a" &&
      (child.properties?.dataFootnoteBackref !== undefined ||
        child.properties?.["data-footnote-backref"] !== undefined ||
        (Array.isArray(child.properties?.className) &&
          (child.properties.className as string[]).includes(
            "data-footnote-backref",
          )))
    ) {
      continue;
    }
    const cloned: HastNode = {
      ...child,
      properties: child.properties ? { ...child.properties } : undefined,
      children: child.children
        ? stripFootnoteBackrefs(child.children)
        : undefined,
    };
    out.push(cloned);
  }
  return out;
}

/**
 * Enhances GFM footnotes into Tufte-style marginalia sidenotes after sanitization.
 * On wide viewports CSS floats each `<aside class="prose-sidenote">` into the margin;
 * on narrower viewports tapping the superscript toggles the inline note while
 * retaining the fallback footnotes list at the end of the article.
 */
function rehypeTufteSidenotes() {
  return (tree: HastNode) => {
    const footnoteMap = new Map<string, HastNode[]>();
    let footnotesSection: HastNode | null = null;

    const findFootnotes = (node: HastNode) => {
      if (
        node.type === "element" &&
        node.tagName === "section" &&
        (node.properties?.dataFootnotes !== undefined ||
          node.properties?.["data-footnotes"] !== undefined ||
          (Array.isArray(node.properties?.className) &&
            (node.properties.className as string[]).includes("footnotes")))
      ) {
        footnotesSection = node;
        return;
      }
      node.children?.forEach(findFootnotes);
    };
    findFootnotes(tree);
    if (!footnotesSection) return;

    const section = footnotesSection as HastNode;
    const normalizeFootnoteKey = (rawId: string) =>
      rawId.replace(/^(?:user-content-)+/i, "");

    const footnoteDomIdMap = new Map<string, string>();
    const collectItems = (node: HastNode) => {
      if (
        node.type === "element" &&
        node.tagName === "li" &&
        typeof node.properties?.id === "string"
      ) {
        const cleaned = stripFootnoteBackrefs(node.children ?? []);
        // Unwrap single-paragraph footnote for cleaner inline/margin flow
        const bodyNodes =
          cleaned.length === 1 &&
          cleaned[0]?.type === "element" &&
          cleaned[0]?.tagName === "p"
            ? (cleaned[0].children ?? [])
            : cleaned;
        const normKey = normalizeFootnoteKey(node.properties.id);
        footnoteMap.set(normKey, bodyNodes);
        footnoteDomIdMap.set(normKey, node.properties.id);
        return;
      }
      node.children?.forEach(collectItems);
    };
    collectItems(section);
    if (footnoteMap.size === 0) return;

    const existingCls = Array.isArray(section.properties?.className)
      ? (section.properties.className as string[])
      : typeof section.properties?.className === "string"
        ? [section.properties.className]
        : [];
    section.properties = {
      ...(section.properties ?? {}),
      className: [...existingCls, "prose-footnotes-fallback"],
    };

    const injectSidenotes = (node: HastNode) => {
      if (!node.children || node === section) return;
      const nextChildren: HastNode[] = [];
      for (const child of node.children) {
        if (child.type === "element" && child.tagName === "sup" && child.children) {
          const anchor = child.children.find(
            (c) =>
              c.type === "element" &&
              c.tagName === "a" &&
              typeof c.properties?.href === "string" &&
              c.properties.href.startsWith("#"),
          );
          const rawTargetId = anchor
            ? String(anchor.properties?.href ?? "").slice(1)
            : "";
          const normKey = rawTargetId ? normalizeFootnoteKey(rawTargetId) : "";
          const noteNodes = normKey ? footnoteMap.get(normKey) : undefined;
          if (anchor && noteNodes) {
            const resolvedDomId = footnoteDomIdMap.get(normKey) ?? rawTargetId;
            const label = collectText(anchor).trim() || "•";
            anchor.properties = {
              ...(anchor.properties ?? {}),
              href: `#${resolvedDomId}`,
              "data-sidenote-trigger": normKey,
            };
            nextChildren.push({
              type: "element",
              tagName: "span",
              properties: {
                className: ["prose-sidenote-wrap"],
                "data-sidenote-id": normKey,
              },
              children: [
                child,
                {
                  type: "element",
                  tagName: "span",
                  properties: {
                    className: ["prose-sidenote"],
                    role: "note",
                    "data-sidenote-body": normKey,
                  },
                  children: [
                    {
                      type: "element",
                      tagName: "span",
                      properties: { className: ["prose-sidenote-num"] },
                      children: [{ type: "text", value: label }],
                    },
                    {
                      type: "element",
                      tagName: "span",
                      properties: { className: ["prose-sidenote-content"] },
                      children: noteNodes.map(cloneHastNode),
                    },
                  ],
                },
              ],
            });
            continue;
          }
        }
        injectSidenotes(child);
        nextChildren.push(child);
      }
      node.children = nextChildren;
    };
    injectSidenotes(tree);
  };
}

/**
 * Server-side LaTeX → MathML Core compiler for `$$...$$` display equations and
 * inline `$...$` expressions inside sanitized prose text nodes (skips `<code>` / `<pre>`).
 */
function rehypeMathExpressions() {
  return (tree: HastNode) => {
    const walk = (node: HastNode, insideCode: boolean) => {
      const nextCode =
        insideCode ||
        (node.type === "element" &&
          (node.tagName === "code" || node.tagName === "pre"));
      if (nextCode || !node.children) return;

      // Handle standalone display math paragraph: <p>$$...$$</p>
      if (
        node.type === "element" &&
        node.tagName === "p" &&
        node.children.length === 1 &&
        node.children[0]?.type === "text" &&
        typeof node.children[0].value === "string"
      ) {
        const trimmed = node.children[0].value.trim();
        if (
          trimmed.startsWith("$$") &&
          trimmed.endsWith("$$") &&
          trimmed.length > 4
        ) {
          const inner = trimmed.slice(2, -2).trim();
          node.tagName = "div";
          node.properties = {
            className: ["prose-math-block"],
            role: "math",
            "aria-label": inner,
          };
          node.children = [compileLatexToMathMlHast(inner, true) as HastNode];
          return;
        }
      }

      const updated: HastNode[] = [];
      for (const child of node.children) {
        if (
          child.type === "text" &&
          typeof child.value === "string" &&
          child.value.includes("$")
        ) {
          const text = child.value;
          const regex = /(\$\$[\s\S]+?\$\$|\$(?!\s)(?:[^$\n\\]|\\.)+?(?<!\s)\$)/g;
          let lastIdx = 0;
          let matched = false;
          let m: RegExpExecArray | null;
          while ((m = regex.exec(text)) !== null) {
            const token = m[0];
            // Skip plain currency like "$100 and $200" unless it has math operators/LaTeX
            const isBlock = token.startsWith("$$") && token.endsWith("$$");
            const inner = isBlock ? token.slice(2, -2) : token.slice(1, -1);
            if (
              !isBlock &&
              !/[\\^_=+\-*/<>]|alpha|beta|gamma|sum|int|frac|sqrt/.test(inner)
            ) {
              continue;
            }
            matched = true;
            if (m.index > lastIdx) {
              updated.push({ type: "text", value: text.slice(lastIdx, m.index) });
            }
            updated.push({
              type: "element",
              tagName: isBlock ? "div" : "span",
              properties: {
                className: [isBlock ? "prose-math-block" : "prose-math-inline"],
                role: "math",
                "aria-label": inner.trim(),
              },
              children: [
                compileLatexToMathMlHast(inner, isBlock) as HastNode,
              ],
            });
            lastIdx = m.index + token.length;
          }
          if (matched) {
            if (lastIdx < text.length) {
              updated.push({ type: "text", value: text.slice(lastIdx) });
            }
            continue;
          }
        }
        walk(child, nextCode);
        updated.push(child);
      }
      node.children = updated;
    };
    walk(tree, false);
  };
}

/**
 * Converts fenced `mermaid` code blocks into XSS-safe server-rendered SVG diagrams
 * with a collapsible source fallback. Runs after `rehypeSanitize` and before highlight.
 */
function rehypeMermaidDiagrams() {
  return (tree: HastNode) => {
    const walk = (node: HastNode) => {
      if (!node.children) return;
      for (let i = 0; i < node.children.length; i += 1) {
        const child = node.children[i]!;
        if (
          child.type === "element" &&
          child.tagName === "pre" &&
          child.children?.length === 1 &&
          child.children[0]?.type === "element" &&
          child.children[0].tagName === "code"
        ) {
          const codeNode = child.children[0];
          const cls = codeNode.properties?.className;
          const isMermaid =
            Array.isArray(cls) &&
            cls.some(
              (c) =>
                typeof c === "string" &&
                (c === "language-mermaid" || c === "lang-mermaid"),
            );
          if (isMermaid) {
            const rawSource = collectText(codeNode).trim();
            const svg = renderMermaidToSvgHast(rawSource);
            if (svg) {
              node.children[i] = {
                type: "element",
                tagName: "figure",
                properties: {
                  className: ["prose-mermaid"],
                  "data-mermaid": "1",
                },
                children: [
                  {
                    type: "element",
                    tagName: "div",
                    properties: { className: ["prose-mermaid-canvas"] },
                    children: [svg as HastNode],
                  },
                  {
                    type: "element",
                    tagName: "details",
                    properties: { className: ["prose-mermaid-source"] },
                    children: [
                      {
                        type: "element",
                        tagName: "summary",
                        properties: {},
                        children: [{ type: "text", value: "查看 Mermaid 源码" }],
                      },
                      {
                        type: "element",
                        tagName: "pre",
                        properties: {},
                        children: [
                          {
                            type: "element",
                            tagName: "code",
                            properties: {},
                            children: [{ type: "text", value: rawSource }],
                          },
                        ],
                      },
                    ],
                  },
                ],
              };
              continue;
            }
          }
        }
        walk(child);
      }
    };
    walk(tree);
  };
}

function hasHighlightedCodeBlock(node: HastNode): boolean {
  if (node.type === "element" && node.tagName === "pre" && node.children) {
    for (const child of node.children) {
      if (child.type === "element" && child.tagName === "code") {
        const cls = child.properties?.className;
        if (
          Array.isArray(cls) &&
          cls.some(
            (name) =>
              typeof name === "string" &&
              (name.startsWith("language-") || name.startsWith("lang-")),
          )
        ) {
          return true;
        }
      }
    }
  }
  if (node.children) {
    for (const child of node.children) {
      if (hasHighlightedCodeBlock(child)) return true;
    }
  }
  return false;
}

// Pre-frozen unified stages avoid re-registering remark/rehype plugins and
// highlight.js (lowlight) language grammars on every single Markdown render.
const parseAndSanitizeProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSanitize)
  .use(rehypeCallouts)
  .use(rehypeExternalLinks)
  .use(rehypeTufteSidenotes)
  .use(rehypeMathExpressions)
  .use(rehypeMermaidDiagrams)
  .use(rehypeVideoEmbeds)
  .freeze();

const highlightProcessor = unified()
  .use(rehypeHighlight, { detect: false })
  .freeze();

const stringifyProcessor = unified().use(rehypeStringify).freeze();

async function renderPreparedMarkdown(
  prepared: string,
  toc?: TocEntry[],
  resolveMediaUrl?: (url: string) => string,
): Promise<string> {
  const mdast = parseAndSanitizeProcessor.parse(prepared);
  const hast = (await parseAndSanitizeProcessor.run(mdast)) as unknown as HastNode;

  const siteRewriter = resolveMediaUrl ? null : getDefaultSiteMediaRewriter();
  const rewriteUrl = resolveMediaUrl ?? siteRewriter!.rewrite;
  const resolveBlurred = siteRewriter?.resolveBlurred;
  rehypeRewriteMediaUrls(rewriteUrl, resolveBlurred)(hast);
  rehypeHeadingAnchors(toc)(hast);

  const finalTree = hasHighlightedCodeBlock(hast)
    ? await highlightProcessor.run(hast as unknown as Parameters<typeof highlightProcessor.run>[0])
    : (hast as unknown as Parameters<typeof stringifyProcessor.stringify>[0]);

  return String(stringifyProcessor.stringify(finalTree as unknown as Parameters<typeof stringifyProcessor.stringify>[0]));
}

export async function renderMarkdown(
  markdown: string,
  resolveWikiLink: (slug: string) => string = (slug) => `/posts/${slug}`,
  resolveMediaUrl?: (url: string) => string,
): Promise<string> {
  if (!markdown) return "";
  const prepared = preprocessVideoTags(
    preprocessWikiLinks(markdown, resolveWikiLink),
  );
  return renderPreparedMarkdown(prepared, undefined, resolveMediaUrl);
}

export async function renderMarkdownCached(
  cacheKey: string,
  markdown: string,
  resolveWikiLink: (slug: string) => string = (slug) => `/posts/${slug}`,
): Promise<string> {
  if (!markdown) return "";
  const key = `html:${cacheKey}`;
  const cached = getCachedMarkdown<string>(key);
  if (cached !== null) return cached;
  const html = await renderMarkdown(markdown, resolveWikiLink);
  setCachedMarkdown(key, html);
  return html;
}

export async function renderMarkdownWithToc(
  markdown: string,
  resolveWikiLink: (slug: string) => string = (slug) => `/posts/${slug}`,
  resolveMediaUrl?: (url: string) => string,
): Promise<RenderedMarkdown> {
  if (!markdown) return { html: "", toc: [] };
  const toc: TocEntry[] = [];
  const prepared = preprocessVideoTags(
    preprocessWikiLinks(markdown, resolveWikiLink),
  );
  const html = await renderPreparedMarkdown(prepared, toc, resolveMediaUrl);
  return { html, toc };
}

export async function renderMarkdownWithTocCached(
  cacheKey: string,
  markdown: string,
  resolveWikiLink: (slug: string) => string = (slug) => `/posts/${slug}`,
): Promise<RenderedMarkdown> {
  if (!markdown) return { html: "", toc: [] };
  const cached = getCachedMarkdown<RenderedMarkdown>(cacheKey);
  if (cached) return cached;
  const rendered = await renderMarkdownWithToc(markdown, resolveWikiLink);
  setCachedMarkdown(cacheKey, rendered);
  return rendered;
}

/**
 * Counts CJK characters and Latin words, then estimates reading time in minutes
 * (~300 CJK chars/min or ~220 English words/min).
 */
export function computeTextMetrics(markdown: string): TextMetrics {
  const stripped = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]+`/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/[#>*_~-]+/g, " ")
    .trim();

  if (!stripped) return { wordCount: 0, readingTime: 0 };

  const cjkMatches = stripped.match(/[\u4E00-\u9FFF\u3400-\u4DBF\u3040-\u30FF\uAC00-\uD7AF]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;

  const nonCjk = stripped.replace(
    /[\u4E00-\u9FFF\u3400-\u4DBF\u3040-\u30FF\uAC00-\uD7AF]/g,
    " ",
  );
  const latinMatches = nonCjk.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
  const latinCount = latinMatches ? latinMatches.length : 0;

  const wordCount = cjkCount + latinCount;
  const readingMinutes = cjkCount / 300 + latinCount / 220;
  const readingTime = wordCount === 0 ? 0 : Math.max(1, Math.ceil(readingMinutes));

  return { wordCount, readingTime };
}

export { extractInternalLinks } from "@/server/storage/internal-links";
