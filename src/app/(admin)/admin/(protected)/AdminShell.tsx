"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRightLeft,
  ArrowUpRight,
  BarChart3,
  BookMarked,
  BookOpen,
  Bookmark,
  Camera,
  Clock3,
  ExternalLink,
  FileText,
  FolderKanban,
  FolderTree,
  Gamepad2,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  Link2,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  Music,
  PenLine,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Sun,
  Tv,
  X,
} from "lucide-react";
import { HeroSignatureSvg } from "@/components/HeroSignatureSvg";
import { adminApi } from "@/lib/admin-api";
import type { HeroSignatureConfig } from "@/server/modules/settings/contracts";
import { resolveAdminBrandStrokeWidth } from "../_lib/constants";
import {
  AdminCommandPalette,
  type AdminCommandPage,
} from "../_components/AdminCommandPalette";

interface AdminShellProps {
  user: {
    username: string;
    displayName: string;
  };
  siteTitle: string;
  signature: HeroSignatureConfig;
  children: ReactNode;
}

const NAV_GROUPS = [
  {
    label: "概览",
    items: [
      { href: "/admin", label: "仪表盘", icon: LayoutDashboard, exact: true },
      { href: "/admin/analytics", label: "访问统计", icon: BarChart3, exact: false },
    ],
  },
  {
    label: "内容创作",
    items: [
      { href: "/admin/posts", label: "内容管理", icon: FileText, exact: false },
      { href: "/admin/series", label: "专栏连载", icon: BookOpen, exact: false },
      { href: "/admin/memos", label: "碎碎念", icon: Sparkles, exact: false },
      { href: "/admin/capture", label: "快捷收集", icon: Inbox, exact: false },
      { href: "/admin/now", label: "此刻 Now", icon: Clock3, exact: false },
      { href: "/admin/taxonomy", label: "分类与标签", icon: FolderTree, exact: false },
      { href: "/admin/media", label: "媒体库", icon: ImageIcon, exact: false },
    ],
  },
  {
    label: "互动与馆藏",
    items: [
      { href: "/admin/comments", label: "评论留言", icon: MessageSquare, exact: false },
      { href: "/admin/newsletter", label: "邮件订阅", icon: Mail, exact: false },
      { href: "/admin/bookmarks", label: "书签收藏", icon: Bookmark, exact: false },
      { href: "/admin/books", label: "书单笔记", icon: BookMarked, exact: false },
      { href: "/admin/albums", label: "照片墙", icon: Camera, exact: false },
      { href: "/admin/music", label: "音乐歌单", icon: Music, exact: false },
      { href: "/admin/games", label: "游戏藏馆", icon: Gamepad2, exact: false },
      { href: "/admin/anime", label: "番剧藏馆", icon: Tv, exact: false },
      { href: "/admin/projects", label: "项目展示", icon: FolderKanban, exact: false },
      { href: "/admin/friends", label: "友链管理", icon: Link2, exact: false },
      { href: "/admin/links", label: "外链管理", icon: ExternalLink, exact: false },
    ],
  },
  {
    label: "系统",
    items: [
      { href: "/admin/redirects", label: "重定向短链", icon: ArrowRightLeft, exact: false },
      { href: "/admin/settings", label: "站点与图床", icon: Settings, exact: false },
      { href: "/admin/audit", label: "审计日志", icon: ScrollText, exact: false },
    ],
  },
] as const;

export function AdminShell({
  user,
  siteTitle,
  signature,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const navRef = useRef<HTMLElement | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const brandStrokeWidth = resolveAdminBrandStrokeWidth(signature.strokeWidth);

  const flatPages: AdminCommandPage[] = NAV_GROUPS.flatMap((group) =>
    group.items.map((item) => ({
      href: item.href,
      label: item.label,
      group: group.label,
    })),
  );

  // Global Cmd/Ctrl + K command palette shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const syncTheme = () => {
      const current =
        document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      setTheme(current);
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const activeLink = navRef.current?.querySelector<HTMLElement>(
      ".admin-nav-link.active",
    );
    activeLink?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem("folio-theme", next);
    } catch {
      // Ignore storage failures
    }
    setTheme(next);
  }

  async function onLogout() {
    setLoggingOut(true);
    try {
      await adminApi.post("/api/auth/logout");
      router.replace("/admin/login");
      router.refresh();
    } catch {
      // Fall back to login page even if the logout request fails
      router.replace("/admin/login");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <Link
            href="/admin"
            className="admin-brand-title"
            aria-label={`${siteTitle} 管理后台`}
            onClick={() => setMobileMenuOpen(false)}
          >
            <span className="admin-sr-only">{siteTitle}</span>
            <HeroSignatureSvg
              text={siteTitle}
              config={signature}
              mode="full"
              strokeWidthOverride={brandStrokeWidth}
              animateOverride={false}
              decorative
              className="admin-brand-sig-svg"
            />
          </Link>
          <div className="admin-brand-controls">
            <span className="admin-brand-tag">编辑部</span>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-ghost admin-theme-toggle"
              onClick={toggleTheme}
              title={theme === "dark" ? "切换浅色主题" : "切换深色主题"}
              aria-label={theme === "dark" ? "切换浅色主题" : "切换深色主题"}
            >
              {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-mobile-menu-btn"
              aria-expanded={mobileMenuOpen}
              aria-controls="admin-sidebar-body"
              aria-label={mobileMenuOpen ? "收起后台菜单" : "展开后台菜单"}
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? <X size={15} /> : <Menu size={15} />}
              <span>{mobileMenuOpen ? "收起" : "菜单"}</span>
            </button>
          </div>
        </div>

        <div
          id="admin-sidebar-body"
          className={`admin-sidebar-body${mobileMenuOpen ? " is-open" : ""}`}
        >
          <Link
            href="/admin/posts/new"
            className="admin-btn admin-btn-primary admin-new-btn"
            onClick={() => setMobileMenuOpen(false)}
          >
            <PenLine size={15} />
            <span>新建内容</span>
          </Link>

          <button
            type="button"
            className="admin-btn admin-cmdk-trigger"
            onClick={() => {
              setMobileMenuOpen(false);
              setCmdOpen(true);
            }}
            title="打开全局命令面板 (⌘K / Ctrl+K)"
          >
            <Search size={14} />
            <span>快速跳转…</span>
            <kbd className="admin-cmdk-kbd">⌘K</kbd>
          </button>

          <nav ref={navRef} className="admin-nav" aria-label="后台导航">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="admin-nav-group">
                <div className="admin-nav-group-label">{group.label}</div>
                <div className="admin-nav-group-list">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = item.exact
                      ? pathname === item.href
                      : pathname === item.href ||
                        pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`admin-nav-link${active ? " active" : ""}`}
                        onClick={() => setMobileMenuOpen(false)}
                      >
                        <Icon size={15} />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="admin-sidebar-footer">
            <Link
              href="/"
              className="admin-site-link"
              onClick={() => setMobileMenuOpen(false)}
            >
              <span>前往前台书房</span>
              <ArrowUpRight size={14} />
            </Link>
            <div className="admin-user-row">
              <div className="admin-user-chip">
                <span className="admin-user-name">{user.displayName}</span>
                <span className="admin-user-handle">@{user.username}</span>
              </div>
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-logout-btn"
                disabled={loggingOut}
                onClick={onLogout}
                title="退出登录"
                aria-label="退出登录"
              >
                <LogOut size={13} />
                <span>{loggingOut ? "退出中…" : "退出"}</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      <main className="admin-main">{children}</main>

      <AdminCommandPalette
        open={cmdOpen}
        pages={flatPages}
        onClose={() => setCmdOpen(false)}
        onToggleTheme={toggleTheme}
      />
    </div>
  );
}
