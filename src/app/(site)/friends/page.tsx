import type { Metadata } from "next";
import { getPublicSiteUrl } from "@/server/env";
import { getCommentsService } from "@/server/modules/comments";
import {
  getFriendsService,
  type PublicFriendLinkDto,
} from "@/server/modules/friends";
import {
  buildPageMetadata,
  loadSafePublicSettings,
  toAbsoluteSiteUrl,
} from "@/server/modules/settings";
import { formatEditorialDate, hostnameOf } from "../_components/format";
import { FriendApplyForm } from "./FriendApplyForm";
import { FriendExchangeCard } from "./FriendExchangeCard";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "友链",
    description: "邻里书房与常去的独立站点",
    path: "/friends",
  });
}

export default function FriendsPage() {
  const friendsService = getFriendsService();
  const items = friendsService.listPublic();
  const feedItems = friendsService.listPublicFeed(24);
  const moderation = getCommentsService().getModerationSettings();
  const turnstileSiteKey =
    moderation.turnstileEnabled && moderation.turnstileSiteKey.trim()
      ? moderation.turnstileSiteKey.trim()
      : "";
  const opmlCount = items.filter((f) => f.rssUrl.trim().length > 0).length;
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

  const grouped = new Map<string, PublicFriendLinkDto[]>();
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
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {opmlCount > 0 ? (
              <a
                href="/friends/opml"
                download="folio-friends.opml"
                className="friends-exchange-jump"
                title="一键导出全部友链 RSS 源的 OPML 文件"
              >
                OPML 订阅 ({opmlCount})
              </a>
            ) : null}
            <a href="#site-card" className="friends-exchange-jump">
              互换友链 · 申请加入 ↓
            </a>
          </div>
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

      {feedItems.length > 0 ? (
        <section className="friends-feed-section" aria-label="邻里近况">
          <h2 className="section-heading">
            <span>邻里近况 · 友链朋友圈</span>
            <span className="section-more">最近 {feedItems.length} 篇</span>
          </h2>
          <ul className="friends-feed-list">
            {feedItems.map((entry) => (
              <li key={entry.id} className="friends-feed-item">
                <a
                  href={entry.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="friends-feed-link"
                >
                  <div className="friends-feed-head">
                    <span className="friends-feed-author">
                      {entry.friendAvatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={entry.friendAvatar}
                          alt=""
                          className="friends-feed-avatar"
                          loading="lazy"
                        />
                      ) : null}
                      <span>{entry.friendName}</span>
                    </span>
                    <time
                      className="friends-feed-date"
                      dateTime={entry.publishedAt}
                    >
                      {formatEditorialDate(entry.publishedAt)}
                    </time>
                  </div>
                  <div className="friends-feed-title">{entry.title}</div>
                  {entry.summary ? (
                    <p className="friends-feed-summary">{entry.summary}</p>
                  ) : null}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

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

      <FriendApplyForm turnstileSiteKey={turnstileSiteKey} />
    </div>
  );
}
