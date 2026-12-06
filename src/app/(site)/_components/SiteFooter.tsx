import Link from "next/link";
import {
  splitSiteNavTabs,
  type NavTabItem,
} from "@/server/modules/settings/contracts";

export function SiteFooter({
  title,
  author,
  navTabs,
}: {
  title: string;
  author: string;
  navTabs: NavTabItem[];
}) {
  const year = new Date().getFullYear();
  const { moreTabs } = splitSiteNavTabs(navTabs);
  const hasRss = moreTabs.some((t) => t.href === "/rss.xml");
  const hasAdmin = moreTabs.some((t) => t.href === "/admin");

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          © {year} {author} · {title}
        </div>
        <div className="site-footer-links">
          {moreTabs.map((item) => {
            const isExternal =
              item.href.startsWith("http://") ||
              item.href.startsWith("https://");
            if (isExternal) {
              return (
                <a
                  key={item.id}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {item.label}
                </a>
              );
            }
            return (
              <Link key={item.id} href={item.href}>
                {item.label}
              </Link>
            );
          })}
          {!hasRss ? <Link href="/rss.xml">RSS</Link> : null}
          {!hasAdmin ? <Link href="/admin">后台</Link> : null}
        </div>
      </div>
    </footer>
  );
}
