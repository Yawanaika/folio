import type { Metadata } from "next";
import { getPublicSiteUrl } from "@/server/env";
import { getFriendsService, type FriendLinkDto } from "@/server/modules/friends";
import {
  buildPageMetadata,
  loadSafePublicSettings,
  toAbsoluteSiteUrl,
} from "@/server/modules/settings";
import { FriendExchangeCard } from "./FriendExchangeCard";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "友链",
    description: "邻里书房与常去的独立站点",
    path: "/friends",
  });
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default function FriendsPage() {
  const items = getFriendsService().listPublic();
  const settings = loadSafePublicSettings();
  const siteUrl = getPublicSiteUrl();

  const rawAvatar = settings.hero.avatar.trim() || settings.favicon.trim();
  const avatarUrl = rawAvatar ? toAbsoluteSiteUrl(rawAvatar, siteUrl) : "";
  const emailSocial = (settings.hero.socials ?? []).find(
    (item) => item.enabled && item.platform === "email" && item.url.trim(),
  );
  const contactEmail = (
    emailSocial?.url ??
    settings.hero.email ??
    ""
  )
    .replace(/^mailto:/i, "")
    .trim();

  const grouped = new Map<string, FriendLinkDto[]>();
  for (const item of items) {
    const key = item.category || "友邻";
    const list = grouped.get(key) ?? [];
    list.push(item);
    grouped.set(key, list);
  }

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">09</span>
          <span className="page-kicker-sep">/</span>
          <span>NEIGHBORING STUDIES</span>
        </div>
        <div className="friends-head-row">
          <div>
            <h1 className="page-title">邻里书房</h1>
            <p className="page-desc">
              同在互联网一隅认真写作的朋友与独立站点，共收录 {items.length} 位邻里。
            </p>
          </div>
          <a href="#site-card" className="friends-exchange-jump">
            互换友链 · 复制本站信息 ↓
          </a>
        </div>
      </header>

      {items.length === 0 ? (
        <div className="empty-sheet">
          友链名录尚在整理中。
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>
          {[...grouped.entries()].map(([groupName, groupItems]) => (
            <section key={groupName}>
              <h2 className="section-heading">
                <span>{groupName}</span>
                <span className="section-more">{groupItems.length}</span>
              </h2>
              <div className="friends-grid">
                {groupItems.map((friend) => (
                  <a
                    key={friend.id}
                    href={friend.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="friend-card"
                  >
                    <div className="friend-card-top">
                      <div className="friend-avatar-box">
                        {friend.avatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={friend.avatar}
                            alt={friend.name}
                            loading="lazy"
                          />
                        ) : (
                          <span className="friend-monogram">
                            {friend.name.slice(0, 1)}
                          </span>
                        )}
                      </div>
                      <div className="friend-identity">
                        <span className="friend-name">{friend.name}</span>
                        <span className="friend-host">
                          {hostnameOf(friend.url)}
                        </span>
                      </div>
                      <span className="friend-arrow" aria-hidden="true">
                        ↗
                      </span>
                    </div>
                    {friend.description ? (
                      <p className="friend-desc">{friend.description}</p>
                    ) : null}
                  </a>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <FriendExchangeCard
        site={{
          name: settings.title,
          url: siteUrl,
          description: settings.subtitle || settings.hero.bio,
          avatar: avatarUrl,
          rss: toAbsoluteSiteUrl("/rss.xml", siteUrl),
          contactEmail,
        }}
      />
    </div>
  );
}
