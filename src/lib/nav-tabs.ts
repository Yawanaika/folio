/**
 * Pure client-safe navigation tab grouping helpers (zero server/Zod imports)
 * so SiteHeader and SiteFooter never pull Zod schemas into public JS bundles.
 */
export const COLLECTION_NAV_LABEL = "藏馆";

export type NavTabGroupName = "primary" | "collection" | "footer";

export interface NavTabLike {
  id: string;
  label: string;
  href: string;
  icon: string;
  enabled: boolean;
  group?: NavTabGroupName;
}

export const PRIMARY_NAV_HREFS = new Set([
  "/posts",
  "/memos",
  "/projects",
  "/now",
]);

export const COLLECTION_NAV_HREFS = new Set([
  "/bookmarks",
  "/books",
  "/photos",
  "/music",
  "/games",
  "/anime",
]);

export function resolveNavTabGroup<T extends Pick<NavTabLike, "href" | "group">>(
  tab: T,
): NavTabGroupName {
  if (tab.group) return tab.group;
  if (PRIMARY_NAV_HREFS.has(tab.href)) return "primary";
  if (COLLECTION_NAV_HREFS.has(tab.href)) return "collection";
  return "footer";
}

export type SiteHeaderNavItem<T extends NavTabLike = NavTabLike> =
  | { kind: "link"; tab: T }
  | { kind: "collection"; label: string; tabs: T[] };

export function splitSiteNavTabs<T extends NavTabLike>(navTabs: T[]): {
  headerItems: Array<SiteHeaderNavItem<T>>;
  primaryTabs: T[];
  collectionTabs: T[];
  footerTabs: T[];
  searchTab: T | null;
} {
  const enabledTabs = navTabs.filter((tab) => tab.enabled);
  const searchTab =
    enabledTabs.find((t) => t.href === "/search" || t.id === "search") ?? null;
  const rest = enabledTabs.filter((t) => t !== searchTab);

  const primaryTabs: T[] = [];
  const collectionTabs: T[] = [];
  const footerTabs: T[] = [];

  for (const tab of rest) {
    const group = resolveNavTabGroup(tab);
    if (group === "primary") {
      primaryTabs.push(tab);
    } else if (group === "collection") {
      collectionTabs.push(tab);
    } else {
      footerTabs.push(tab);
    }
  }

  const headerItems: Array<SiteHeaderNavItem<T>> = [];
  let insertedCollection = false;
  for (const tab of rest) {
    const group = resolveNavTabGroup(tab);
    if (group === "primary") {
      headerItems.push({ kind: "link", tab });
    } else if (
      group === "collection" &&
      !insertedCollection &&
      collectionTabs.length > 0
    ) {
      insertedCollection = true;
      headerItems.push({
        kind: "collection",
        label: COLLECTION_NAV_LABEL,
        tabs: collectionTabs,
      });
    }
  }

  return { headerItems, primaryTabs, collectionTabs, footerTabs, searchTab };
}
