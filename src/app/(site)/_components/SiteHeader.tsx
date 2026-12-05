"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_LINKS = [
  { href: "/posts", label: "文章" },
  { href: "/notes", label: "花园" },
  { href: "/archive", label: "归档" },
  { href: "/search", label: "搜索" },
  { href: "/about", label: "关于" },
] as const;

export function SiteHeader({ title }: { title: string }) {
  const pathname = usePathname();

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="site-wordmark">
          <span>{title}</span>
          <span className="site-wordmark-dot" aria-hidden="true" />
        </Link>

        <nav className="site-nav" aria-label="主导航">
          {NAV_LINKS.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`site-nav-link${active ? " active" : ""}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
