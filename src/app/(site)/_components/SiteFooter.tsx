import Link from "next/link";

export function SiteFooter({
  title,
  author,
}: {
  title: string;
  author: string;
}) {
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          © {year} {author} · {title}
        </div>
        <div className="site-footer-links">
          <Link href="/rss.xml">RSS 订阅</Link>
          <Link href="/archive">全站归档</Link>
          <Link href="/admin">书房后台</Link>
        </div>
      </div>
    </footer>
  );
}
